import type { CollectionEntry } from "astro:content";

type ResourceEntry =
	| CollectionEntry<"docs">
	| CollectionEntry<"stream">
	| CollectionEntry<"learning-paths">;

type DocsData = keyof CollectionEntry<"docs">["data"];
type VideosData = keyof CollectionEntry<"stream">["data"];
type LearningPathsData = keyof CollectionEntry<"learning-paths">["data"];

export type ResourcesData = DocsData | VideosData | LearningPathsData;

interface SharedData {
	title: string;
	description?: string;
	reviewed?: string | Date;
	productTitles?: string[];
}

export type SelectorResource = { id: string } & (
	| {
			collection: "docs";
			data: SharedData & Pick<CollectionEntry<"docs">["data"], "head">;
	  }
	| { collection: "stream"; data: SharedData & { url?: string } }
	| { collection: "learning-paths"; data: SharedData & { path: string } }
);

/**
 * Picks the fields that the `ResourcesBySelector` island reads. Its props are serialized
 * into the page's HTML, so passing whole collection entries would also ship every MDX body.
 */
export function toSelectorResource(
	resource: ResourceEntry,
	productTitles: string[],
	filterables: ResourcesData[] = [],
): SelectorResource {
	const source: Partial<Record<ResourcesData, unknown>> = resource.data;

	const data: SharedData = {
		title: resource.data.title,
		description: resource.data.description,
	};

	// The island checks for the presence of this key, so do not set it to undefined
	if ("reviewed" in resource.data) {
		data.reviewed = resource.data.reviewed as SharedData["reviewed"];
	}

	for (const filter of filterables) {
		if (filter === "products") {
			data.productTitles = productTitles;
		} else if (source[filter]) {
			Object.assign(data, { [filter]: source[filter] });
		}
	}

	const { id } = resource;

	switch (resource.collection) {
		case "docs": {
			const head = resource.data.head?.filter((item) => item.tag === "title");
			return { id, collection: "docs", data: { ...data, head } };
		}
		case "stream":
			return {
				id,
				collection: "stream",
				data: { ...data, url: resource.data.url },
			};
		case "learning-paths":
			return {
				id,
				collection: "learning-paths",
				data: { ...data, path: resource.data.path },
			};
	}
}
