/**
 * Feed helpers — kept free of changelog imports so RSS routes can rewrite
 * URLs without loading the changelog collections.
 */
import { config } from "virtual:nimbus/config";

const SITE_ORIGIN = new URL(config.site).origin;

export function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

/** Build the `@astrojs/rss` `xmlns` + `customData` pair for `<atom:link rel="self">`. */
export function atomSelfLink(feedPath: string) {
	const href = new URL(feedPath, SITE_ORIGIN).href;
	return {
		xmlns: { atom: "http://www.w3.org/2005/Atom" },
		customData: `<atom:link href="${escapeXml(href)}" rel="self" type="application/rss+xml" />`,
	};
}

// Rewrite root-relative URLs (href="/..", src="/..") and optionally
// same-page fragment links (href="#..") to absolute so feed readers resolve
// them. Leaves protocol-relative (`//`) and absolute URLs untouched.
export function absolutizeUrls(html: string, pageUrl?: string): string {
	let result = html.replace(
		/\b(href|src)="\/(?!\/)/g,
		(_match, attr) => `${attr}="${SITE_ORIGIN}/`,
	);
	if (pageUrl) {
		result = result.replace(/\bhref="#/g, `href="${pageUrl}#`);
	}
	return result;
}

// <Image> with a dark version renders two <img>, and feed readers have no
// stylesheet to hide one of them. Keep the light one.
const IMG = /<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
const DARK_ONLY = /\sclass=(["'])(?:[^"']*\s)?dark-only(?:\s[^"']*)?\1/;

export function dropDarkImages(html: string): string {
	return html.replace(IMG, (img) => (DARK_ONLY.test(img) ? "" : img));
}

// Components render <script> tags for the site's own pages. Feed readers do
// not run them, and the Astro container points their `src` at source files that
// are never served. Other tags are matched whole so that script markup inside
// an attribute is left alone.
const SCRIPT_OR_TAG =
	/<script\b(?:"[^"]*"|'[^']*'|[^>"'])*>[\s\S]*?<\/script\s*>|<[a-z](?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const SCRIPT = /^<script\b/i;

export function dropScripts(html: string): string {
	return html.replace(SCRIPT_OR_TAG, (tag) => (SCRIPT.test(tag) ? "" : tag));
}
