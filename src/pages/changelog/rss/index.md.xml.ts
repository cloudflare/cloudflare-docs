import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { config } from "virtual:nimbus/config";
import { getChangelogs, getRSSItems } from "~/util/changelog";
import { atomSelfLink } from "~/util/rss";

export const prerender = true;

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
