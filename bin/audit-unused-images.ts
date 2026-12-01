#!/usr/bin/env tsx

/**
 * Audit `src/assets/images/` for image files that are not referenced anywhere
 * in `src/` (MDX, Astro, TypeScript/JavaScript, JSON, YAML, CSS, HTML).
 *
 * Outputs, for `.github/workflows/image-audit.yml`:
 *   - $SUMMARY_PATH: JSON summary; `status` is "found" or "clean", with
 *     `count` and `files` (repo-relative POSIX paths).
 *   - $PR_BODY_PATH: markdown PR body (only when `status` is "found").
 *
 * Local replay (dry-run by default):
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --pr-body
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --json
 *   pnpm dlx tsx@4.23.15 bin/audit-unused-images.ts --delete
 *
 * Deliberately dependency-free (Node builtins only, no repo imports) so the
 * workflow can run it via `pnpm dlx tsx` without installing the dependency
 * tree.
 */
import fs from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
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

export const renderPrBody = (
	result: AuditResult,
	options: { repo?: string; branch?: string } = {},
): string => {
	const count = result.unusedFiles.length;
	const noun = count === 1 ? "image" : "images";
	const listed = result.unusedFiles.slice(0, MAX_LISTED_FILES);
	const more = count - listed.length;
	const repo =
		options.repo ?? process.env.GITHUB_REPOSITORY ?? DEFAULT_GITHUB_REPO;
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

const printUsage = () => {
	console.log(`Usage: tsx bin/audit-unused-images.ts [options]

Audits src/assets/images/ for unreferenced image files.
Runs in dry-run mode by default (no files are deleted).

Options:
  --delete    Delete unused image files from the working tree
  --json      Print the JSON summary to stdout
  --pr-body   Print the rendered PR body to stdout
  -h, --help  Show this help message

Environment variables (used by .github/workflows/image-audit.yml):
  SUMMARY_PATH  Write JSON summary to this path
  PR_BODY_PATH  Write rendered PR body to this path (when unused files exist)`);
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

	const result = findUnusedImages(REPO_ROOT);
	const summary = buildSummary(result);
	const body = result.unusedFiles.length > 0 ? renderPrBody(result) : undefined;

	if (shouldDelete && result.unusedFiles.length > 0) {
		for (const relPath of result.unusedFiles) {
			await unlink(join(REPO_ROOT, relPath));
		}
	}

	const summaryPath = process.env.SUMMARY_PATH;
	const prBodyPath = process.env.PR_BODY_PATH;

	if (summaryPath) {
		await writeFile(
			summaryPath,
			`${JSON.stringify(summary, null, 2)}\n`,
			"utf8",
		);
	}
	if (prBodyPath && body !== undefined) {
		await writeFile(prBodyPath, body, "utf8");
	}

	if (summaryPath || prBodyPath) {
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
		if (body !== undefined) {
			console.log(body);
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
