import rss from "@astrojs/rss";
import type { APIRoute, GetCacheKey } from "astro";
import { getCollection } from "astro:content";
import { config } from "virtual:nimbus/config";
import { getChangelogs, getRSSItems } from "~/util/changelog";
import { digestData } from "~/util/incremental-cache";
import { atomSelfLink } from "~/util/rss";

export const prerender = true;

export const getCacheKey: GetCacheKey = async () => {
	const [notes, directory] = await Promise.all([
		getChangelogs({
			filter: (entry) => !entry.data.hidden,
		}),
		getCollection("directory"),
	]);
	return digestData([...notes, ...directory]);
};

export const GET: APIRoute = async ({ locals }) => {
	const notes = await getChangelogs({
		filter: (entry) => !entry.data.hidden,
	});

	const items = await getRSSItems({
		notes,
		locals,
	});

	return rss({
		title: "Cloudflare changelogs",
		description: `Variant of the Cloudflare changelog with Markdown content rather than HTML`,
		site: new URL("/changelog/", config.site).href,
		...atomSelfLink("/changelog/rss/index.md.xml"),
		items,
	});
};
