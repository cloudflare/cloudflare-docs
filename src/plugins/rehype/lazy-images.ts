import { visit } from "unist-util-visit";
import type { Root } from "hast";

// Astro only adds `loading="lazy"` to images it optimizes, which excludes
// remote images and those in `public/` (`/images/...`).
export default function () {
	return function (tree: Root) {
		visit(tree, "element", function (element) {
			if (element.tagName === "img") {
				element.properties.loading ??= "lazy";
			}
		});
	};
}
