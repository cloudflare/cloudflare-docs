import { createHash } from "node:crypto";
import { getCollection, type CollectionKey } from "astro:content";

// Auxiliary YAML/JSON/data collections read by docs layouts and components
// (sidebar, glossary, notifications, warp-releases, compatibility-flags, etc.).
export const DOCS_AUXILIARY_DATA_COLLECTIONS = [
	"directory",
	"product-availability",
	"learning-paths",
	"glossary",
	"release-notes",
	"notifications",
	"pages-build-environment",
	"pages-framework-presets",
	"granular-control-applications",
	"mcp-servers",
	"skills-manifest",
	"warp-releases",
	"compatibility-flags",
	"fields",
	"stream",
	"workers-ai-models",
	"catalog-models",
	"catalog-providers",
] as const satisfies readonly CollectionKey[];

/**
 * Compute a deterministic short digest over the given content collections'
 * entry ids and digests, for Astro's incremental-build `cacheKey`.
 */
export async function hashCollections(
	names: readonly CollectionKey[],
): Promise<string> {
	const lists = await Promise.all(names.map((name) => getCollection(name)));
	const hash = createHash("sha256");
	for (let i = 0; i < names.length; i++) {
		hash.update(names[i]);
		hash.update("\0");
		const entries = lists[i].map((e) => `${e.id}:${e.digest ?? ""}`).sort();
		for (const item of entries) {
			hash.update(item);
			hash.update("\n");
		}
	}
	return hash.digest("hex").slice(0, 16);
}
