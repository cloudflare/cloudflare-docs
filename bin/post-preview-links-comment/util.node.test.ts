import { describe, expect, test } from "vitest";
import { DOCS_BASE_URL } from "./constants";
import { filenameToPath, previewUrlFromWorkersBuildsComment } from "./util";

describe("filenameToPath", () => {
	test("index", () => {
		expect(filenameToPath("src/content/docs/workers/index.mdx")).toEqual(
			"workers/",
		);
	});

	test("index base", () => {
		expect(
			`${DOCS_BASE_URL}/${filenameToPath("src/content/docs/workers/index.mdx")}`,
		).toEqual("https://developers.cloudflare.com/workers/");
	});

	test("folder", () => {
		expect(
			filenameToPath("src/content/docs/workers/get-started/cli.mdx"),
		).toEqual("workers/get-started/cli/");
	});

	test("1.1.1.1", () => {
		expect(filenameToPath("src/content/docs/1111/index.mdx")).toEqual(
			"1.1.1.1/",
		);
	});

	test("changelog", () => {
		expect(
			filenameToPath("src/content/changelog/workers/2025-02-05-title.mdx"),
		).toEqual("changelog/post/2025-02-05-title/");
	});

	test("changelog base", () => {
		expect(
			`${DOCS_BASE_URL}/${filenameToPath("src/content/changelog/workers/2025-02-05-title.mdx")}`,
		).toEqual(
			"https://developers.cloudflare.com/changelog/post/2025-02-05-title/",
		);
	});
});

describe("previewUrlFromWorkersBuildsComment", () => {
	const comment = (rows: unknown[]) =>
		`[cloudflare-bot-data]: #${Buffer.from(JSON.stringify({ version: 2, rows })).toString("base64")}\n\nCloudflare builds and deploys previews for this pull request.`;

	test("reads the deployed preview", () => {
		expect(
			previewUrlFromWorkersBuildsComment(
				comment([
					{
						status: "Deployed",
						deployment_urls: [
							"https://4f9ad086.previews.developers.cloudflare.com",
						],
					},
				]),
			),
		).toBe("https://4f9ad086.previews.developers.cloudflare.com");
	});

	test("waits for a deployment", () => {
		expect(
			previewUrlFromWorkersBuildsComment(comment([{ status: "Building" }])),
		).toBeUndefined();
	});

	test("rejects a host that is not a docs preview", () => {
		expect(
			previewUrlFromWorkersBuildsComment(
				comment([
					{
						status: "Deployed",
						deployment_urls: [
							"https://previews.developers.cloudflare.com.example.com",
						],
					},
				]),
			),
		).toBeUndefined();
	});

	test("ignores other comments and malformed data", () => {
		expect(previewUrlFromWorkersBuildsComment("LGTM")).toBeUndefined();
		expect(
			previewUrlFromWorkersBuildsComment("[cloudflare-bot-data]: #not-json"),
		).toBeUndefined();
	});
});
