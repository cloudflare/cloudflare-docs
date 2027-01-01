// Astro adds `loading="lazy"` only to the images it optimizes. Images from
// `public/`, remote images and `<img>` tags written in MDX load straight away
// wherever they are on the page, which adds up to tens of megabytes on
// changelog pages with several GIFs. Images with a `loading` attribute, and
// `~/assets/` images that Astro handles, are left alone.

import type { MdxJsxFlowElementHast, MdxJsxTextElementHast } from "satteri";
import type { HastPluginDefinition, HastVisitorContext } from "./types";

const UNOPTIMIZED_SRC = /^(?:\/|https?:)/;

function lazyLoadJsx(
	node: Readonly<MdxJsxFlowElementHast | MdxJsxTextElementHast>,
	ctx: HastVisitorContext,
) {
	// A spread may set `loading`, so leave those tags alone too.
	const mayHaveLoading = node.attributes.some(
		(attr) => attr.type !== "mdxJsxAttribute" || attr.name === "loading",
	);
	if (!mayHaveLoading) ctx.setProperty(node, "loading", "lazy");
}

export default function lazyImages(): HastPluginDefinition {
	return {
		name: "cf-lazy-images",
		element: {
			filter: ["img"],
			visit(node, ctx) {
				const { src, loading } = node.properties;
				if (loading || !UNOPTIMIZED_SRC.test(String(src))) return;
				ctx.setProperty(node, "loading", "lazy");
			},
		},
		mdxJsxFlowElement: { filter: ["img"], visit: lazyLoadJsx },
		mdxJsxTextElement: { filter: ["img"], visit: lazyLoadJsx },
	};
}
