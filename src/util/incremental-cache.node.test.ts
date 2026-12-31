import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import {
	COMPONENT_SOURCES,
	createDocsCacheKey,
	DATA_COLLECTIONS,
	digestAllComponentUsages,
	digestComponentUsage,
	digestData,
	digestFrontmatter,
	linkedReleaseNotesDocs,
	renderedPartials,
	usesComponent,
	withPartials,
	type DocsCacheInput,
} from "./incremental-cache";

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

type Docs = DocsCacheInput["docs"][number];
const doc = (id: string, body = "Text", data: Docs["data"] = {}): Docs => ({
	collection: "docs",
	id,
	body,
	data,
});

const site = (overrides: Partial<DocsCacheInput> = {}): DocsCacheInput => ({
	data: Object.fromEntries(
		DATA_COLLECTIONS.map((name) => [
			name,
			[{ ...entry("a"), collection: name }],
		]),
	) as unknown as DocsCacheInput["data"],
	docs: [],
	partials: [],
	changelog: [],
	componentUsages: {},
	schemaId: "schema-1",
	today: "2026-12-30",
	everyPage: [],
	productsOf: () => [],
	...overrides,
});

/** Whether a page is rebuilt when the site goes from one state to another. */
const rebuilds = (
	page: Docs,
	before: Partial<DocsCacheInput>,
	after: Partial<DocsCacheInput>,
) =>
	createDocsCacheKey(site(before))("a", page) !==
	createDocsCacheKey(site(after))("a", page);

const partial = (id: string, body: string) => ({
	collection: "partials",
	id,
	body,
	data: {},
});

const changed = (name: (typeof DATA_COLLECTIONS)[number]) => ({
	data: { ...site().data, [name]: [entry("a", { changed: true })] },
});

describe("createDocsCacheKey", () => {
	test("keeps a path that opted out of reuse opted out", () => {
		expect(createDocsCacheKey(site())(undefined, doc("a"))).toBeUndefined();
	});

	test("changes with the page's own key", () => {
		const key = createDocsCacheKey(site());
		expect(key("a", doc("a"))).not.toBe(key("b", doc("a")));
	});

	test.each(DATA_COLLECTIONS)("a plain page ignores %s", (name) => {
		expect(rebuilds(doc("workers/a"), {}, changed(name))).toBe(false);
	});

	test("a plain page ignores the date, the API schema, and other pages", () => {
		const page = doc("workers/a");
		expect(rebuilds(page, {}, { today: "2026-12-31" })).toBe(false);
		expect(rebuilds(page, {}, { schemaId: "schema-2" })).toBe(false);
		expect(rebuilds(page, {}, { docs: [doc("workers/b")] })).toBe(false);
		expect(rebuilds(page, {}, { changelog: [entry("post")] })).toBe(false);
	});

	test("every page follows the year, its products, and what surrounds it", () => {
		const page = doc("workers/a");
		expect(rebuilds(page, {}, { today: "2027-01-01" })).toBe(true);
		expect(rebuilds(page, {}, { everyPage: ["/r2/"] })).toBe(true);
		expect(rebuilds(page, {}, { productsOf: () => ["Workers"] })).toBe(true);
	});

	const collectionReaders = Object.entries(COMPONENT_SOURCES).flatMap(
		([component, sources]) =>
			sources.flatMap((source) =>
				DATA_COLLECTIONS.filter(
					(name) => name === source && name !== "release-notes",
				).map((name) => [component, name] as const),
			),
	);
	test.each(collectionReaders)("%s follows %s", (component, name) => {
		const direct = doc("workers/a", `<${component} />`);
		expect(rebuilds(direct, {}, changed(name))).toBe(true);

		const partials = [
			partial("x/outer", '<Render file="inner" product="x" />'),
			partial("x/inner", `<${component} />`),
		];
		const nested = doc("workers/a", '<Render file="x/outer" />');
		expect(rebuilds(nested, { partials }, { partials, ...changed(name) })).toBe(
			true,
		);
	});

	test("API and date readers follow them, through partials too", () => {
		const partials = [partial("x/config", 'date = "$today"')];
		expect(
			rebuilds(doc("a", "<APIRequest />"), {}, { schemaId: "schema-2" }),
		).toBe(true);
		expect(
			rebuilds(doc("a", "<WARPReleases />"), {}, { today: "2026-12-31" }),
		).toBe(true);
		expect(
			rebuilds(
				doc("a", '<Render file="x/config" />'),
				{ partials },
				{ partials, today: "2026-12-31" },
			),
		).toBe(true);
	});

	test("a learning path follows only its own entry", () => {
		const page = doc("learning-paths/one/start");
		const paths = (one: string, two: string) => ({
			data: {
				...site().data,
				"learning-paths": [entry("one", { one }), entry("two", { two })],
			},
		});
		expect(rebuilds(page, paths("a", "a"), paths("b", "a"))).toBe(true);
		expect(rebuilds(page, paths("a", "a"), paths("a", "b"))).toBe(false);
	});

	describe("DirectoryListing", () => {
		const listing = doc("workers", "<DirectoryListing />");
		const at = (id: string, data: Docs["data"]) => ({
			docs: [doc(id, "Text", data)],
		});

		test("follows titles in its section only", () => {
			const [before, after] = [{ title: "A" }, { title: "B" }];
			expect(
				rebuilds(listing, at("workers/a", before), at("workers/a", after)),
			).toBe(true);
			expect(rebuilds(listing, at("r2/a", before), at("r2/a", after))).toBe(
				false,
			);
		});

		test("follows descriptions only when it shows them", () => {
			const [before, after] = [{ description: "A" }, { description: "B" }];
			const states = [at("workers/a", before), at("workers/a", after)] as const;
			expect(rebuilds(listing, ...states)).toBe(false);
			expect(
				rebuilds(
					doc("workers", "<DirectoryListing descriptions />"),
					...states,
				),
			).toBe(true);
		});

		test.each(['folder="/r2/x/"', "folder='r2/x'", "folder={props.folder}"])(
			"follows another section named by %s",
			(folder) => {
				expect(
					rebuilds(
						doc("workers", `<DirectoryListing ${folder} />`),
						at("r2/a", { title: "A" }),
						at("r2/a", { title: "B" }),
					),
				).toBe(true);
			},
		);
	});

	test("ListTutorials follows tutorials only", () => {
		const page = doc("workers/tutorials", "<ListTutorials />");
		const docs = (type: string, title: string) => ({
			docs: [doc("r2/a", "Text", { pcx_content_type: type, title })],
		});
		expect(rebuilds(page, docs("tutorial", "A"), docs("tutorial", "B"))).toBe(
			true,
		);
		expect(rebuilds(page, docs("how-to", "A"), docs("how-to", "B"))).toBe(
			false,
		);
	});

	test("ResourcesBySelector follows the types it names, or all of them", () => {
		const docs = (type: string, title: string) => ({
			docs: [doc("r2/a", "Text", { pcx_content_type: type, title })],
		});
		const page = doc("a", '<ResourcesBySelector types={["example"]} />');
		expect(rebuilds(page, docs("example", "A"), docs("example", "B"))).toBe(
			true,
		);
		expect(rebuilds(page, docs("how-to", "A"), docs("how-to", "B"))).toBe(
			false,
		);
		expect(
			rebuilds(
				doc("a", "<ResourcesBySelector types={types} />"),
				docs("how-to", "A"),
				docs("how-to", "B"),
			),
		).toBe(true);
	});

	test("ProductReleaseNotes follows its own file and the pages it links", () => {
		const page = doc("ddos/changelog", "<ProductReleaseNotes />", {
			release_notes_file_name: ["ddos"],
		});
		const notes = (id: string, title: string) => ({
			...site().data,
			"release-notes": [
				entry(id, {
					title,
					entries: [{ individual_page: true, link: "/ddos/a/" }],
				}),
			],
		});
		const all = {
			...page,
			data: { release_notes_file_name: ["api-deprecations"] },
		};
		expect(
			rebuilds(
				page,
				{ data: notes("ddos", "A") },
				{ data: notes("ddos", "B") },
			),
		).toBe(true);
		expect(
			rebuilds(page, { data: notes("waf", "A") }, { data: notes("waf", "B") }),
		).toBe(false);
		expect(
			rebuilds(all, { data: notes("waf", "A") }, { data: notes("waf", "B") }),
		).toBe(true);
		const data = notes("ddos", "A");
		expect(
			rebuilds(
				page,
				{ data, docs: [doc("ddos/a", "One")] },
				{ data, docs: [doc("ddos/a", "Two")] },
			),
		).toBe(true);
	});

	test("a changelog follows what its entries show", () => {
		const page = doc("a", "<ProductChangelog />");
		const changelog = [entry("post", {}, "<GlossaryTooltip />")];
		expect(rebuilds(page, {}, { changelog })).toBe(true);
		expect(
			rebuilds(page, { changelog }, { changelog, ...changed("glossary") }),
		).toBe(true);
	});

	test("a style guide page follows its own component's usage", () => {
		const page = doc("a", "Text", { styleGuide: { component: "Tabs" } });
		const usages = (tabs: number, badge: number) => ({
			componentUsages: {
				Tabs: { count: tabs, pages: new Set(["a.mdx"]) },
				Badge: { count: badge, pages: new Set(["a.mdx"]) },
			},
		});
		expect(rebuilds(page, usages(1, 1), usages(2, 1))).toBe(true);
		expect(rebuilds(page, usages(1, 1), usages(1, 2))).toBe(false);
		expect(
			rebuilds(doc("a", "<ComponentsUsage />"), usages(1, 1), usages(1, 2)),
		).toBe(true);
	});
});

describe("reading MDX", () => {
	test("finds a component by tag, import path, and renamed import", () => {
		expect(usesComponent("<Glossary />", "Glossary")).toBe(true);
		expect(
			usesComponent(
				'import G from "~/components/cf/Glossary.astro"',
				"Glossary",
			),
		).toBe(true);
		expect(usesComponent("import { Glossary as G }", "Glossary")).toBe(true);
		expect(usesComponent("<GlossaryTooltip /> Glossary", "Glossary")).toBe(
			false,
		);
	});

	test("reads the partial a tag names, wherever the attribute is", () => {
		expect(
			renderedPartials(
				`<Render file="a" /> <Render product='b' file='c' />
				<Render params={{ x: 'file="no" >' }} file="d" /> <Render file={e} />
				<Render file="f" product={g} />`,
			),
		).toEqual(["a", "b/c", "d", undefined, undefined]);
	});

	test("counts every partial when one can't be known", () => {
		const partials = new Map([
			["a", "A"],
			["b", '<Render file="b" /> B'],
		]);
		expect(withPartials('<Render file="b" />', partials)).not.toContain("A");
		expect(withPartials("<Render file={x} />", partials)).toContain("A");
		expect(withPartials('<Render file="gone" />', partials)).toContain("A");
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

describe("COMPONENT_SOURCES", () => {
	const src = path.resolve("src");
	// Imported by name, so what else they export says nothing about a component.
	const barrels = ["components.ts", "mdx-components.ts", "components/index.ts"];

	function resolveImport(from: string, specifier: string) {
		const base = /^[~@]\//.test(specifier)
			? path.join(src, specifier.slice(2))
			: specifier.startsWith(".")
				? path.resolve(path.dirname(from), specifier)
				: undefined;
		if (!base) return undefined;
		return ["", ".ts", ".tsx", ".astro", "/index.ts", "/index.tsx"]
			.map((extension) => base + extension)
			.find((file) => existsSync(file) && statSync(file).isFile());
	}

	const files = new Map<string, { reads: string[]; imports: string[] }>();
	function readSource(file: string) {
		const known = files.get(file);
		if (known) return known;
		const code = readFileSync(file, "utf8")
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/^\s*\/\/.*$/gm, "");
		const reads = [
			...code.matchAll(/\bget(?:Collection|Entry)\(\s*["']([\w-]+)["']/g),
		].map(([, name]) => name);
		if (/\bgetSchema\(/.test(code)) reads.push("openapi");
		if (/new Date\(\)|Date\.now\(\)/.test(code)) reads.push("today");
		if (/reference\("stream"\)/.test(code)) reads.push("stream");
		const imports = [
			...code.matchAll(
				/\b(?:import|export)\s+(?!type\b)[^"';]*?from\s*["']([^"']+)["']/g,
			),
		].flatMap(([, specifier]) => resolveImport(file, specifier) ?? []);
		const source = { reads, imports };
		files.set(file, source);
		return source;
	}

	/** What a file and everything it imports read from outside the page's MDX. */
	function sourcesOf(entry: string, ignored: string[] = []) {
		const seen = new Set([entry]);
		const reads = new Set<string>();
		for (const file of seen) {
			const name = path.relative(src, file).replaceAll("\\", "/");
			if (barrels.includes(name) || ignored.includes(name)) continue;
			if (!/\.(astro|tsx?)$/.test(file)) continue;
			const source = readSource(file);
			for (const read of source.reads) reads.add(read);
			for (const imported of source.imports) seen.add(imported);
		}
		return [...reads].sort();
	}

	const content = ["docs", "partials", "changelog"]
		.flatMap((name) => sourceFiles(`src/content/${name}`))
		.filter((file) => file.endsWith(".mdx"))
		.map((file) => readFileSync(file, "utf8"))
		.join("\n");
	const exported = ["components.ts", "mdx-components.ts"]
		.map((file) => readFileSync(path.join(src, file), "utf8"))
		.join("\n");
	// Other names in content are code samples, such as a reader's own `<Header>`.
	const components = sourceFiles("src/components").filter((file) => {
		if (!/\.(astro|tsx)$/.test(file) || file.includes(".test.")) return false;
		const name = path.basename(file).split(".")[0];
		const specifier = file.replace("src/", "/").replace(/\.\w+$/, "");
		return (
			usesComponent(content, name) &&
			(usesComponent(exported, name) || content.includes(`~${specifier}`))
		);
	});

	/** Read in ways that don't make a page stale, or covered elsewhere. */
	const EXPECTED: Record<string, string[]> = {
		// Runs in the browser.
		Banner: ["today"],
		// `getChangelogs` applies the date before its entries are digested, and
		// `warp-releases` reach the page only as changelog entries.
		AvailableChangelogFeeds: ["today", "warp-releases"],
		ChangelogSection: ["today", "warp-releases"],
		ProductChangelog: ["today", "warp-releases"],
		// Its partial is followed by `withPartials`.
		Render: ["partials"],
		// `$today` in the MDX is what brings the date in.
		TypeScriptExample: ["today"],
		WranglerConfig: ["today"],
		// Shows the schema it is given; the models module it imports has more.
		SchemaDisplay: [
			"catalog-models",
			"catalog-providers",
			"today",
			"workers-ai-models",
		],
		// Keyed on the usage counts themselves.
		ComponentsUsage: ["today"],
	};

	test("finds the components content uses", () => {
		expect(components.length).toBeGreaterThan(50);
	});

	test.each(components)("%s reads only what is listed", (file) => {
		const name = path.basename(file).split(".")[0];
		const listed = [
			...(COMPONENT_SOURCES[name] ?? []),
			...(EXPECTED[name] ?? []),
		];
		expect(
			sourcesOf(path.resolve(file)).filter((read) => !listed.includes(read)),
		).toEqual([]);
	});

	test("the page around the content reads only what every key covers", () => {
		const reads = sourcesOf(path.join(src, "layouts/DocsLayout.astro"));
		// The year, `everyPage`, `productsOf`, and a learning path's own entry.
		expect(reads).toEqual([
			"directory",
			"learning-paths",
			"product-availability",
			"today",
		]);
	});

	test("names components that exist", () => {
		const names = sourceFiles("src/components").map(
			(file) => path.basename(file).split(".")[0],
		);
		for (const name of Object.keys(COMPONENT_SOURCES)) {
			expect(names).toContain(name);
		}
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
