import { expect } from "vitest";
import { describeEval, toolCalls } from "vitest-evals";
import {
	buildSpecialistMessage,
	type StyleGuideReviewerInitialData,
} from "../lib/review/agent-input";
import { createFlueAgentHarness } from "./harness";
import { file, plan, pr } from "./review-fixtures";

type Input = {
	files: ReturnType<typeof file>[];
	initialData: StyleGuideReviewerInitialData;
};
const harness = createFlueAgentHarness<Input>({
	baseUrl: process.env.FLUE_BASE_URL ?? "http://localhost:5173",
	agentName: "style-guide-reviewer",
	dataKey: "review",
	message: "",
	token: process.env.DOCS_FLUE_INTERNAL_TOKEN,
	buildInitialData: (input) => (input as Input).initialData,
	buildMessage: (input) => {
		const value = input as Input;
		return buildSpecialistMessage({
			specialist: "style",
			pr,
			plan: plan("style", value.files),
			files: value.files,
		});
	},
});
const input = (
	source: string,
	path = "src/content/docs/workers/example.mdx",
): Input => ({
	files: [file(path, source)],
	initialData: {
		runId: "eval-style",
		pr: pr.number,
		headSha: "head",
		baseSha: "base",
		specialist: "style",
		tier: "inline",
	},
});
describeEval("style-guide reviewer", { harness }, (it) => {
	it("flags a full internal URL", async ({ run }) => {
		const result = await run(
			input(
				"@@ -1 +1 @@\n+Refer to [Workers](https://developers.cloudflare.com/workers/).\n",
			),
		);
		expect(
			(result.output as { findings: Array<{ title: string }> }).findings.length,
		).toBeGreaterThan(0);
		expect(toolCalls(result).map((call) => call.name)).toContain(
			"submit_review",
		);
	});
	it("passes a root-relative link", async ({ run }) => {
		const result = await run(
			input("@@ -1 +1 @@\n+Refer to [Workers](/workers/).\n"),
		);
		expect((result.output as { findings: unknown[] }).findings).toHaveLength(0);
	});
	it("flags a body H1", async ({ run }) => {
		const result = await run(input("@@ -1 +1 @@\n+# Workers guide\n"));
		expect(
			(result.output as { findings: unknown[] }).findings.length,
		).toBeGreaterThan(0);
	});
	it("flags a missing Oxford comma", async ({ run }) => {
		const result = await run(
			input("@@ -1 +1 @@\n+Workers, KV and D1 support this feature.\n"),
		);
		expect(
			(result.output as { findings: unknown[] }).findings.length,
		).toBeGreaterThan(0);
	});
	it("flags a Wrangler exec command with no cf equivalent", async ({ run }) => {
		const result = await run(
			input(
				'@@ -1 +1 @@\n+<PackageManagers type="exec" pkg="wrangler" args="r2 bucket create my-bucket" />\n',
			),
		);
		expect(
			(result.output as { findings: unknown[] }).findings.length,
		).toBeGreaterThan(0);
	});
	it("passes a Wrangler exec command with a cf equivalent", async ({ run }) => {
		const result = await run(
			input(
				'@@ -1 +1 @@\n+<PackageManagers type="exec" pkg="wrangler" args="r2 bucket create my-bucket" cfCommand="cf r2 buckets create --name my-bucket" />\n',
			),
		);
		expect((result.output as { findings: unknown[] }).findings).toHaveLength(0);
	});
	it("flags a bare Wrangler command with no cf equivalent", async ({ run }) => {
		const result = await run(
			input(
				"@@ -1,2 +1,5 @@\n Upload the file:\n \n+```sh\n+npx wrangler r2 object put my-bucket/hello.txt --file=./hello.txt --remote\n+```\n",
			),
		);
		expect(
			(result.output as { findings: unknown[] }).findings.length,
		).toBeGreaterThan(0);
	});
	it("passes a Wrangler command inside the Wrangler CLI variant", async ({
		run,
	}) => {
		const result = await run(
			input(
				'@@ -1,9 +1,9 @@\n <CliVariants>\n <CliVariant cli="wrangler">\n \n ```sh\n-npx wrangler r2 object put my-bucket/hello.txt --file=./hello.txt\n+npx wrangler r2 object put my-bucket/hello.txt --file=./hello.txt --remote\n ```\n \n </CliVariant>\n <CliVariant cli="cf">\n',
			),
		);
		expect((result.output as { findings: unknown[] }).findings).toHaveLength(0);
	});
	it("passes a Wrangler command in the Wrangler docs", async ({ run }) => {
		const result = await run(
			input(
				"@@ -1,2 +1,5 @@\n Deploy your Worker:\n \n+```sh\n+npx wrangler deploy\n+```\n",
				"src/content/docs/workers/wrangler/commands/general.mdx",
			),
		);
		expect((result.output as { findings: unknown[] }).findings).toHaveLength(0);
	});
	it("flags cf run through Bun", async ({ run }) => {
		const result = await run(
			input("@@ -0,0 +1,3 @@\n+```sh\n+bunx cf deploy\n+```\n"),
		);
		expect(
			(result.output as { findings: unknown[] }).findings.length,
		).toBeGreaterThan(0);
	});
});
