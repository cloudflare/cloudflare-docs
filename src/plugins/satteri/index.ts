// Order is load-bearing:
//   - cve-links before external-links: the links it adds need the arrow.
//   - external-links before heading-slugs: the arrow must exist so it can be
//     stripped before slugging.
//   - heading-slugs before autolink-headings: ids must exist before anchors
//     link to them.
//   - shift-headings last: it operates on the `.heading-wrapper` autolink
//     produces.

import {
	externalLinks,
	titleFigure,
	trustForReview,
} from "@cloudflare/nimbus-docs/markdown";
import { EXTERNAL_LINK_ARROW } from "../../util/external-link-arrow";
import mermaid from "./mermaid";
import cveLinks from "./cve-links";
import headingSlugs from "./heading-slugs";
import autolinkHeadings from "./autolink-headings";
import shiftHeadings from "./shift-headings";
import emptyTableHeaders from "./empty-table-headers";
import tableScroll from "./table-scroll";
import type { HastPluginDefinition } from "./types";

export {
	mermaid,
	cveLinks,
	headingSlugs,
	autolinkHeadings,
	shiftHeadings,
	emptyTableHeaders,
	tableScroll,
};

export const hastPlugins: HastPluginDefinition[] = [
	trustForReview(mermaid),
	trustForReview(cveLinks),
	externalLinks({ arrow: EXTERNAL_LINK_ARROW }),
	trustForReview(headingSlugs),
	trustForReview(autolinkHeadings),
	titleFigure(),
	trustForReview(shiftHeadings),
	trustForReview(emptyTableHeaders),
	trustForReview(tableScroll),
] as unknown as HastPluginDefinition[];
