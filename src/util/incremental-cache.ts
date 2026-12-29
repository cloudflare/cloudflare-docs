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

const CHANGELOG_COMPONENTS =
	/\b(ProductChangelog|ChangelogSection|AvailableChangelogFeeds)\b/;
const COMPONENTS_USAGE_COMPONENT = /\bComponentsUsage\b/;
const RELEASE_NOTES_COMPONENT = /\bProductReleaseNotes\b/;
const SPECIAL_KEYED_COMPONENTS =
	/\b(ProductChangelog|ChangelogSection|AvailableChangelogFeeds|ComponentsUsage|ProductReleaseNotes)\b/;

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

export type ComponentUsage = {
	count: number;
	pages: Set<string>;
};

type Page = {
	body?: string;
	data: { styleGuide?: { component: string } };
};

export interface DocsCacheExtras {
	changelogDigest: string;
	releaseNotesDocsDigest: string;
	componentUsages: Record<string, ComponentUsage>;
	allComponentUsagesDigest: string;
}

const order = (a: Entry, b: Entry) =>
	a.collection.localeCompare(b.collection) || a.id.localeCompare(b.id);

function digest(entries: Entry[], fields: (entry: Entry) => unknown[]) {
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

export const usesSpecialKeyedComponent = (body: string) =>
	SPECIAL_KEYED_COMPONENTS.test(body);

export function docsCacheKey(
	cacheKey: string | number | undefined,
	page: Page | undefined,
	parts: string[],
	extras: DocsCacheExtras,
) {
	if (cacheKey === undefined || !page) return undefined;
	const body = page.body ?? "";
	const keyParts = [cacheKey, ...parts];
	if (CHANGELOG_COMPONENTS.test(body)) {
		keyParts.push(`changelog-${extras.changelogDigest}`);
	}
	if (RELEASE_NOTES_COMPONENT.test(body)) {
		keyParts.push(`rn-${extras.releaseNotesDocsDigest}`);
	}
	if (COMPONENTS_USAGE_COMPONENT.test(body)) {
		keyParts.push(`usages-${extras.allComponentUsagesDigest}`);
	}
	if (page.data.styleGuide?.component) {
		keyParts.push(
			`usage-${digestComponentUsage(extras.componentUsages[page.data.styleGuide.component])}`,
		);
	}
	return keyParts.join(":");
}

/**
 * Incremental builds leave unchanged MDX out of the bundle. When a page needs
 * an entry that was left out, Astro throws an error with this code and builds
 * again with every entry. `getDocsPageProps` wraps that error, which hides the
 * code from Astro and fails the build, so throw the original instead.
 */
export function unwrapPrunedContentError(error: unknown): unknown {
	const cause = error instanceof Error ? error.cause : undefined;
	return cause instanceof Error &&
		"code" in cause &&
		cause.code === "ASTRO_PRUNED_CONTENT_ENTRY"
		? cause
		: error;
}
