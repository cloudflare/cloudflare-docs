import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { parse } from "node-html-parser";

describe("Cloudflare Docs", () => {
	describe("html handling", () => {
		it("responds with index.html at `/`", async () => {
			const request = new Request("http://fakehost/");
			const response = await SELF.fetch(request);
			expect(response.status).toBe(200);
			expect(await response.text()).toContain("Cloudflare Docs");
		});

		it("responds with 404.html at `/non-existent`", async () => {
			const request = new Request("http://fakehost/non-existent");
			const response = await SELF.fetch(request);
			expect(response.status).toBe(404);
			expect(await response.text()).toContain("Check the URL,");
		});
	});

	describe("markdown 404 handling", () => {
		it("responds with markdown 404 for /index.md requests", async () => {
			const request = new Request("http://fakehost/non-existent/index.md");
			const response = await SELF.fetch(request);
			expect(response.status).toBe(404);
			expect(response.headers.get("Content-Type")).toContain("text/markdown");
			const body = await response.text();
			expect(body).toContain("# 404 Page not found");
			expect(body).toContain("/llms.txt");
			expect(body).toContain("ai-search.developers.cloudflare.com");
		});

		it("responds with markdown 404 for Accept: text/markdown requests", async () => {
			const request = new Request("http://fakehost/non-existent", {
				headers: { Accept: "text/markdown" },
			});
			const response = await SELF.fetch(request);
			expect(response.status).toBe(404);
			expect(response.headers.get("Content-Type")).toContain("text/markdown");
			const body = await response.text();
			expect(body).toContain("# 404 Page not found");
			expect(body).toContain("/llms.txt");
		});

		it("responds with markdown 404 for parameterized Accept media types", async () => {
			const request = new Request("http://fakehost/non-existent", {
				headers: { Accept: "text/markdown; charset=utf-8, text/html;q=1.0" },
			});
			const response = await SELF.fetch(request);
			expect(response.status).toBe(404);
			expect(response.headers.get("Content-Type")).toContain("text/markdown");
			const body = await response.text();
			expect(body).toContain("# 404 Page not found");
			expect(body).toContain("/llms.txt");
		});

		it("returns html 404 for unrelated Accept media types", async () => {
			const request = new Request("http://fakehost/non-existent", {
				headers: {
					Accept: "text/markdown-extra, application/not-text-markdown",
				},
			});
			const response = await SELF.fetch(request);
			expect(response.status).toBe(404);
			expect(response.headers.get("Content-Type")).toContain("text/html");
			expect(await response.text()).toContain("Check the URL,");
		});
	});

	describe(".well-known", () => {
		it("api-catalog does not advertise a markdown service-doc yet", async () => {
			const request = new Request("http://fakehost/.well-known/api-catalog");
			const response = await SELF.fetch(request);
			expect(response.status).toBe(200);
			expect(response.headers.get("Content-Type")).toContain(
				"application/linkset+json",
			);

			const catalog: any = await response.json();
			const entry = (catalog.linkset as any[]).find(
				(e) => e.anchor === "https://developers.cloudflare.com/api/",
			);
			expect(entry).toBeDefined();

			const serviceDoc = entry["service-doc"] as any[];
			expect(serviceDoc.some((d) => d.type === "text/markdown")).toBe(false);
			expect(
				serviceDoc.some((d) => String(d.href).endsWith("/api/index.md")),
			).toBe(false);
			expect(
				serviceDoc.some(
					(d) =>
						d.type === "text/html" &&
						d.href === "https://developers.cloudflare.com/api/",
				),
			).toBe(true);
		});
	});

	describe("redirects", () => {
		it.each([
			[
				"/cloudflare-one/traffic-policies/",
				"/cloudflare-one/traffic-controls/",
			],
			[
				"/cloudflare-one/traffic-policies/http-policies/example/",
				"/cloudflare-one/traffic-controls/http-policies/example/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/",
				"/cloudflare-one/traffic-controls/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/dns/",
				"/cloudflare-one/traffic-controls/resolver-endpoints/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/dns/locations/",
				"/cloudflare-one/traffic-controls/resolver-endpoints/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/dns/locations/dns-resolver-ips/",
				"/cloudflare-one/traffic-controls/resolver-endpoints/dns-resolver-ips/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/dns/dns-over-tls/",
				"/cloudflare-one/traffic-controls/resolver-endpoints/dns-over-tls/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/dns/dns-over-https/",
				"/cloudflare-one/traffic-controls/resolver-endpoints/dns-over-https/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/proxy-endpoints/",
				"/cloudflare-one/traffic-controls/proxy-endpoints/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/proxy-endpoints/configure-pac-file-on-device/",
				"/cloudflare-one/traffic-controls/proxy-endpoints/configure-pac-file-on-device/",
			],
			[
				"/cloudflare-one/networks/resolvers-and-proxies/proxy-endpoints/best-practices/",
				"/cloudflare-one/traffic-controls/proxy-endpoints/best-practices/",
			],
		])("redirects %s to %s", async (source, destination) => {
			const request = new Request(`http://fakehost${source}`);
			const response = await SELF.fetch(request, { redirect: "manual" });

			expect(response.status).toBe(301);
			expect(response.headers.get("Location")).toBe(destination);
		});

		it("redirects an unslashed resolver and proxy request", async () => {
			const request = new Request(
				"http://fakehost/cloudflare-one/networks/resolvers-and-proxies",
			);
			const response = await SELF.fetch(request, { redirect: "manual" });

			expect(response.status).toBe(301);
			expect(response.headers.get("Location")).toBe(
				"/cloudflare-one/traffic-controls/",
			);
		});

		it.each([
			["/workers/index.html.md", "/workers/index.md"],
			["//example.com/index.html.md", "/"],
			["///example.com/index.html.md", "/"],
			["//index.html.md", "/"],
		])("keeps %s on the same site", async (source, destination) => {
			const request = new Request(`http://fakehost${source}`);
			const response = await SELF.fetch(request, { redirect: "manual" });

			expect(response.status).toBe(301);
			expect(response.headers.get("Location")).toBe(destination);
		});

		it("redirects requests with a trailing slash", async () => {
			const request = new Request("http://fakehost/docs/");
			const response = await SELF.fetch(request, { redirect: "manual" });
			expect(response.status).toBe(301);
			expect(response.headers.get("Location")).toBe("/directory/");
		});

		it("redirects requests without a trailing slash", async () => {
			const request = new Request("http://fakehost/docs");
			const response = await SELF.fetch(request, { redirect: "manual" });
			expect(response.status).toBe(301);
			expect(response.headers.get("Location")).toBe("/directory/");
		});

		it.each(["?", "?foo=bar", "?foo=bar%2F", "?cf_page=%2Fpost-slug%2F"])(
			"redirects requests without a trailing slash and with query %s",
			async (query) => {
				const request = new Request(`http://fakehost/docs${query}`);
				const response = await SELF.fetch(request, { redirect: "manual" });
				expect(response.status).toBe(301);
				// The query string is carried over to the destination.
				expect(response.headers.get("Location")).toBe(
					`/directory/${new URL(request.url).search}`,
				);
			},
		);
	});

	describe("unavailable model pages", () => {
		it.each([
			[
				"/workers-ai/models/llama-3-8b-instruct/",
				"/workers-ai/models/?unavailable=llama-3-8b-instruct",
			],
			[
				// The `@` is percent-encoded by the asset layer before the 404 lands,
				// so the id must survive the round trip without double-encoding.
				"/ai/models/%40cf/meta/llama-3-8b-instruct/",
				"/ai/models/?unavailable=%40cf%2Fmeta%2Fllama-3-8b-instruct",
			],
			[
				"/ai/models/openai/retired-model/",
				"/ai/models/?unavailable=openai%2Fretired-model",
			],
		])("redirects %s to the catalog", async (path, location) => {
			const response = await SELF.fetch(new Request(`http://fakehost${path}`), {
				redirect: "manual",
			});
			expect(response.status).toBe(302);
			expect(response.headers.get("Location")).toBe(location);
		});

		it("serves a model page that still exists", async () => {
			const response = await SELF.fetch(
				new Request("http://fakehost/ai/models/openai/tts-1/"),
				{ redirect: "manual" },
			);
			expect(response.status).toBe(200);
		});

		it.each(["/workers-ai/models/", "/ai/models/"])(
			"serves the catalog at %s",
			async (path) => {
				const response = await SELF.fetch(
					new Request(`http://fakehost${path}`),
					{ redirect: "manual" },
				);
				expect(response.status).toBe(200);
			},
		);

		it("leaves markdown requests as a 404", async () => {
			const response = await SELF.fetch(
				new Request("http://fakehost/workers-ai/models/retired-model/index.md"),
				{ redirect: "manual" },
			);
			expect(response.status).toBe(404);
			expect(response.headers.get("Content-Type")).toContain("text/markdown");
		});

		it("leaves schema endpoints as a 404", async () => {
			const response = await SELF.fetch(
				new Request(
					"http://fakehost/workers-ai/models/retired-model/schema-input.json",
				),
				{ redirect: "manual" },
			);
			expect(response.status).toBe(404);
		});
	});

	describe("json endpoints", () => {
		it("compatibility flags", async () => {
			const request = new Request(
				"http://fakehost/workers/platform/compatibility-flags.json",
			);
			const response = await SELF.fetch(request);
			expect(response.status).toBe(200);

			const json: any[] = await response.json();
			const urlFlag = json.find((flag) => flag.enable_flag === "url_standard");
			const nodeJsFlag = json.find(
				(flag) => flag.enable_flag === "nodejs_compat",
			);

			expect(urlFlag).toBeDefined();
			expect(urlFlag.experimental).toBe(false);

			expect(nodeJsFlag).toBeDefined();
			expect(nodeJsFlag.enable_date).toBe("2026-08-04");
		});

		it("pages framework configurations", async () => {
			const request = new Request(
				"http://fakehost/pages/platform/build-configuration.json",
			);
			const response = await SELF.fetch(request);
			expect(response.status).toBe(200);

			const json: any = await response.json();

			const analog = json["analog"];

			expect(analog).toBeDefined();
			expect(analog.icon).toBe("/icons/framework-icons/logo-analog.svg");
		});

		it("pages build image language and tools", async () => {
			const request = new Request(
				"http://fakehost/pages/platform/language-support-and-tools.json",
			);
			const response = await SELF.fetch(request);
			expect(response.status).toBe(200);

			const json: any[] = await response.json();

			const v1 = json.find((x) => x.major_version === 1);
			const v2 = json.find((x) => x.major_version === 2);

			expect(v1).toBeDefined();
			expect(v2).toBeDefined();

			const v1NodeJs = v1.languages.find((x: any) => x.name === "Node.js");
			const v2NodeJs = v2.languages.find((x: any) => x.name === "Node.js");

			expect(v1NodeJs).toBeDefined();
			expect(v1NodeJs.default).toBe("12.18.0");
			expect(v1NodeJs.file).toContain(".nvmrc");

			expect(v2NodeJs).toBeDefined();
			expect(v2NodeJs.default).toBe("18.17.1");
			expect(v2NodeJs.file).toContain(".nvmrc");
		});
	});

	describe("rss endpoints", () => {
		function assertValidRssFeed(xml: string, expectedSelfHref: string) {
			expect(xml).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
			expect(xml).toContain('version="2.0"');
			expect(xml).toContain('xmlns:atom="http://www.w3.org/2005/Atom"');
			expect(xml).toContain(
				`<atom:link href="${expectedSelfHref}" rel="self" type="application/rss+xml"`,
			);
			expect(xml).toContain("<channel>");
			expect(xml).toContain("</channel></rss>");

			const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
			expect(items.length).toBeGreaterThan(0);

			for (const [, item] of items.slice(0, 25)) {
				const title = item.match(/<title>([\s\S]*?)<\/title>/)?.[1];
				const link = item.match(/<link>([\s\S]*?)<\/link>/)?.[1];
				const pubDate = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1];

				expect(title).toBeTruthy();
				expect(link).toMatch(/^https:\/\/developers\.cloudflare\.com\//);
				expect(pubDate).toBeTruthy();
				expect(Number.isNaN(Date.parse(pubDate!))).toBe(false);
				expect(item).not.toMatch(/\b(href|src)=(?:"|&quot;)\/(?!\/)/);
			}
		}

		describe("changelog", () => {
			it("global", async () => {
				const request = new Request("http://fakehost/changelog/rss/index.xml");
				const response = await SELF.fetch(request);

				expect(response.status).toBe(200);

				const xml = await response.text();
				assertValidRssFeed(
					xml,
					"https://developers.cloudflare.com/changelog/rss/index.xml",
				);

				expect(xml).toContain("<title>Cloudflare changelogs</title>");
				expect(xml).toContain(
					"<title>Access - New SAML and OIDC Fields and SAML transforms for Access for SaaS</title>",
				);
				expect(xml).toContain("<product>Access</product>");
				expect(xml).toContain("<category>Access</category>");
				expect(xml).toContain(
					"<pubDate>Mon, 03 Mar 2025 00:00:00 GMT</pubDate>",
				);
			});

			it.each([
				"/changelog/rss/workers.xml",
				"/changelog/rss/developer-platform.xml",
				"/ddos-protection/change-log/http/index.xml",
			])("valid RSS 2.0 XML at %s", async (feedPath) => {
				const response = await SELF.fetch(
					new Request(`http://fakehost${feedPath}`),
				);
				expect(response.status).toBe(200);
				assertValidRssFeed(
					await response.text(),
					`https://developers.cloudflare.com${feedPath}`,
				);
			});

			it("redirects /changelog/index.xml to /changelog/rss/index.xml", async () => {
				const response = await SELF.fetch(
					new Request("http://fakehost/changelog/index.xml"),
					{ redirect: "manual" },
				);
				expect(response.status).toBe(301);
				expect(response.headers.get("Location")).toBe(
					"/changelog/rss/index.xml",
				);
			});

			it.each([
				["/changelog/", "/changelog/rss/index.xml"],
				["/changelog/product/workers/", "/changelog/rss/workers.xml"],
				[
					"/changelog/product-group/developer-platform/",
					"/changelog/rss/developer-platform.xml",
				],
				["/changelog/product-group/ai/", "/changelog/rss/index.xml"],
				["/ai-gateway/changelog/", "/changelog/rss/ai-gateway.xml"],
				[
					"/ddos-protection/change-log/http/",
					"/ddos-protection/change-log/http/index.xml",
				],
			])(
				"page %s advertises a live RSS alternate link (%s)",
				async (pagePath, expectedFeedPath) => {
					const pageResponse = await SELF.fetch(
						new Request(`http://fakehost${pagePath}`),
					);
					expect(pageResponse.status).toBe(200);

					const dom = parse(await pageResponse.text());
					const href = dom
						.querySelector('link[rel="alternate"][type="application/rss+xml"]')
						?.getAttribute("href");
					expect(href).toBe(
						`https://developers.cloudflare.com${expectedFeedPath}`,
					);

					const feedResponse = await SELF.fetch(
						new Request(`http://fakehost${expectedFeedPath}`),
					);
					expect(feedResponse.status).toBe(200);
				},
			);
		});
	});

	describe("llms", () => {
		it("llms.txt", async () => {
			const request = new Request("http://fakehost/llms.txt");
			const response = await SELF.fetch(request);

			expect(response.status).toBe(200);

			const text = await response.text();
			expect(text).toContain("# Cloudflare Developer Documentation");
		});

		it("llms.txt declares utf-8 charset", async () => {
			for (const path of ["/llms.txt", "/workers/llms.txt"]) {
				const response = await SELF.fetch(
					new Request(`http://fakehost${path}`),
				);

				expect(response.status).toBe(200);
				expect(response.headers.get("Content-Type")).toBe(
					"text/plain; charset=utf-8",
				);
			}
		});

		it("agent setup prompt declares utf-8 charset", async () => {
			const request = new Request("http://fakehost/agent-setup/prompt.md");
			const response = await SELF.fetch(request);

			expect(response.status).toBe(200);
			expect(response.headers.get("Content-Type")).toBe(
				"text/markdown; charset=utf-8",
			);
		});

		it("index.md requests preserve markdown through redirects", async () => {
			// /learning-paths/ redirects to /resources/ — an index.md request
			// should redirect to /resources/index.md, not the HTML page.
			const request = new Request("http://fakehost/learning-paths/index.md");
			const response = await SELF.fetch(request, { redirect: "manual" });

			expect(response.status).toBe(301);
			expect(response.headers.get("Location")).toBe("/resources/index.md");
		});

		it("index.md requests for non-redirected paths pass through", async () => {
			const request = new Request("http://fakehost/workers/index.md");
			const response = await SELF.fetch(request);

			// Should not be a redirect — just serve normally via ASSETS
			expect(response.status).not.toBe(301);
		});
	});

	describe("head tags", async () => {
		describe("/workers/", async () => {
			const request = new Request("http://fakehost/workers/");
			const response = await SELF.fetch(request);
			expect(response.status).toBe(200);

			const html = await response.text();
			const dom = parse(html);

			it("meta tags", () => {
				const product = dom.querySelector("meta[name='pcx_product']")
					?.attributes.content;

				const group = dom.querySelector("meta[name='pcx_content_group']")
					?.attributes.content;

				const content_type = dom.querySelector("meta[name='pcx_content_type']")
					?.attributes.content;

				expect(product).toBe("Workers");
				expect(group).toBe("Developer platform");
				expect(content_type).toBe("Overview");
			});

			it("index.md rel='alternate' tag", () => {
				const markdown = dom.querySelector(
					"link[rel='alternate'][type='text/markdown']",
				)?.attributes.href;

				expect(markdown).toBe(
					"https://developers.cloudflare.com/workers/index.md",
				);
			});

			it("og:image tag", () => {
				const image = dom.querySelector("meta[property='og:image']")?.attributes
					.content;

				expect(image).toMatch(
					/^https:\/\/developers\.cloudflare\.com\/workers\/og\.png\?v=[0-9a-f]{16}$/,
				);
			});
		});

		describe("/changelog/ entry content types", async () => {
			const request = new Request(
				"http://fakehost/changelog/post/2025-03-03-saml-oidc-fields-saml-transformations/",
			);
			const response = await SELF.fetch(request);
			expect(response.status).toBe(200);

			const html = await response.text();
			const dom = parse(html);

			it("correct meta tags", () => {
				const product = dom.querySelector("meta[name='pcx_product']")
					?.attributes.content;

				const group = dom.querySelector("meta[name='pcx_content_group']")
					?.attributes.content;

				const content_type = dom.querySelector("meta[name='pcx_content_type']")
					?.attributes.content;

				expect(product).toBe("Access");
				expect(group).toBe("Cloudflare One");
				expect(content_type).toBe("Changelog entry");
			});
		});
	});
});
