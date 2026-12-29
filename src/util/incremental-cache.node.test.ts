import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import {
	digestAllComponentUsages,
	digestComponentUsage,
	digestData,
	digestFrontmatter,
	docsCacheKey,
	linkedReleaseNotesDocs,
	unwrapPrunedContentError,
	usesSpecialKeyedComponent,
	type DocsCacheExtras,
} from "./incremental-cache";

const page = (
	body = "Text",
	data: { styleGuide?: { component: string } } = {},
) => ({
	body,
	data,
});
const entry = (id: string, data: unknown = {}, body?: string) => ({
	collection: "glossary",
	id,
	data,
	body,
});
const extras = (overrides: Partial<DocsCacheExtras> = {}): DocsCacheExtras => ({
	changelogDigest: "cl-1",
	releaseNotesDocsDigest: "rn-1",
	componentUsages: {
		Tabs: { count: 2, pages: new Set(["a.mdx", "b.mdx"]) },
		Badge: { count: 1, pages: new Set(["a.mdx"]) },
	},
	allComponentUsagesDigest: "all-1",
	...overrides,
});

const sourceFiles = (dir: string): string[] =>
	readdirSync(dir, { recursive: true, encoding: "utf8" }).map(
		(file) => `${dir}/${file}`,
	);

describe("docsCacheKey", () => {
	test("appends every part", () => {
		expect(docsCacheKey("a", page(), ["b", "c"], extras())).toBe("a:b:c");
	});

	test("keeps a path that opted out of reuse opted out", () => {
		expect(docsCacheKey(undefined, page(), ["b"], extras())).toBeUndefined();
	});

	test.each([
		"ProductChangelog",
		"ChangelogSection",
		"AvailableChangelogFeeds",
	])("folds changelog digest into pages that name %s", (name) => {
		const p = page(`<${name} />`);
		expect(
			docsCacheKey("a", p, ["b"], extras({ changelogDigest: "cl-1" })),
		).not.toBe(
			docsCacheKey("a", p, ["b"], extras({ changelogDigest: "cl-2" })),
		);
		expect(
			docsCacheKey("a", page(), ["b"], extras({ changelogDigest: "cl-1" })),
		).toBe(
			docsCacheKey("a", page(), ["b"], extras({ changelogDigest: "cl-2" })),
		);
	});

	test("folds release-notes linked docs digest into ProductReleaseNotes pages", () => {
		const p = page("<ProductReleaseNotes />");
		expect(
			docsCacheKey("a", p, ["b"], extras({ releaseNotesDocsDigest: "rn-1" })),
		).not.toBe(
			docsCacheKey("a", p, ["b"], extras({ releaseNotesDocsDigest: "rn-2" })),
		);
		expect(
			docsCacheKey(
				"a",
				page(),
				["b"],
				extras({ releaseNotesDocsDigest: "rn-1" }),
			),
		).toBe(
			docsCacheKey(
				"a",
				page(),
				["b"],
				extras({ releaseNotesDocsDigest: "rn-2" }),
			),
		);
	});

	test("folds all-components usage digest into ComponentsUsage pages", () => {
		const p = page("<ComponentsUsage />");
		expect(
			docsCacheKey(
				"a",
				p,
				["b"],
				extras({ allComponentUsagesDigest: "all-1" }),
			),
		).not.toBe(
			docsCacheKey(
				"a",
				p,
				["b"],
				extras({ allComponentUsagesDigest: "all-2" }),
			),
		);
	});

	test("folds only its own component usage digest into a style guide page", () => {
		const p = page("Text", { styleGuide: { component: "Tabs" } });
		const base = docsCacheKey("a", p, ["b"], extras());
		const otherChanged = docsCacheKey(
			"a",
			p,
			["b"],
			extras({
				componentUsages: {
					Tabs: { count: 2, pages: new Set(["b.mdx", "a.mdx"]) },
					Badge: { count: 99, pages: new Set(["a.mdx", "c.mdx"]) },
				},
			}),
		);
		const ownChanged = docsCacheKey(
			"a",
			p,
			["b"],
			extras({
				componentUsages: {
					Tabs: { count: 3, pages: new Set(["a.mdx", "b.mdx", "c.mdx"]) },
					Badge: { count: 1, pages: new Set(["a.mdx"]) },
				},
			}),
		);
		expect(otherChanged).toBe(base);
		expect(ownChanged).not.toBe(base);
	});

	test("ignores similar component names", () => {
		expect(usesSpecialKeyedComponent("<ProductChangelogLink />")).toBe(false);
		expect(
			docsCacheKey("a", page("<ProductChangelogLink />"), ["b"], extras()),
		).toBe("a:b");
	});
});

describe("component usage digests", () => {
	test("ignore page insertion order and key order", () => {
		expect(
			digestComponentUsage({ count: 2, pages: new Set(["b.mdx", "a.mdx"]) }),
		).toBe(
			digestComponentUsage({ count: 2, pages: new Set(["a.mdx", "b.mdx"]) }),
		);
		expect(
			digestAllComponentUsages({
				B: { count: 1, pages: new Set(["b.mdx"]) },
				A: { count: 2, pages: new Set(["a.mdx"]) },
			}),
		).toBe(
			digestAllComponentUsages({
				A: { count: 2, pages: new Set(["a.mdx"]) },
				B: { count: 1, pages: new Set(["b.mdx"]) },
			}),
		);
	});
});

describe("linkedReleaseNotesDocs", () => {
	test("collects docs entries referenced by individual_page items", () => {
		const docA = entry("ddos/a", { title: "A" }, "body A");
		const docB = entry("ddos/b", { title: "B" }, "body B");
		const docsById = new Map([
			[docA.id, docA],
			[docB.id, docB],
		]);
		const linked = linkedReleaseNotesDocs(
			[
				{
					data: {
						entries: [
							{ individual_page: true, link: "/ddos/a/" },
							{ individual_page: false, link: "/ddos/b/" },
						],
					},
				},
			],
			docsById,
		);
		expect(linked).toEqual([docA]);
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

describe("special-keyed components", () => {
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

	test("no partial or other component wraps them", () => {
		const offenders = [
			...partials.filter((file) => file.endsWith(".mdx")),
			...wrappers,
		].filter((file) => usesSpecialKeyedComponent(readFileSync(file, "utf8")));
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

describe("unwrapPrunedContentError", () => {
	const wrap = (cause: unknown) => new Error("failed to render", { cause });

	test("returns the pruned-entry error Astro recovers from", () => {
		const pruned = Object.assign(new Error("Pruned content entry: a.mdx"), {
			code: "ASTRO_PRUNED_CONTENT_ENTRY",
			entryPath: "a.mdx",
		});
		expect(unwrapPrunedContentError(wrap(pruned))).toBe(pruned);
	});

	test("keeps the wrapper on any other error", () => {
		const other = wrap(new Error("bad"));
		expect(unwrapPrunedContentError(other)).toBe(other);
	});
});
