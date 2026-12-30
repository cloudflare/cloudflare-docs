import { createHash } from "node:crypto";

export const DATA_COLLECTIONS = [
	"glossary",
	"release-notes",
	"directory",
	"learning-paths",
	"pages-framework-presets",
	"product-availability",
	"granular-control-applications",
	"mcp-servers",
	"skills-manifest",
	"notifications",
	"pages-build-environment",
	"stream",
	"warp-releases",
	"compatibility-flags",
	"fields",
	"workers-ai-models",
	"catalog-models",
	"catalog-providers",
] as const;

type Source =
	| (typeof DATA_COLLECTIONS)[number]
	| "docs"
	| "changelog"
	| "openapi"
	| "today";

/**
 * What a component shows that is not in the MDX using it. A page is rebuilt
 * when any of it changes, so a component missing here leaves pages stale:
 * `incremental-cache.node.test.ts` compares this with the components' code.
 */
export const COMPONENT_SOURCES: Record<string, readonly Source[]> = {
	AIModelCatalog: [
		"catalog-models",
		"workers-ai-models",
		"catalog-providers",
		"today",
	],
	APIRequest: ["openapi"],
	AvailableChangelogFeeds: ["changelog", "directory"],
	AvailableNotifications: ["notifications"],
	ChangelogSection: ["changelog", "directory"],
	CompatibilityFlags: ["compatibility-flags"],
	DirectoryListing: ["docs"],
	FieldCatalogPage: ["fields"],
	Glossary: ["glossary"],
	GlossaryDefinition: ["glossary"],
	GlossaryTooltip: ["glossary"],
	GranularControlApplicationsList: ["granular-control-applications"],
	ListTutorials: ["docs", "directory", "today"],
	PagesBuildEnvironment: ["pages-build-environment"],
	PagesBuildEnvironmentLanguages: ["pages-build-environment"],
	PagesBuildEnvironmentTools: ["pages-build-environment"],
	PagesBuildPreset: ["pages-framework-presets"],
	PagesBuildPresetsTable: ["pages-framework-presets"],
	PlatformAccessSection: ["mcp-servers", "skills-manifest"],
	ProductAvailabilityText: ["directory", "product-availability"],
	ProductChangelog: ["changelog", "directory"],
	ProductReleaseNotes: ["docs", "release-notes"],
	ResourcesBySelector: ["docs", "stream", "learning-paths", "directory"],
	Stream: ["stream"],
	WARPReleases: ["warp-releases", "today"],
	WorkersAIModelCatalog: [
		"catalog-models",
		"workers-ai-models",
		"catalog-providers",
		"today",
	],
};

type Entry = {
	collection: string;
	id: string;
	data: unknown;
	body?: string;
};

type ReleaseNotesEntry = {
	data: {
		entries: Array<{
			individual_page?: boolean;
			link?: string;
		}>;
	};
};

type DocsEntry = Entry & {
	data: {
		title?: string;
		description?: string;
		external_link?: string;
		pcx_content_type?: string;
		products?: Array<string | { id: string }>;
		release_notes_file_name?: string[] | null;
		reviewed?: string | Date;
		difficulty?: string;
		sidebar?: unknown;
		styleGuide?: { component: string };
		tags?: string[] | null;
	};
};

export type ComponentUsage = {
	count: number;
	pages: Set<string>;
};

const order = (a: Entry, b: Entry) =>
	a.collection.localeCompare(b.collection) || a.id.localeCompare(b.id);

function digest<T extends Entry>(
	entries: T[],
	fields: (entry: T) => unknown[],
) {
	const hash = createHash("sha256");
	for (const entry of [...entries].sort(order)) {
		hash.update(JSON.stringify(fields(entry)));
	}
	return hash.digest("hex").slice(0, 16);
}

export const digestData = (entries: Entry[]) =>
	digest(entries, (e) => [e.collection, e.id, e.data, e.body]);

export const digestFrontmatter = (entries: Entry[]) =>
	digest(entries, (e) => [e.id, e.data]);

export function digestComponentUsage(usage: ComponentUsage | undefined) {
	if (!usage) return "none";
	return createHash("sha256")
		.update(JSON.stringify([usage.count, [...usage.pages].sort()]))
		.digest("hex")
		.slice(0, 16);
}

export function digestAllComponentUsages(
	usages: Record<string, ComponentUsage>,
) {
	const hash = createHash("sha256");
	for (const name of Object.keys(usages).sort()) {
		const usage = usages[name];
		hash.update(JSON.stringify([name, usage.count, [...usage.pages].sort()]));
	}
	return hash.digest("hex").slice(0, 16);
}

export function linkedReleaseNotesDocs<T extends Entry>(
	releaseNotes: readonly ReleaseNotesEntry[],
	docsById: ReadonlyMap<string, T>,
): T[] {
	const linked = new Map<string, T>();
	for (const rn of releaseNotes) {
		for (const item of rn.data.entries) {
			if (!item.individual_page || !item.link) continue;
			const slug = item.link.slice(1, -1);
			const doc = docsById.get(slug);
			if (doc) linked.set(slug, doc);
		}
	}
	return [...linked.values()];
}

/** Whether MDX uses a component, by tag, import path, or renamed import. */
export const usesComponent = (text: string, name: string) =>
	new RegExp(`[</]${name}\\b|\\b${name} as\\b`).test(text);

/** The ids of the partials MDX renders; `undefined` for one that isn't a literal. */
export function renderedPartials(text: string): Array<string | undefined> {
	return [...text.matchAll(/<Render\b/g)].map(({ index }) => {
		let depth = 0;
		let tag = "";
		for (const char of text.slice(index + "<Render".length)) {
			if (char === ">" && depth === 0) break;
			if (char === "{") depth++;
			if (depth === 0) tag += char;
			if (char === "}") depth--;
		}
		const attribute = (name: string) =>
			new RegExp(`\\s${name}=(["'])(.+?)\\1`).exec(tag)?.[2];
		const file = attribute("file");
		const product = attribute("product");
		if (!file || (!product && /\sproduct=/.test(tag))) return undefined;
		return product ? `${product}/${file}` : file;
	});
}

/** Adds the bodies of every partial MDX reaches, directly or through others. */
export function withPartials(
	text: string,
	partials: ReadonlyMap<string, string>,
) {
	const texts = [text];
	const seen = new Set<string>();
	for (const current of texts) {
		for (const id of renderedPartials(current)) {
			const body = id === undefined ? undefined : partials.get(id);
			// Which partial this is can't be known, so it could be any.
			if (id === undefined || body === undefined) {
				return [text, ...partials.values()].join("\n");
			}
			if (seen.has(id)) continue;
			seen.add(id);
			texts.push(body);
		}
	}
	return texts.join("\n");
}

const firstSegment = (path: string) => path.split("/").filter(Boolean)[0];

/** What `DirectoryListing` shows of the sections this MDX can list. */
function listedPages(page: DocsEntry, text: string, docs: DocsEntry[]) {
	const folders = [...text.matchAll(/\bfolder=(?:"([^"]*)"|'([^']*)'|\{)/g)];
	const sections = new Set<string | undefined>([
		firstSegment(page.id),
		...folders.map(([, double, single]) =>
			firstSegment(double ?? single ?? ""),
		),
	]);
	const anywhere = sections.has(undefined);
	const descriptions = /\bdescriptions\b/.test(text);
	return digest(
		docs.filter(({ id }) => anywhere || sections.has(firstSegment(id))),
		({ id, data }) => [
			id,
			data.title,
			data.external_link,
			data.sidebar,
			data.tags,
			descriptions && data.description,
		],
	);
}

const tutorials = (docs: DocsEntry[]) =>
	digest(
		docs.filter(({ data }) => data.pcx_content_type === "tutorial"),
		({ id, data }) => [
			id,
			data.title,
			data.reviewed,
			data.difficulty,
			data.products?.map((product) =>
				typeof product === "string" ? product : product.id,
			),
		],
	);

/** The docs `ResourcesBySelector` can show: those of the types this MDX names. */
function selectedResources(text: string, docs: DocsEntry[]) {
	const lists = [...text.matchAll(/\btypes=\{\s*(\[[^\]]*\])?/g)];
	const literal = lists.length > 0 && lists.every(([, list]) => list);
	const types = new Set(
		lists.flatMap(([, list]) =>
			[...(list ?? "").matchAll(/["']([^"']+)["']/g)].map(([, type]) => type),
		),
	);
	return digestFrontmatter(
		literal
			? docs.filter(({ data }) => types.has(data.pcx_content_type ?? ""))
			: docs,
	);
}

export interface DocsCacheInput {
	/** Every entry of each of `DATA_COLLECTIONS`. */
	data: Record<(typeof DATA_COLLECTIONS)[number], Entry[]>;
	docs: DocsEntry[];
	partials: Entry[];
	/** The changelog entries published as of this build. */
	changelog: Entry[];
	componentUsages: Record<string, ComponentUsage>;
	schemaId: string;
	/** `YYYY-MM-DD` */
	today: string;
	/** Shown around every page, such as the sidebar's Beta badges. */
	everyPage: unknown;
	/** The `directory` entries a page's title, sidebar and metadata name. */
	productsOf: (page: DocsEntry) => unknown;
}

/**
 * The `cacheKey` of each docs page: Nimbus's own, which covers its MDX and the
 * navigation, plus a digest of everything else the page shows.
 */
export function createDocsCacheKey(input: DocsCacheInput) {
	const { data, docs, changelog, today } = input;
	const partials = new Map(
		input.partials.map(({ id, body }) => [id, body ?? ""]),
	);
	const docsById = new Map(docs.map((entry) => [entry.id, entry]));
	const releaseNotes = data["release-notes"] as Array<
		Entry & ReleaseNotesEntry
	>;

	const memo = new Map<string, string>();
	const once = (name: string, compute: () => string) => {
		const value = memo.get(name) ?? compute();
		memo.set(name, value);
		return value;
	};
	const everyPage = createHash("sha256")
		.update(JSON.stringify([today.slice(0, 4), input.everyPage]))
		.digest("hex")
		.slice(0, 16);
	// Changelog entries are rendered inside the page, components included.
	const changelogText = () =>
		once("changelog-text", () =>
			withPartials(
				changelog.map(({ body }) => body ?? "").join("\n"),
				partials,
			),
		);

	return (
		cacheKey: string | number | undefined,
		page: DocsEntry | undefined,
	) => {
		if (cacheKey === undefined || !page) return undefined;

		let text = withPartials(page.body ?? "", partials);
		const uses = (name: string) => usesComponent(text, name);

		const releaseNotesFile = page.data.release_notes_file_name?.[0];
		const shownReleaseNotes = uses("ProductReleaseNotes")
			? releaseNotes.filter(
					({ id }) =>
						releaseNotesFile === "api-deprecations" || id === releaseNotesFile,
				)
			: [];
		const linkedDocs = linkedReleaseNotesDocs(shownReleaseNotes, docsById);
		if (linkedDocs.length > 0) {
			text += withPartials(
				linkedDocs.map(({ body }) => body ?? "").join("\n"),
				partials,
			);
		}
		if (
			Object.entries(COMPONENT_SOURCES).some(
				([name, sources]) => sources.includes("changelog") && uses(name),
			)
		) {
			text += changelogText();
		}

		const used = Object.keys(COMPONENT_SOURCES).filter(uses);
		const sources = new Set(used.flatMap((name) => COMPONENT_SOURCES[name]));
		if (/\$today/i.test(text)) sources.add("today");

		const parts = [
			cacheKey,
			everyPage,
			createHash("sha256")
				.update(JSON.stringify(input.productsOf(page)))
				.digest("hex")
				.slice(0, 16),
		];
		const learningPath = /^learning-paths\/([^/]+)/.exec(page.id)?.[1];
		if (learningPath) {
			parts.push(
				digestData(
					data["learning-paths"].filter(({ id }) => id === learningPath),
				),
			);
		}
		for (const source of [...sources].sort()) {
			if (source === "today") parts.push(today);
			else if (source === "openapi") parts.push(`openapi-${input.schemaId}`);
			else if (source === "changelog") {
				parts.push(`changelog-${once(source, () => digestData(changelog))}`);
			} else if (source === "release-notes") {
				parts.push(
					`rn-${digestData(shownReleaseNotes)}-${digestData(linkedDocs)}`,
				);
			} else if (source === "docs") {
				if (uses("DirectoryListing")) {
					parts.push(`listing-${listedPages(page, text, docs)}`);
				}
				if (uses("ListTutorials")) {
					parts.push(`tutorials-${once("tutorials", () => tutorials(docs))}`);
				}
				if (uses("ResourcesBySelector")) {
					parts.push(`resources-${selectedResources(text, docs)}`);
				}
			} else {
				parts.push(`${source}-${once(source, () => digestData(data[source]))}`);
			}
		}
		if (uses("ComponentsUsage")) {
			parts.push(
				`usages-${once("usages", () => digestAllComponentUsages(input.componentUsages))}`,
			);
		}
		if (page.data.styleGuide?.component) {
			parts.push(
				`usage-${digestComponentUsage(input.componentUsages[page.data.styleGuide.component])}`,
			);
		}
		return parts.join(":");
	};
}
