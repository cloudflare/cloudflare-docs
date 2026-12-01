#!/usr/bin/env tsx

/**
 * Audit `src/assets/images/` for image files that are not referenced anywhere
 * in `src/` (MDX, Astro, TypeScript/JavaScript, JSON, YAML, CSS, HTML).
 *
 * Local replay (dry-run by default):
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --pr-body
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --json
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --delete
 *
 * CI (`.github/workflows/image-audit.yml`):
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --github-output
 *   GH_TOKEN=<app-token> pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --open-pr
 *
 * Deliberately dependency-free (Node builtins only, no repo imports) so the
 * workflow can run it via `pnpm dlx tsx` without installing the dependency
 * tree.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { appendFile, unlink } from "node:fs/promises";
import {
	basename,
	dirname,
	extname,
	join,
	relative,
	resolve,
	sep,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IMAGES_SUBPATH = join("src", "assets", "images");
const SRC_SUBPATH = "src";
const REVIEWER_HANDLE = "@mvvmm";
const DEFAULT_GITHUB_REPO = "cloudflare/cloudflare-docs";
const DEFAULT_BASE_BRANCH = "production";
const CLEANUP_BRANCH = "bot/remove-unused-images";
const BOT_NAME = "cloudflare-docs-bot[bot]";
const BOT_EMAIL = "cloudflare-docs-bot[bot]@users.noreply.github.com";
/** Keeps the PR body well under GitHub's 65,536-character limit. */
const MAX_LISTED_FILES = 200;

export const IMAGE_EXTENSIONS = new Set([
	".png",
	".svg",
	".jpg",
	".jpeg",
	".gif",
	".webp",
	".avif",
	".apng",
]);

export const TEXT_EXTENSIONS = new Set([
	".mdx",
	".md",
	".astro",
	".ts",
	".tsx",
	".js",
	".mjs",
	".cjs",
	".json",
	".yaml",
	".yml",
	".css",
	".html",
]);

/**
 * Subdirectories under `src/assets/images/` whose files are loaded via
 * `import.meta.glob` and referenced by filename rather than full path.
 */
export const GLOB_BASENAME_DIRS = [
	"realtime/realtimekit/web/components-gallery/",
];

export interface AuditResult {
	totalImages: number;
	scannedFiles: number;
	unusedFiles: string[];
}

export interface AuditSummary {
	status: "found" | "clean";
	count: number;
	total_images: number;
	scanned_files: number;
	files: string[];
}

export interface PrOrchestrationDeps {
	git: (args: string[], options?: { auth?: boolean }) => string;
	githubApi: <T>(
		path: string,
		options?: { method?: string; body?: unknown },
	) => Promise<T>;
	log: (message: string) => void;
	warn: (message: string) => void;
}

export type PrOrchestrationOutcome =
	| { action: "clean" }
	| { action: "manual-commits"; prNumber: number }
	| { action: "already-removed" }
	| { action: "created" | "updated"; prNumber: number; pushed: boolean };

const toPosix = (filePath: string): string =>
	sep === "/" ? filePath : filePath.split(sep).join("/");

const encodePathSegments = (posixPath: string): string =>
	posixPath.split("/").map(encodeURIComponent).join("/");

const walkFiles = (
	dir: string,
	options: {
		extensions: Set<string>;
		skipDir?: string;
	},
	out: string[] = [],
): string[] => {
	if (!fs.existsSync(dir)) return out;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (options.skipDir && fullPath === options.skipDir) continue;
			walkFiles(fullPath, options, out);
		} else if (
			entry.isFile() &&
			options.extensions.has(extname(entry.name).toLowerCase())
		) {
			out.push(fullPath);
		}
	}
	return out;
};

/**
 * Collapse repeated forward slashes so accidental double slashes in MDX links
 * (e.g. `~/assets/images/pages/how-to//foo.png`) still match the real path.
 */
export const normalizeCorpus = (text: string): string =>
	text.replace(/\/{2,}/g, "/");

export const isImageReferenced = (
	relFromImagesDir: string,
	normalizedCorpus: string,
): boolean => {
	if (normalizedCorpus.includes(relFromImagesDir)) return true;

	const encodedRel = encodePathSegments(relFromImagesDir);
	if (
		encodedRel !== relFromImagesDir &&
		normalizedCorpus.includes(encodedRel)
	) {
		return true;
	}

	if (
		GLOB_BASENAME_DIRS.some((prefix) => relFromImagesDir.startsWith(prefix))
	) {
		const name = basename(relFromImagesDir);
		if (normalizedCorpus.includes(name)) return true;
		const encodedName = encodeURIComponent(name);
		if (encodedName !== name && normalizedCorpus.includes(encodedName)) {
			return true;
		}
	}

	return false;
};

export const findUnusedImages = (repoRoot: string = REPO_ROOT): AuditResult => {
	const srcDir = join(repoRoot, SRC_SUBPATH);
	const imagesDir = join(repoRoot, IMAGES_SUBPATH);

	const imageFiles = walkFiles(imagesDir, { extensions: IMAGE_EXTENSIONS });
	const textFiles = walkFiles(srcDir, {
		extensions: TEXT_EXTENSIONS,
		skipDir: imagesDir,
	});

	const corpus = normalizeCorpus(
		textFiles.map((file) => fs.readFileSync(file, "utf8")).join("\n"),
	);

	const unusedFiles: string[] = [];
	for (const imagePath of imageFiles) {
		const relFromImagesDir = toPosix(relative(imagesDir, imagePath));
		if (!isImageReferenced(relFromImagesDir, corpus)) {
			unusedFiles.push(toPosix(relative(repoRoot, imagePath)));
		}
	}

	unusedFiles.sort();

	return {
		totalImages: imageFiles.length,
		scannedFiles: textFiles.length,
		unusedFiles,
	};
};

export const buildSummary = (result: AuditResult): AuditSummary => ({
	status: result.unusedFiles.length > 0 ? "found" : "clean",
	count: result.unusedFiles.length,
	total_images: result.totalImages,
	scanned_files: result.scannedFiles,
	files: result.unusedFiles,
});

export const formatPrTitle = (count: number): string =>
	count === 1
		? "chore: remove 1 unused image"
		: `chore: remove ${count} unused images`;

export const renderPrBody = (
	result: AuditResult,
	options: { repo?: string; branch?: string } = {},
): string => {
	const count = result.unusedFiles.length;
	const noun = count === 1 ? "image" : "images";
	const listed = result.unusedFiles.slice(0, MAX_LISTED_FILES);
	const more = count - listed.length;
	const repo =
		options.repo ??
		process.env.GH_REPO ??
		process.env.GITHUB_REPOSITORY ??
		DEFAULT_GITHUB_REPO;
	const branch = options.branch ?? DEFAULT_BASE_BRANCH;
	const fileLink = (file: string) =>
		`[\`${file}\`](https://github.com/${repo}/blob/${branch}/${encodePathSegments(file)})`;

	const lines: string[] = [
		"## Summary",
		"",
		`- Removes ${count} unused ${noun} from \`src/assets/images/\` that are not referenced anywhere in \`src/\`.`,
		`- Audited ${result.totalImages} images across ${result.scannedFiles} source files.`,
		"",
		"<details>",
		`<summary>Removed images (${count})</summary>`,
		"",
		...listed.map((file) => `- ${fileLink(file)}`),
		...(more > 0 ? [`- …and ${more} more`] : []),
		"",
		"</details>",
		"",
		"## Review",
		"",
		`- cc ${REVIEWER_HANDLE}`,
		"- CI on this PR runs the full Astro build and `lint:nimbus` check to verify no page or component references any removed image.",
		"- To replay locally: `pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts`",
		"",
	];

	return lines.join("\n");
};

const createRealPrDeps = (
	token: string,
	repoRoot: string,
): PrOrchestrationDeps => {
	const basicAuth = Buffer.from(`x-access-token:${token}`).toString("base64");
	if (process.env.GITHUB_ACTIONS === "true") {
		console.log(`::add-mask::${basicAuth}`);
	}

	const git: PrOrchestrationDeps["git"] = (args, options) => {
		const fullArgs = options?.auth
			? [
					"-c",
					`http.https://github.com/.extraheader=AUTHORIZATION: basic ${basicAuth}`,
					...args,
				]
			: args;
		return execFileSync("git", fullArgs, {
			cwd: repoRoot,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		}).trim();
	};

	const githubApi: PrOrchestrationDeps["githubApi"] = async <T>(
		apiPath: string,
		options?: { method?: string; body?: unknown },
	): Promise<T> => {
		const response = await fetch(`https://api.github.com${apiPath}`, {
			method: options?.method ?? "GET",
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: "application/vnd.github+json",
				"X-GitHub-Api-Version": "2022-11-28",
				...(options?.body !== undefined
					? { "Content-Type": "application/json" }
					: {}),
			},
			body:
				options?.body !== undefined ? JSON.stringify(options.body) : undefined,
			signal: AbortSignal.timeout(30_000),
		});
		if (!response.ok) {
			const text = await response.text().catch(() => "");
			throw new Error(
				`GitHub API ${options?.method ?? "GET"} ${apiPath} failed: HTTP ${response.status} ${response.statusText}${text ? ` — ${text}` : ""}`,
			);
		}
		return (await response.json()) as T;
	};

	return {
		git,
		githubApi,
		log: (msg) => console.log(msg),
		warn: (msg) =>
			console.log(
				process.env.GITHUB_ACTIONS === "true"
					? `::warning::${msg}`
					: `Warning: ${msg}`,
			),
	};
};

export const openOrUpdateCleanupPr = async (
	result: AuditResult,
	options: {
		repo: string;
		base?: string;
		branch?: string;
		deps: PrOrchestrationDeps;
	},
): Promise<PrOrchestrationOutcome> => {
	const { repo, deps } = options;
	const base = options.base ?? DEFAULT_BASE_BRANCH;
	const branch = options.branch ?? CLEANUP_BRANCH;
	const count = result.unusedFiles.length;

	if (count === 0) {
		deps.log("No unused images found.");
		return { action: "clean" };
	}

	const owner = repo.split("/")[0];
	const title = formatPrTitle(count);
	const body = renderPrBody(result, { repo, branch: base });

	const openPrs = await deps.githubApi<Array<{ number: number }>>(
		`/repos/${repo}/pulls?head=${encodeURIComponent(`${owner}:${branch}`)}&base=${encodeURIComponent(base)}&state=open&per_page=1`,
	);
	const openPr = openPrs[0]?.number;

	const lsRemote = deps.git([
		"ls-remote",
		"--heads",
		"origin",
		`refs/heads/${branch}`,
	]);
	const remoteSha = lsRemote ? lsRemote.split(/\s+/)[0] : "";

	// The cleanup branch is reused across runs. Only rewrite it when every
	// non-merge commit on it is bot-authored; merges of production (the
	// "Update branch" button) are safe to discard.
	if (remoteSha) {
		const comparison = await deps.githubApi<{
			commits: Array<{
				parents: unknown[];
				commit: { author?: { email?: string } };
			}>;
		}>(
			`/repos/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}`,
		);
		const humanCommits = comparison.commits.filter(
			(commit) =>
				commit.parents.length === 1 &&
				commit.commit.author?.email !== BOT_EMAIL,
		);
		if (humanCommits.length > 0) {
			if (openPr !== undefined) {
				deps.warn(
					`${branch} has manual commits; not force-pushing. Commented on #${openPr}.`,
				);
				await deps.githubApi(`/repos/${repo}/issues/${openPr}/comments`, {
					method: "POST",
					body: {
						body: `A new image audit found ${count} unused image(s), but this branch has manual commits, so the bot did not force-push. Merge this PR (or drop the manual commits), then re-run the **Image audit** workflow.`,
					},
				});
				return { action: "manual-commits", prNumber: openPr };
			}
			throw new Error(
				`${branch} has manual commits but no open PR. Open a PR for it or delete the branch, then re-run this workflow.`,
			);
		}
	}

	// Rebuild the branch from the current production tip so the PR only ever
	// contains the unused image deletions.
	deps.git([
		"fetch",
		"--no-tags",
		"--depth=1",
		"origin",
		`+refs/heads/${base}:refs/remotes/origin/${base}`,
	]);
	deps.git(["checkout", "--force", "-B", branch, `origin/${base}`]);
	deps.git(["rm", "--ignore-unmatch", "--", ...result.unusedFiles]);

	const stagedChanges = deps.git(["diff", "--cached", "--name-only"]);
	if (!stagedChanges) {
		deps.log(`${base} already has all listed images removed; nothing to do.`);
		return { action: "already-removed" };
	}

	deps.git(["config", "user.name", BOT_NAME]);
	deps.git(["config", "user.email", BOT_EMAIL]);
	deps.git(["commit", "--no-verify", "-m", title]);

	// Skip the push (and a redundant CI run) when the branch already has
	// exactly this change on top of the current production tip.
	let sameTree = false;
	if (remoteSha) {
		deps.git([
			"fetch",
			"--no-tags",
			"--depth=2",
			"origin",
			`+refs/heads/${branch}:refs/remotes/origin/${branch}`,
		]);
		const remoteTree = deps.git(["rev-parse", `origin/${branch}^{tree}`]);
		const headTree = deps.git(["rev-parse", "HEAD^{tree}"]);
		sameTree = remoteTree === headTree;
	}

	if (sameTree) {
		deps.log(`${branch} is already up to date; not pushing.`);
	} else {
		deps.git(
			[
				"push",
				`--force-with-lease=refs/heads/${branch}:${remoteSha}`,
				"origin",
				`HEAD:refs/heads/${branch}`,
			],
			{ auth: true },
		);
	}

	if (openPr !== undefined) {
		await deps.githubApi(`/repos/${repo}/pulls/${openPr}`, {
			method: "PATCH",
			body: { title, body },
		});
		deps.log(`Updated #${openPr}`);
		return { action: "updated", prNumber: openPr, pushed: !sameTree };
	}

	const created = await deps.githubApi<{ number: number; html_url: string }>(
		`/repos/${repo}/pulls`,
		{
			method: "POST",
			body: { title, body, head: branch, base },
		},
	);
	deps.log(`Created #${created.number}: ${created.html_url}`);
	return { action: "created", prNumber: created.number, pushed: !sameTree };
};

const printUsage = () => {
	console.log(`Usage: tsx bin/audit-unused-images.ts [options]

Audits src/assets/images/ for unreferenced image files.
Runs in dry-run mode by default (no files are deleted).

Options:
  --delete         Delete unused image files from the working tree
  --json           Print the JSON summary to stdout
  --pr-body        Print the rendered PR body to stdout
  --github-output  Write status/count outputs to $GITHUB_OUTPUT (for CI)
  --open-pr        Push bot/remove-unused-images and open/update PR (requires GH_TOKEN)
  -h, --help       Show this help message`);
};

const main = async (): Promise<void> => {
	const args = new Set(process.argv.slice(2));
	if (args.has("--help") || args.has("-h")) {
		printUsage();
		return;
	}

	const shouldDelete = args.has("--delete");
	const printJson = args.has("--json");
	const printPrBody = args.has("--pr-body");
	const writeGithubOutput = args.has("--github-output");
	const openPr = args.has("--open-pr");

	const result = findUnusedImages(REPO_ROOT);
	const summary = buildSummary(result);

	if (openPr) {
		const token = process.env.GH_TOKEN;
		if (!token) {
			throw new Error("GH_TOKEN is required when using --open-pr.");
		}
		const repo =
			process.env.GH_REPO ??
			process.env.GITHUB_REPOSITORY ??
			DEFAULT_GITHUB_REPO;
		await openOrUpdateCleanupPr(result, {
			repo,
			deps: createRealPrDeps(token, REPO_ROOT),
		});
		return;
	}

	if (shouldDelete && result.unusedFiles.length > 0) {
		for (const relPath of result.unusedFiles) {
			await unlink(join(REPO_ROOT, relPath));
		}
	}

	if (writeGithubOutput) {
		const githubOutput = process.env.GITHUB_OUTPUT;
		if (githubOutput) {
			await appendFile(
				githubOutput,
				`status=${summary.status}\ncount=${summary.count}\n`,
				"utf8",
			);
		}
		console.log(
			`Audited ${result.totalImages} images across ${result.scannedFiles} source files: ${result.unusedFiles.length} unused.`,
		);
		return;
	}

	if (printJson) {
		console.log(JSON.stringify(summary, null, 2));
		return;
	}

	if (printPrBody) {
		if (result.unusedFiles.length > 0) {
			console.log(renderPrBody(result));
		} else {
			console.log("No unused images found.");
		}
		return;
	}

	// Default interactive local replay output
	console.log(
		`Audited ${result.totalImages} images across ${result.scannedFiles} source files.`,
	);
	if (result.unusedFiles.length === 0) {
		console.log("No unused images found.");
		return;
	}

	const verb = shouldDelete ? "Deleted" : "Found";
	console.log(`${verb} ${result.unusedFiles.length} unused image(s):\n`);
	for (const file of result.unusedFiles) {
		console.log(`  ${file}`);
	}
	if (!shouldDelete) {
		console.log(
			"\nDry run: no files were deleted. Pass --delete to remove them, or --pr-body to preview the PR description.",
		);
	}
};

const isDirectRun =
	process.argv[1] !== undefined &&
	import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
	main().catch((err: unknown) => {
		console.error(`Error: ${err instanceof Error ? err.message : err}`);
		process.exit(1);
	});
}
