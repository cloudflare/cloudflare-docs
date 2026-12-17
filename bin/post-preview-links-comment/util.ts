import { slug } from "github-slugger";
import { CONTENT_BASE_PATH, PREVIEW_HOST_SUFFIX } from "./constants";

export const filenameToPath = (filename: string) => {
	const segments = filename
		.replace(CONTENT_BASE_PATH, "")
		.replace(".mdx", "")
		.split("/")
		.filter(Boolean);

	const changelogIdx = segments.findIndex((s) => s === "changelog");

	if (changelogIdx !== -1) {
		// Remove the product subfolder and insert "post" so that
		// changelog/waf/2025-01-15 becomes changelog/post/2025-01-15
		segments.splice(changelogIdx + 1, 1, "post");
	}

	return segments
		.flatMap((segment) => {
			if (segment === "docs") {
				return [];
			}

			const slugified = slug(segment);

			if (slugified === "1111") {
				return "1.1.1.1";
			}

			return slugified;
		})
		.join("/")
		.replace(/\/index$/, "")
		.concat("/");
};

export function previewUrlFromWorkersBuildsComment(body: string) {
	const encoded = body.match(/^\[cloudflare-bot-data\]: #(\S+)/m)?.[1];
	if (!encoded) return undefined;

	try {
		const data = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
		const deployed = data.rows?.find(
			(row: { status?: string }) => row.status === "Deployed",
		);
		const url = new URL(deployed?.deployment_urls?.[0]);
		const trusted =
			url.protocol === "https:" && url.hostname.endsWith(PREVIEW_HOST_SUFFIX);
		return trusted ? `https://${url.hostname}` : undefined;
	} catch {
		return undefined;
	}
}
