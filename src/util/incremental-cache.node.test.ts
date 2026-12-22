import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import {
	digestData,
	digestFrontmatter,
	docsCacheKey,
	isReusable,
} from "./incremental-cache";

const page = (body = "Text", data = {}) => ({ body, data });
const entry = (id: string, data: unknown = {}, body?: string) => ({
	collection: "glossary",
	id,
	data,
	body,
});

const sourceFiles = (dir: string): string[] =>
	readdirSync(dir, { recursive: true, encoding: "utf8" }).map(
		(file) => `${dir}/${file}`,
	);

describe("docsCacheKey", () => {
	test("appends every part", () => {
		expect(docsCacheKey("a", page(), ["b", "c"])).toBe("a:b:c");
	});

	test("keeps a path that opted out of reuse opted out", () => {
		expect(docsCacheKey(undefined, page(), ["b"])).toBeUndefined();
	});

	test.each([
		"ProductChangelog",
		"ChangelogSection",
		"AvailableChangelogFeeds",
		"ComponentsUsage",
		"ProductReleaseNotes",
	])("never reuses a page that names %s", (name) => {
		expect(docsCacheKey("a", page(`<${name} />`), ["b"])).toBeUndefined();
	});

	test("never reuses a style guide component page", () => {
		const data = { styleGuide: { component: "Tabs" } };
		expect(isReusable(page("Text", data))).toBe(false);
	});

	test("reuses a page that names a similar component", () => {
		expect(isReusable(page("<ProductChangelogLink />"))).toBe(true);
	});
});

describe("digestData", () => {
	test("ignores entry order", () => {
		expect(digestData([entry("a"), entry("b")])).toBe(
			digestData([entry("b"), entry("a")]),
		);
	});

	test.each([
		["an id", entry("b")],
		["data", entry("a", { title: "B" })],
		["a body", entry("a", {}, "Body")],
		["a collection", { ...entry("a"), collection: "fields" }],
	])("changes with %s", (_, changed) => {
		expect(digestData([changed])).not.toBe(digestData([entry("a")]));
	});
});

describe("digestFrontmatter", () => {
	test("changes with a rename and with a title", () => {
		const before = digestFrontmatter([entry("a", { title: "A" })]);
		expect(digestFrontmatter([entry("b", { title: "A" })])).not.toBe(before);
		expect(digestFrontmatter([entry("a", { title: "B" })])).not.toBe(before);
	});

	test("ignores the body", () => {
		expect(digestFrontmatter([entry("a", {}, "One")])).toBe(
			digestFrontmatter([entry("a", {}, "Two")]),
		);
	});
});

describe("pages that are never reused", () => {
	const partials = sourceFiles("src/content/partials");
	const wrappers = [
		...sourceFiles("src/components"),
		...sourceFiles("src/layouts"),
	].filter(
		(file) =>
			/\.(astro|tsx)$/.test(file) &&
			!/\/(ProductChangelog|ChangelogSection|AvailableChangelogFeeds|ComponentsUsage|ProductReleaseNotes)\.astro$/.test(
				file,
			),
	);

	test("no partial or other component wraps their components", () => {
		const offenders = [
			...partials.filter((file) => file.endsWith(".mdx")),
			...wrappers,
		].filter((file) => !isReusable(page(readFileSync(file, "utf8"))));
		expect(offenders).toEqual([]);
	});
});

describe("assets", () => {
	test("no two SVGs are identical", () => {
		const seen = new Map<string, string>();
		const duplicates: string[][] = [];
		for (const file of sourceFiles("src/assets")) {
			if (!file.endsWith(".svg")) continue;
			const hash = createHash("sha256")
				.update(readFileSync(file))
				.digest("hex");
			const first = seen.get(hash);
			if (first) duplicates.push([first, file]);
			else seen.set(hash, file);
		}
		expect(duplicates).toEqual([]);
	});
});
