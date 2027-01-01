import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
	buildSummary,
	findUnusedImages,
	formatPrTitle,
	isImageReferenced,
	normalizeCorpus,
	openOrUpdateCleanupPr,
	renderPrBody,
	type AuditResult,
	type PrOrchestrationDeps,
} from "./audit-unused-images";

const tempDirs: string[] = [];

const makeTempRepo = async (files: Record<string, string>): Promise<string> => {
	const root = await mkdtemp(join(tmpdir(), "audit-unused-images-test-"));
	tempDirs.push(root);
	for (const [relPath, content] of Object.entries(files)) {
		const fullPath = join(root, relPath);
		fs.mkdirSync(dirname(fullPath), { recursive: true });
		fs.writeFileSync(fullPath, content, "utf8");
	}
	return root;
};

afterEach(async () => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) await rm(dir, { recursive: true, force: true });
	}
});

describe("audit-unused-images", () => {
	it("detects unused images across all image extensions while ignoring referenced ones", async () => {
		const repo = await makeTempRepo({
			"src/assets/images/product/used.png": "",
			"src/assets/images/product/used-astro.png": "",
			"src/assets/images/product/used-ts.svg": "",
			"src/assets/images/product/unused.jpg": "",
			"src/assets/images/changelog/product/unused.gif": "",
			"src/assets/images/product/.gitkeep": "",
			"src/content/docs/product/index.mdx":
				"![Used](~/assets/images/product/used.png)",
			"src/components/Widget.astro":
				'import img from "~/assets/images/product/used-astro.png";',
			"src/components/data.ts":
				'import icon from "~/assets/images/product/used-ts.svg";',
		});

		const result = findUnusedImages(repo);
		expect(result.totalImages).toBe(5);
		expect(result.scannedFiles).toBe(3);
		expect(result.unusedFiles).toEqual([
			"src/assets/images/changelog/product/unused.gif",
			"src/assets/images/product/unused.jpg",
		]);
		expect(buildSummary(result)).toEqual({
			status: "found",
			count: 2,
			total_images: 5,
			scanned_files: 3,
			files: [
				"src/assets/images/changelog/product/unused.gif",
				"src/assets/images/product/unused.jpg",
			],
		});
	});

	it("handles double slashes, spaces, and URL-encoded paths", () => {
		const corpus = normalizeCorpus(
			[
				"![a](~/assets/images/pages/how-to//custom.png)",
				"![b](~/assets/images/changelog/Analytics%20Dashboards.png)",
				"![c](~/assets/images/changelog/Raw Space.png)",
			].join("\n"),
		);

		expect(isImageReferenced("pages/how-to/custom.png", corpus)).toBe(true);
		expect(
			isImageReferenced("changelog/Analytics Dashboards.png", corpus),
		).toBe(true);
		expect(isImageReferenced("changelog/Raw Space.png", corpus)).toBe(true);
	});

	it("does not treat substring basename collisions as referenced", () => {
		const corpus = normalizeCorpus(
			"![a](~/assets/images/ai-search/individual-file-indexing.png)",
		);
		expect(isImageReferenced("ai-search/indexing.png", corpus)).toBe(false);
	});

	it("matches import.meta.glob components-gallery images by basename", () => {
		const corpus = normalizeCorpus(
			'imagePath: imageSrc("rtk-setup-screen.png")',
		);
		expect(
			isImageReferenced(
				"realtime/realtimekit/web/components-gallery/rtk-setup-screen.png",
				corpus,
			),
		).toBe(true);
		expect(
			isImageReferenced(
				"realtime/realtimekit/web/components-gallery/rtk-unused.png",
				corpus,
			),
		).toBe(false);
	});

	it("renders a PR body tagging @mvvmm and linking removed images to GitHub", () => {
		// Links use the repository the audit runs in, which differs on forks.
		vi.stubEnv("GITHUB_REPOSITORY", "cloudflare/cloudflare-docs");
		onTestFinished(() => {
			vi.unstubAllEnvs();
		});

		const body = renderPrBody({
			totalImages: 100,
			scannedFiles: 50,
			unusedFiles: [
				"src/assets/images/foo/a.png",
				"src/assets/images/bar/has space.svg",
			],
		});

		expect(formatPrTitle(1)).toBe("chore: remove 1 unused image");
		expect(formatPrTitle(2)).toBe("chore: remove 2 unused images");
		expect(body).toContain("Removes 2 unused images");
		expect(body).toContain("cc @mvvmm");
		expect(body).toContain(
			"- [`src/assets/images/foo/a.png`](https://github.com/cloudflare/cloudflare-docs/blob/production/src/assets/images/foo/a.png)",
		);
		expect(body).toContain(
			"- [`src/assets/images/bar/has space.svg`](https://github.com/cloudflare/cloudflare-docs/blob/production/src/assets/images/bar/has%20space.svg)",
		);
	});
});

describe("openOrUpdateCleanupPr", () => {
	const sampleResult: AuditResult = {
		totalImages: 10,
		scannedFiles: 5,
		unusedFiles: ["src/assets/images/foo/a.png"],
	};

	const createMockDeps = (overrides?: {
		git?: (args: string[], options?: { auth?: boolean }) => string;
		githubApi?: (
			path: string,
			options?: { method?: string; body?: unknown },
		) => Promise<unknown>;
	}): {
		deps: PrOrchestrationDeps;
		gitCalls: Array<{ args: string[]; auth?: boolean }>;
		apiCalls: Array<{ path: string; method?: string; body?: unknown }>;
	} => {
		const gitCalls: Array<{ args: string[]; auth?: boolean }> = [];
		const apiCalls: Array<{ path: string; method?: string; body?: unknown }> =
			[];

		const deps: PrOrchestrationDeps = {
			git: (args, options) => {
				gitCalls.push({ args, auth: options?.auth });
				return overrides?.git ? overrides.git(args, options) : "";
			},
			githubApi: async <T>(
				path: string,
				options?: { method?: string; body?: unknown },
			): Promise<T> => {
				apiCalls.push({ path, method: options?.method, body: options?.body });
				return (
					overrides?.githubApi
						? await overrides.githubApi(path, options)
						: undefined
				) as T;
			},
			log: vi.fn(),
			warn: vi.fn(),
		};

		return { deps, gitCalls, apiCalls };
	};

	it("creates a new PR when no branch or open PR exists", async () => {
		const { deps, gitCalls, apiCalls } = createMockDeps({
			git: (args) => {
				if (args[0] === "ls-remote") return "";
				if (args[0] === "diff") return "src/assets/images/foo/a.png";
				return "";
			},
			githubApi: async (path, options) => {
				if (path.startsWith("/repos/cloudflare/cloudflare-docs/pulls?")) {
					return [];
				}
				if (
					path === "/repos/cloudflare/cloudflare-docs/pulls" &&
					options?.method === "POST"
				) {
					return {
						number: 123,
						html_url: "https://github.com/cloudflare/cloudflare-docs/pull/123",
					};
				}
				return undefined;
			},
		});

		const outcome = await openOrUpdateCleanupPr(sampleResult, {
			repo: "cloudflare/cloudflare-docs",
			deps,
		});

		expect(outcome).toEqual({
			action: "created",
			prNumber: 123,
			pushed: true,
		});
		expect(
			gitCalls.some(
				(c) =>
					c.args[0] === "push" &&
					c.auth === true &&
					c.args[1] ===
						"--force-with-lease=refs/heads/bot/remove-unused-images:",
			),
		).toBe(true);
		expect(apiCalls.at(-1)).toMatchObject({
			path: "/repos/cloudflare/cloudflare-docs/pulls",
			method: "POST",
			body: {
				title: "chore: remove 1 unused image",
				head: "bot/remove-unused-images",
				base: "production",
			},
		});
	});

	it("skips push when remote branch tree matches HEAD and updates existing PR", async () => {
		const { deps, gitCalls, apiCalls } = createMockDeps({
			git: (args) => {
				if (args[0] === "ls-remote") {
					return "abc123\trefs/heads/bot/remove-unused-images";
				}
				if (args[0] === "diff") return "src/assets/images/foo/a.png";
				if (args[0] === "rev-parse") return "same-tree-sha";
				return "";
			},
			githubApi: async (path) => {
				if (path.startsWith("/repos/cloudflare/cloudflare-docs/pulls?")) {
					return [{ number: 456 }];
				}
				if (path.includes("/compare/")) {
					return {
						commits: [
							{
								parents: [{}],
								commit: {
									author: {
										email: "cloudflare-docs-bot[bot]@users.noreply.github.com",
									},
								},
							},
						],
					};
				}
				return {};
			},
		});

		const outcome = await openOrUpdateCleanupPr(sampleResult, {
			repo: "cloudflare/cloudflare-docs",
			deps,
		});

		expect(outcome).toEqual({
			action: "updated",
			prNumber: 456,
			pushed: false,
		});
		expect(gitCalls.some((c) => c.args[0] === "push")).toBe(false);
		expect(apiCalls.at(-1)).toMatchObject({
			path: "/repos/cloudflare/cloudflare-docs/pulls/456",
			method: "PATCH",
		});
	});

	it("comments on open PR and refuses to force-push when branch has manual commits", async () => {
		const { deps, gitCalls, apiCalls } = createMockDeps({
			git: (args) => {
				if (args[0] === "ls-remote") {
					return "abc123\trefs/heads/bot/remove-unused-images";
				}
				return "";
			},
			githubApi: async (path) => {
				if (path.startsWith("/repos/cloudflare/cloudflare-docs/pulls?")) {
					return [{ number: 789 }];
				}
				if (path.includes("/compare/")) {
					return {
						commits: [
							{
								parents: [{}],
								commit: { author: { email: "human@cloudflare.com" } },
							},
						],
					};
				}
				return {};
			},
		});

		const outcome = await openOrUpdateCleanupPr(sampleResult, {
			repo: "cloudflare/cloudflare-docs",
			deps,
		});

		expect(outcome).toEqual({ action: "manual-commits", prNumber: 789 });
		expect(gitCalls.some((c) => c.args[0] === "push")).toBe(false);
		expect(apiCalls.at(-1)).toMatchObject({
			path: "/repos/cloudflare/cloudflare-docs/issues/789/comments",
			method: "POST",
		});
	});
});
