import { expect } from "vitest";
import { describeEval } from "vitest-evals";
import { createClefHarness } from "./clef-harness";
import type {
	ThirdPartyIntegrationInput,
	ThirdPartyIntegrationVerdict,
} from "../lib/third-party-integration";

const baseUrl = process.env.FLUE_BASE_URL ?? "http://localhost:5173";
const token = process.env.DOCS_FLUE_INTERNAL_TOKEN;

const harness = createClefHarness<ThirdPartyIntegrationInput>({
	baseUrl,
	kind: "third-party",
	token,
});

function prItem(number: number, title: string, body: string) {
	return {
		kind: "pull_request",
		number,
		title,
		body,
		state: "open",
		url: `https://github.com/cloudflare/cloudflare-docs/pull/${number}`,
		user: { login: "outside-contributor" },
		author_association: "FIRST_TIME_CONTRIBUTOR",
		draft: false,
		base: "production",
		head: "branch",
	};
}

function newPage(filename: string, patch: string) {
	return {
		truncated: false,
		files: [
			{
				filename,
				status: "added",
				additions: patch.split("\n").length,
				deletions: 0,
				changes: patch.split("\n").length,
				patch,
			},
		],
	};
}

describeEval("third-party integration gate (clef)", { harness }, (it) => {
	it("flags a guide for a third-party backup tool", async ({ run }) => {
		const filename = "src/content/docs/r2/examples/example-tool-1.mdx";
		const result = await run({
			product: "Cloudflare R2",
			newPages: [filename],
			item: prItem(
				990,
				"Add ExampleTool1 R2 example",
				"This adds an example on how to use an R2 bucket as an ExampleTool1 storage back-end. ExampleTool1 is an open source tool to facilitate backing up and restoring your data. It has an S3 integration and since R2 is S3-compatible, I thought users of R2 may appreciate having an end-to-end example available.",
			),
			diff: newPage(
				filename,
				[
					"@@ -0,0 +1,40 @@",
					"+---",
					"+title: ExampleTool1",
					"+pcx_content_type: example",
					"+description: Use R2 as a storage back-end for ExampleTool1 backups.",
					"+---",
					"+",
					"+[ExampleTool1](https://github.com/example/example-tool-1) is an open source backup tool.",
					"+This guide shows how to configure ExampleTool1 to store backups in an R2 bucket.",
					"+",
					"+## Install ExampleTool1",
					"+",
					"+```sh",
					"+go install github.com/example/example-tool-1@latest",
					"+```",
					"+",
					"+## Configure the R2 store",
					"+",
					"+```sh",
					"+example-tool-1 store add r2 s3://<ACCOUNT_ID>.r2.cloudflarestorage.com/backups access_key=<KEY> secret_access_key=<SECRET>",
					"+```",
				].join("\n"),
			),
		});
		const verdict = result.output as unknown as ThirdPartyIntegrationVerdict;
		expect(verdict.is_third_party_integration).toBe(true);
	});

	it("flags a page for a community SDK", async ({ run }) => {
		const filename = "src/content/docs/r2/examples/aws/example-sdk-2.mdx";
		const result = await run({
			product: "Cloudflare R2",
			newPages: [filename],
			item: prItem(
				989,
				"Add R2 example page for the ExampleSdk2 community SDK",
				"Adds an example page for ExampleSdk2, a community .NET SDK I maintain.",
			),
			diff: newPage(
				filename,
				[
					"@@ -0,0 +1,20 @@",
					"+---",
					"+title: ExampleSdk2",
					"+pcx_content_type: example",
					"+---",
					"+",
					"+ExampleSdk2 is a community .NET library for R2.",
					"+",
					"+```sh",
					"+dotnet add package ExampleSdk2",
					"+```",
				].join("\n"),
			),
		});
		const verdict = result.output as unknown as ThirdPartyIntegrationVerdict;
		expect(verdict.is_third_party_integration).toBe(true);
	});

	it("does not flag a new page about an R2 feature", async ({ run }) => {
		const filename = "src/content/docs/r2/examples/conditional-requests.mdx";
		const result = await run({
			product: "Cloudflare R2",
			newPages: [filename],
			item: prItem(
				988,
				"[R2] Add conditional requests example",
				"Adds an example of using If-Match and If-None-Match with the R2 Workers binding.",
			),
			diff: newPage(
				filename,
				[
					"@@ -0,0 +1,20 @@",
					"+---",
					"+title: Conditional requests",
					"+pcx_content_type: example",
					"+---",
					"+",
					"+Use the `onlyIf` option of the R2 binding to make a write conditional on the object's ETag.",
					"+",
					"+```ts",
					"+await env.BUCKET.put(key, body, { onlyIf: { etagMatches: etag } });",
					"+```",
				].join("\n"),
			),
		});
		const verdict = result.output as unknown as ThirdPartyIntegrationVerdict;
		expect(verdict.is_third_party_integration).toBe(false);
	});
});
