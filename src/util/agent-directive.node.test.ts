import { describe, expect, test } from "vitest";

import { shouldIncludeCfCliDirective } from "./agent-directive";

describe("shouldIncludeCfCliDirective", () => {
	test("includes standard product docs pages", () => {
		expect(
			shouldIncludeCfCliDirective({
				collection: "docs",
				entryId: "workers/get-started/guide",
			}),
		).toBe(true);
		expect(
			shouldIncludeCfCliDirective({
				collection: "docs",
				entryId: "dns",
			}),
		).toBe(true);
	});

	test("falls back to pathname for generated docs pages without entryId", () => {
		expect(
			shouldIncludeCfCliDirective({
				collection: "docs",
				pathname: "/workers-ai/models/llama-3.1-8b-instruct/",
			}),
		).toBe(true);
		expect(
			shouldIncludeCfCliDirective({
				collection: "docs",
				pathname: "/cf/agents/",
			}),
		).toBe(false);
	});

	test.each([
		"cf",
		"cf/agents",
		"style-guide/how-we-docs/ai-consumability",
		"support/troubleshooting/http-status-codes",
		"changelog",
		"changelog/workers",
	])("excludes %s", (entryId) => {
		expect(
			shouldIncludeCfCliDirective({
				collection: "docs",
				entryId,
			}),
		).toBe(false);
	});

	test("excludes root index and non-docs collections", () => {
		expect(
			shouldIncludeCfCliDirective({
				collection: "docs",
				entryId: "index",
			}),
		).toBe(false);
		expect(
			shouldIncludeCfCliDirective({
				collection: "docs",
				pathname: "/",
			}),
		).toBe(false);
		expect(
			shouldIncludeCfCliDirective({
				collection: "changelog",
				entryId: "workers/2026-01-01-release",
			}),
		).toBe(false);
		expect(
			shouldIncludeCfCliDirective({
				entryId: "workers/get-started/guide",
			}),
		).toBe(false);
	});
});
