import { describe, expect, it } from "vitest";
import {
	buildManifestFromFiles,
	extractExternalLinksFromMdx,
	normalizeCheckableExternalUrl,
	productFromFilePath,
} from "./generate-external-links-manifest";

describe("normalizeCheckableExternalUrl", () => {
	it("accepts normal external URLs, strips fragments, and unescapes markdown backslashes", () => {
		expect(
			normalizeCheckableExternalUrl("https://blog.cloudflare.com/post#section"),
		).toBe("https://blog.cloudflare.com/post");
		expect(
			normalizeCheckableExternalUrl(
				"https://en.wikipedia.org/wiki/Quantization_\\(signal_processing\\)",
			),
		).toBe("https://en.wikipedia.org/wiki/Quantization_(signal_processing)");
		expect(
			normalizeCheckableExternalUrl(
				"https://support.google.com/accounts/answer/1066447?hl=en\\&oco=0",
			),
		).toBe("https://support.google.com/accounts/answer/1066447?hl=en&oco=0");
	});

	it("skips internal, placeholder, localhost, private IP, and bot-blocking hosts", () => {
		const skipped = [
			"https://developers.cloudflare.com/workers/",
			"https://dash.cloudflare.com/profile",
			"https://cloudflare.com/cdn-cgi/trace",
			"http://localhost:8787/test",
			"http://127.0.0.1:3000",
			"https://10.0.0.1/status",
			"https://192.168.1.1/admin",
			"https://172.16.0.5/api",
			"https://192.0.2.1/doc",
			"https://example.com/foo",
			"https://sub.example.org/bar",
			"https://foo.example/baz",
			"https://mydomain.com/path",
			"https://your_team_domain.cloudflareaccess.com/browser",
			"https://x.com/cloudflare",
			"https://www.linkedin.com/company/cloudflare",
			"https://api.service.com/v1/{zone_id}/dns",
			"https://api.service.com/v1/<YOUR_TOKEN>",
			"https://api.service.com/v1/YOUR_ACCOUNT_ID",
			"mailto:test@cloudflare.com",
		];
		for (const url of skipped) {
			expect(normalizeCheckableExternalUrl(url), url).toBeNull();
		}
	});
});

describe("productFromFilePath", () => {
	it("extracts product slug from docs and partials paths", () => {
		expect(productFromFilePath("src/content/docs/workers/index.mdx")).toBe(
			"workers",
		);
		expect(
			productFromFilePath("src/content/partials/r2/create-bucket.mdx"),
		).toBe("r2");
		expect(productFromFilePath("src/pages/index.mdx")).toBe("other");
	});
});

describe("extractExternalLinksFromMdx", () => {
	it("extracts markdown, reference, JSX href, and frontmatter links with exact line numbers", () => {
		const mdx = [
			"---",
			"title: Test",
			"external_link: https://status.cloudflare.com/",
			"---",
			"",
			"Read [Cloudflare blog](https://blog.cloudflare.com/workers) and [Wiki](https://en.wikipedia.org/wiki/DNS_(protocol)).",
			"",
			'<a href="https://github.com/cloudflare/workers-sdk">SDK</a>',
			"",
			"[ref]: https://www.rfc-editor.org/rfc/rfc9110",
		].join("\n");

		expect(extractExternalLinksFromMdx(mdx)).toEqual([
			{ url: "https://status.cloudflare.com/", line: 3 },
			{ url: "https://blog.cloudflare.com/workers", line: 6 },
			{ url: "https://en.wikipedia.org/wiki/DNS_(protocol)", line: 6 },
			{ url: "https://github.com/cloudflare/workers-sdk", line: 8 },
			{ url: "https://www.rfc-editor.org/rfc/rfc9110", line: 10 },
		]);
	});

	it("ignores URLs inside fenced code blocks, inline code, and HTML/MDX comments", () => {
		const mdx = [
			"Before: [good](https://blog.cloudflare.com/one)",
			"```ts",
			'const u = "[bad](https://blog.cloudflare.com/fenced)";',
			'<a href="https://blog.cloudflare.com/fenced-href">x</a>',
			"```",
			'Inline `[bad](https://blog.cloudflare.com/inline)` and `href="https://blog.cloudflare.com/inline2"`.',
			"<!-- [bad](https://blog.cloudflare.com/html-comment) -->",
			"{/* [bad](https://blog.cloudflare.com/mdx-comment) */}",
			"After: [good2](https://blog.cloudflare.com/two)",
		].join("\n");

		expect(extractExternalLinksFromMdx(mdx)).toEqual([
			{ url: "https://blog.cloudflare.com/one", line: 1 },
			{ url: "https://blog.cloudflare.com/two", line: 9 },
		]);
	});
});

describe("buildManifestFromFiles", () => {
	it("deduplicates URLs across files and sorts deterministically", () => {
		const manifest = buildManifestFromFiles(
			[
				{
					file: "src/content/docs/workers/a.mdx",
					content: "See [A](https://github.com/cloudflare/wrangler#readme)",
				},
				{
					file: "src/content/docs/r2/b.mdx",
					content:
						"Line 1\nSee [B](https://github.com/cloudflare/wrangler) and [C](https://blog.cloudflare.com/)",
				},
			],
			{ commitSha: "abc123", generatedAt: "2026-01-01T00:00:00.000Z" },
		);

		expect(manifest).toEqual({
			version: 1,
			commitSha: "abc123",
			generatedAt: "2026-01-01T00:00:00.000Z",
			filesScanned: 2,
			links: [
				{
					url: "https://blog.cloudflare.com/",
					sources: [
						{ file: "src/content/docs/r2/b.mdx", line: 2, product: "r2" },
					],
				},
				{
					url: "https://github.com/cloudflare/wrangler",
					sources: [
						{ file: "src/content/docs/r2/b.mdx", line: 2, product: "r2" },
						{
							file: "src/content/docs/workers/a.mdx",
							line: 1,
							product: "workers",
						},
					],
				},
			],
		});
	});
});
