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

const NEVER_REUSED =
	/\b(ProductChangelog|ChangelogSection|AvailableChangelogFeeds|ComponentsUsage|ProductReleaseNotes)\b/;

type Entry = {
	collection: string;
	id: string;
	data: unknown;
	body?: string;
};

type Page = {
	body?: string;
	data: { styleGuide?: unknown };
};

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

export const isReusable = (page: Page) =>
	!page.data.styleGuide && !NEVER_REUSED.test(page.body ?? "");

export function docsCacheKey(
	cacheKey: string | number | undefined,
	page: Page | undefined,
	parts: string[],
) {
	if (cacheKey === undefined || !page || !isReusable(page)) return undefined;
	return [cacheKey, ...parts].join(":");
}
