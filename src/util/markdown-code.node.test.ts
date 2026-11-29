import { renderEntryAsMarkdown } from "@cloudflare/nimbus-docs/runtime";
import { describe, expect, test } from "vitest";
import { markdownCode } from "./markdown-code";

function render(body: string) {
	return renderEntryAsMarkdown(
		{ body, filePath: "example.mdx" },
		{ componentMap: { Code: markdownCode } },
	);
}

describe("Code in generated Markdown", () => {
	test("keeps copyable shell commands inside a numbered step", () => {
		const command =
			'PROJECT=my-pages-project\ncf pages get "$PROJECT" > pages-project.json';
		const body = `<Steps>\n\n1. Save your settings.\n\n   <Code lang="sh" code={${JSON.stringify(command)}} />\n\n</Steps>`;

		expect(render(body)).toBe(
			`1. Save your settings.\n\n   \`\`\`sh\n   ${command.replaceAll("\n", "\n   ")}\n   \`\`\``,
		);
	});

	test("uses a longer fence when the code contains a fence", () => {
		const code = "```sh\ncf --version\n```";
		const body = `<Code lang="md" code={${JSON.stringify(code)}} />`;

		expect(render(body)).toBe(`\`\`\`\`md\n${code}\n\`\`\`\``);
	});

	test("does not evaluate MDX expressions or discard inline children", () => {
		expect(render('<Code lang="sh" code={command} />')).toBe("");
		expect(render("Error: <Code>NoSuchKey</Code>")).toBe("Error: NoSuchKey");
	});
});
