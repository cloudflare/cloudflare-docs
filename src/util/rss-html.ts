import { unified } from "unified";

import rehypeParse from "rehype-parse";
import rehypeStringify from "rehype-stringify";
import rehypeBaseUrl from "~/plugins/rehype/base-url";
import rehypeFilterElements from "~/plugins/rehype/filter-elements";

/**
 * Prepares the HTML of a rendered page for an RSS `<description>`.
 *
 * Pages rendered through the Astro container include `<script>` tags whose
 * `src` is an absolute path on the build machine. This removes them, along with
 * other elements and attributes that feed readers cannot use, and makes links
 * absolute.
 */
export async function toRSSHtml(html: string): Promise<string> {
	const file = await unified()
		.data("settings", {
			fragment: true,
		})
		.use([rehypeParse, rehypeBaseUrl, rehypeFilterElements, rehypeStringify])
		.process(html);

	return String(file).trim();
}
