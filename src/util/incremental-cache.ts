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

export interface ChangelogHashLookup {
	all: string;
	forBody: (body: string) => string;
}

function digestStrings(items: readonly string[]): string {
	const hash = createHash("sha256");
	for (const item of items) {
		hash.update(item);
		hash.update("\n");
	}
	return hash.digest("hex").slice(0, 16);
}

/**
 * Build per-product and per-area changelog digests so editing a single
 * product's changelog only invalidates `<ProductChangelog>` docs pages for
 * that product or area instead of all ~39 `<ProductChangelog>` docs pages.
 */
export async function buildChangelogHashLookup(): Promise<ChangelogHashLookup> {
	const [changelogs, directory] = await Promise.all([
		getCollection("changelog"),
		getCollection("directory"),
	]);

	const allItems: string[] = [];
	const byProduct = new Map<string, string[]>();

	for (const entry of changelogs) {
		const token = `${entry.id}:${entry.digest ?? ""}`;
		allItems.push(token);
		const products = new Set<string>();
		const folder = entry.id.split("/")[0];
		if (folder) products.add(folder);
		for (const ref of entry.data.products ?? []) {
			if (ref?.id) products.add(ref.id);
		}
		for (const product of products) {
			const list = byProduct.get(product);
			if (list) list.push(token);
			else byProduct.set(product, [token]);
		}
	}
	allItems.sort();
	const all = digestStrings(allItems);

	const productDigests = new Map<string, string>();
	for (const [product, items] of byProduct) {
		items.sort();
		productDigests.set(product, digestStrings(items));
	}

	const areaProducts = new Map<string, string[]>();
	for (const entry of directory) {
		const group = entry.data.entry?.group;
		if (!group) continue;
		const list = areaProducts.get(group);
		if (list) list.push(entry.id);
		else areaProducts.set(group, [entry.id]);
	}
	const areaDigests = new Map<string, string>();
	for (const [area, products] of areaProducts) {
		const items = new Set<string>();
		for (const product of products) {
			for (const token of byProduct.get(product) ?? []) {
				items.add(token);
			}
		}
		areaDigests.set(area, digestStrings([...items].sort()));
	}

	return {
		all,
		forBody(body: string): string {
			const tags = [...body.matchAll(/<ProductChangelog\b([^>]*?)(?:\/>|>)/g)];
			if (tags.length === 0) return all;
			const parts: string[] = [];
			for (const match of tags) {
				const attrs = match[1] ?? "";
				const productMatch = /\bproduct\s*=\s*["']([^"']+)["']/.exec(attrs);
				const areaMatch = /\barea\s*=\s*["']([^"']+)["']/.exec(attrs);
				if (productMatch) {
					parts.push(
						`p:${productMatch[1]}=${productDigests.get(productMatch[1]) ?? "0"}`,
					);
				} else if (areaMatch) {
					parts.push(
						`a:${areaMatch[1]}=${areaDigests.get(areaMatch[1]) ?? "0"}`,
					);
				} else {
					return all;
				}
			}
			return digestStrings(parts);
		},
	};
}
