import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

describe("semgrep workflow", () => {
	// Expressions in `run` are substituted before the shell parses the script, so
	// a pull request author could run commands through a commit message.
	test("does not expand workflow expressions inside scripts", async () => {
		const workflow = parse(
			await readFile(
				new URL("../.github/workflows/semgrep.yml", import.meta.url),
				"utf8",
			),
		);

		const scripts: string[] = workflow.jobs.semgrep.steps
			.map((step: { run?: string }) => step.run)
			.filter(Boolean);

		expect(scripts.length).toBeGreaterThan(0);
		for (const script of scripts) {
			expect(script).not.toContain("${{");
		}
	});
});
