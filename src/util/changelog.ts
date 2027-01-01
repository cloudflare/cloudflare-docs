/**
 * Changelog data layer for the unified `/changelog/*` views and RSS feeds.
 *
 * CF source: cloudflare-docs/src/util/changelog.ts
 *
 * Adaptations for this app:
 *   - getRSSItems renders each entry via `entryToString` and rewrites
 *     root-relative links/images to absolute URLs with a small regex,
 *     instead of upstream's unified/rehype pipeline (which relies on
 *     custom plugins + extra deps not present here). The Markdown-body
 *     RSS variant (`/changelog/rss/index.md.xml`) is not ported.
 */
import type { RSSFeedItem } from "@astrojs/rss";
import { config } from "virtual:nimbus/config";
import {
	getCollection,
	getEntries,
	getEntry,
	type CollectionEntry,
} from "astro:content";
import { sortByPubDateDesc } from "~/util/changelog-updates";
import { entryToString } from "~/util/container";
import { renderMarkdown } from "~/util/markdown";
import {
	absolutizeUrls,
	dropDarkImages,
	dropScripts,
	escapeXml,
} from "~/util/rss";
import { compareWarpVersions } from "~/util/warp-version";
import { sub } from "date-fns";

export const slugifyArea = (value: string) =>
	value.replaceAll(" ", "-").toLowerCase();

// Synthesize changelog entries from the `warp-releases` collection, attributed
// to the `cloudflare-one-client` product. Ported from CF's
// `getWARPReleases()`; logic verbatim (entries carry a precomputed
// `rendered.html`, honoured by `render(entry)` downstream).
async function getWARPReleases(): Promise<Array<CollectionEntry<"changelog">>> {
	const releases = await getCollection("warp-releases", (e) => {
		if (e.id.startsWith("linux/beta/")) {
			return false;
		}

		const oneYearAgo = sub(new Date(), {
			years: 1,
		});

		if (e.data.releaseDate.getTime() < oneYearAgo.getTime()) {
			return false;
		}

		return true;
	});

	// Versions up to and including 2026.3.566.1 render as "WARP client";
	// newer versions render as "Cloudflare One Client".
	const isLegacyVersion = (ver: string): boolean =>
		compareWarpVersions(ver, "2026.3.566.1") <= 0;

	return releases.map((release) => {
		const { platformName, version, releaseNotes, releaseDate } = release.data;

		const clientName = isLegacyVersion(version)
			? "WARP client"
			: "Cloudflare One Client";
		const title = `${clientName} for ${platformName} (version ${version})`;

		const [platform, track] = release.id.split("/");

		const prettyTrack = track === "ga" ? "GA" : "Beta";
		const prettyPlatform =
			platform === "macos"
				? "macOS"
				: platform.charAt(0).toUpperCase() + platform.slice(1);

		const link =
			track === "ga"
				? "[stable releases downloads page](/cloudflare-one/team-and-resources/devices/cloudflare-one-client/download/)"
				: "[beta releases downloads page](/cloudflare-one/team-and-resources/devices/cloudflare-one-client/download/beta-releases/)";

		const prefix = `A new ${prettyTrack} release for the ${prettyPlatform} ${clientName} is now available on the ${link}.`;

		return {
			id: `${releaseDate.toISOString().slice(0, 10)}-warp-${platform}-${track}`,
			collection: "changelog",
			body: releaseNotes,
			data: {
				title,
				description: title,
				hidden: false,
				date: releaseDate,
				products: [{ id: "cloudflare-one-client", collection: "directory" }],
				publish_future_dated_entry: false,
				updates: [],
			},
			rendered: {
				html: renderMarkdown([prefix, releaseNotes].join("\n\n")),
			},
		};
	});
}

export type GetChangelogsOptions = {
	filter?: (entry: CollectionEntry<"changelog">) => boolean;
};

export async function getChangelogs({
	filter,
}: GetChangelogsOptions): Promise<Array<CollectionEntry<"changelog">>> {
	let entries = await getCollection("changelog");

	entries = await Promise.all(
		entries.map(async (e) => {
			const slug = e.id.split("/").slice(1).join("/");
			const folder = e.id.split("/")[0];
			const product = { collection: "directory", id: folder } as const;

			const isValidProduct = await getEntry(product);

			if (!isValidProduct) {
				throw new Error(
					`[getChangelogs] ${e.id} is not located inside a valid product folder (received ${folder})`,
				);
			}

			if (!e.data.products.some((p) => p.id === product.id)) {
				e.data.products.push(product);
			}

			return {
				...e,
				id: slug,
			};
		}),
	);

	entries = entries.concat(await getWARPReleases());

	if (filter) {
		entries = entries.filter((e) => filter(e));
	}

	// Exclude entries with a date in the future so that changelog posts
	// merged ahead of time do not appear until their publish date.
	const now = new Date();
	entries = entries.filter(
		(e) =>
			e.data.publish_future_dated_entry ||
			e.data.date.getTime() <= now.getTime(),
	);

	return entries.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

// Pre-computed set of all product IDs that have at least one visible
// changelog entry. Used by Header to scope the filter dropdown consistently
// across all pages.
export const changelogProductIds: string[] = [
	...new Set(
		(await getChangelogs({ filter: (e) => !e.data.hidden })).flatMap((e) =>
			e.data.products.map((p) => p.id),
		),
	),
];

type GetRSSItemsOptions = {
	notes: Array<CollectionEntry<"changelog">>;
	locals: App.Locals;
};

export async function getRSSItems({
	notes,
	locals,
}: GetRSSItemsOptions): Promise<Array<RSSFeedItem>> {
	const { livePostPubDate, liveUpdates } = await import("~/util/changelog-git");

	const itemsPerNote = await Promise.all(
		notes.map(async (note) => {
			const { title, date, products } = note.data;

			const productEntries = await getEntries(products);
			const productTitles = productEntries.map((p) => p.data.name as string);
			const productLabel = productTitles.join(", ");
			const customData = `<product>${escapeXml(productTitles.at(0) ?? "")}</product>`;
			const postLink = `/changelog/post/${note.id}/`;
			const postUrl = new URL(postLink, config.site).href;

			const html = absolutizeUrls(
				dropScripts(dropDarkImages((await entryToString(note, locals)) ?? "")),
				postUrl,
			);

			const item: RSSFeedItem = {
				title: `${productLabel} - ${title}`,
				description: html,
				pubDate: livePostPubDate(date, note.filePath),
				categories: productTitles,
				link: postLink,
				customData,
			};

			// Each update gets its own item. The fragment in `link` gives it a
			// distinct GUID (`@astrojs/rss` derives the GUID from the link), so
			// feed readers deliver it as new instead of treating the edited post
			// as already seen.
			const updates =
				note.data.updates.length > 0
					? liveUpdates(note.data.updates, note.filePath)
					: [];

			const updateItems = updates.map(
				({ anchor, liveAt, summary }): RSSFeedItem => ({
					title: `${productLabel} - Update: ${title}`,
					description: absolutizeUrls(
						`${renderMarkdown(summary)}<p>Refer to the <a href="${postLink}">full release notes</a>.</p>`,
					),
					pubDate: liveAt,
					categories: productTitles,
					// Absolute, because `@astrojs/rss` appends a trailing slash after
					// the fragment when it resolves relative links.
					link: new URL(`${postLink}#${anchor}`, config.site).href,
					customData,
				}),
			);

			return [item, ...updateItems];
		}),
	);

	return sortByPubDateDesc(itemsPerNote.flat());
}
