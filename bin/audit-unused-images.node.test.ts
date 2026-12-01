import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	buildSummary,
	findUnusedImages,
	isImageReferenced,
	normalizeCorpus,
	renderPrBody,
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
		const body = renderPrBody({
			totalImages: 100,
			scannedFiles: 50,
			unusedFiles: [
				"src/assets/images/foo/a.png",
				"src/assets/images/bar/has space.svg",
			],
		});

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
