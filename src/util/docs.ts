import { getCollection, type CollectionEntry } from "astro:content";

let docs: Promise<Array<CollectionEntry<"docs">>> | undefined;

/**
 * Every docs entry, loaded once per build.
 *
 * `getCollection("docs")` deep-copies the frontmatter of every page on each
 * call, before applying its filter. The entries returned here are shared, so
 * callers must not modify them.
 */
export function getDocs(): Promise<ReadonlyArray<CollectionEntry<"docs">>> {
	return (docs ??= getCollection("docs"));
}
