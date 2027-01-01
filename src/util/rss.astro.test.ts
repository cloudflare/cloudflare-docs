import { getRssString } from "@astrojs/rss";
import { describe, expect, test } from "vitest";

import {
	absolutizeUrls,
	atomSelfLink,
	dropDarkImages,
	dropScripts,
	escapeXml,
} from "./rss";

describe("dropDarkImages", () => {
	test("keeps the light image of a themed pair", () => {
		const html =
			'<p><img src="/a.png" alt="A" class="light-only"><img src="/a.dark.png" alt="A" class="dark-only"></p>';

		expect(dropDarkImages(html)).toBe(
			'<p><img src="/a.png" alt="A" class="light-only"></p>',
		);
	});

	test("finds the class whatever surrounds it", () => {
		expect(
			dropDarkImages(
				`<img alt="A > B" src="/a.dark.png" class="zoom dark-only wide"><img class='dark-only' src='/b.dark.png'>`,
			),
		).toBe("");
	});

	test.each([
		'<img src="/a.png" alt="dark-only">',
		'<img src="/a.png" class="darker">',
		'<img src="/a.png" class="not-dark-only">',
		'<img src="/a.png" data-class="dark-only">',
		'<img src="/a.png">',
	])("leaves other images alone: %s", (html) => {
		expect(dropDarkImages(html)).toBe(html);
	});
});

describe("dropScripts", () => {
	test("removes component and inline scripts, keeping what surrounds them", () => {
		expect(
			dropScripts(
				`<p>Before</p><script type="module" src="/src/components/ui/tabs/Tabs.astro?astro&type=script&index=0&lang.ts"></script><p>Middle</p><script>\n\tif (1 < 2) { run("<p>x</p>"); }\n</script><p>After</p>`,
			),
		).toBe("<p>Before</p><p>Middle</p><p>After</p>");
	});

	test.each([
		"<code>&lt;script src=&quot;/a.js&quot;&gt;&lt;/script&gt;</code>",
		`<button data-code="<script src='/a.js'></script>">Copy</button>`,
		"<p>a < b and c > d</p>",
		'<a href="/scripts/">Scripts</a>',
	])("leaves other markup alone: %s", (html) => {
		expect(dropScripts(html)).toBe(html);
	});
});

describe("escapeXml", () => {
	test("escapes all XML special characters", () => {
		expect(escapeXml(`SSL & TLS <"v1"> 'test'`)).toBe(
			"SSL &amp; TLS &lt;&quot;v1&quot;&gt; &apos;test&apos;",
		);
	});
});

describe("atomSelfLink", () => {
	test("builds Atom namespace and self link for a feed path", () => {
		expect(atomSelfLink("/changelog/rss/index.xml")).toEqual({
			xmlns: { atom: "http://www.w3.org/2005/Atom" },
			customData:
				'<atom:link href="https://developers.cloudflare.com/changelog/rss/index.xml" rel="self" type="application/rss+xml" />',
		});
	});
});

describe("absolutizeUrls", () => {
	test("rewrites root-relative href and src to site origin", () => {
		expect(
			absolutizeUrls('<a href="/workers/">Docs</a><img src="/img/a.png" />'),
		).toBe(
			'<a href="https://developers.cloudflare.com/workers/">Docs</a><img src="https://developers.cloudflare.com/img/a.png" />',
		);
	});

	test("leaves absolute and protocol-relative URLs untouched", () => {
		const html = '<a href="https://example.com/a">A</a><img src="//cdn/b" />';
		expect(absolutizeUrls(html)).toBe(html);
	});

	test("rewrites fragment links when pageUrl is provided", () => {
		expect(
			absolutizeUrls(
				'<a href="#user-content-fn-1">1</a>',
				"https://developers.cloudflare.com/changelog/post/example/",
			),
		).toBe(
			'<a href="https://developers.cloudflare.com/changelog/post/example/#user-content-fn-1">1</a>',
		);
	});
});

describe("@astrojs/rss roundtrip", () => {
	test("emits valid RSS 2.0 with atom:link self and escaped customData", async () => {
		const xml = await getRssString({
			title: "Cloudflare changelogs",
			description: "Updates",
			site: "https://developers.cloudflare.com/changelog/",
			...atomSelfLink("/changelog/rss/index.xml"),
			items: [
				{
					title: "SSL & TLS - Example",
					link: "/changelog/post/example/",
					pubDate: new Date("2026-01-01T00:00:00Z"),
					description: absolutizeUrls(
						'<a href="/workers/">Workers</a><a href="#fn-1">1</a>',
						"https://developers.cloudflare.com/changelog/post/example/",
					),
					customData: `<product>${escapeXml("SSL & TLS")}</product>`,
				},
			],
		});

		expect(xml).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
		expect(xml).toContain('version="2.0"');
		expect(xml).toContain('xmlns:atom="http://www.w3.org/2005/Atom"');
		expect(xml).toContain(
			'<atom:link href="https://developers.cloudflare.com/changelog/rss/index.xml" rel="self" type="application/rss+xml"/>',
		);
		expect(xml).toContain("<product>SSL &amp; TLS</product>");
		expect(xml).not.toMatch(/\b(href|src)=(?:"|&quot;)\/(?!\/)/);
		expect(xml).toContain(
			"https://developers.cloudflare.com/changelog/post/example/#fn-1",
		);
	});
});
