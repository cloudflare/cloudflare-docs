// Preview Worker — a self-contained copy of `worker/index.ts` used for
// PR preview deployments (wrangler.preview.json -> dist).
//
// Workers Builds deploys it for every pull request commit with:
//   npx wrangler preview --config wrangler.preview.json
//
// Anti-indexing measures (preview-only, not in production worker):
//   - /robots.txt returns Disallow: / with no AI content signals
//   - X-Robots-Tag header on every response
//   - <meta name="robots"> injected into HTML responses via HTMLRewriter
//   - Sitemap endpoints return 404
import { WorkerEntrypoint } from "cloudflare:workers";
import { generateRedirectsEvaluator } from "redirects-in-workers";
import redirectsFileContents from "../dist/__redirects";
import { markdownNotFound, requestsMarkdown } from "./markdown-404";
import { unavailableModelRedirect } from "./unavailable-model";
import { AI_CATALOG_BODY, AI_CATALOG_HEADERS } from "./ai-catalog";
import { handleOg } from "./og/route";

const redirectsEvaluator = generateRedirectsEvaluator(redirectsFileContents, {
	maxLineLength: 10_000, // Usually 2_000
	maxStaticRules: 10_000, // Usually 2_000
	maxDynamicRules: 2_000, // Usually 100
});

const LLMS_FULL_R2_PREFIX = "v1/cloudflare-docs-llms-full";

const PRODUCTION_ORIGIN = "https://developers.cloudflare.com";

// RFC 9727 requires the path to be exactly /.well-known/api-catalog with no
// extension. The Cloudflare ASSETS binding cannot serve extensionless files
// from dot-prefixed directories, so this must be handled directly in the worker.
const API_CATALOG = JSON.stringify({
	linkset: [
		{
			anchor: "https://developers.cloudflare.com/api/",
			"service-desc": [
				{
					href: "https://developers.cloudflare.com/openapi.json",
					type: "application/json",
				},
			],
			"service-doc": [
				// TODO: Add a Markdown `service-doc` URL once /api/* supports a real
				// Markdown representation (e.g. content negotiation or /index.md).
				{
					href: "https://developers.cloudflare.com/api/",
					type: "text/html",
				},
			],
			status: [
				{
					href: "https://www.cloudflarestatus.com/api/v2/status.json",
					type: "application/json",
				},
			],
		},
	],
});

// --- Preview anti-indexing ---

const ROBOTS_POLICY = "noindex, nofollow, noarchive, nosnippet, noimageindex";

const PREVIEW_ROBOTS_TXT = [
	"User-agent: *",
	"Disallow: /",
	"Content-Signal: ai-train=no, search=no, ai-input=no",
].join("\n");

function withRobotsHeaders(response: Response): Response {
	const headers = new Headers(response.headers);
	headers.set("X-Robots-Tag", ROBOTS_POLICY);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

// Pages are built with the production origin; point social images at this
// preview so they show the PR's images.
function rewriteHtml(response: Response, origin: string): Response {
	const contentType = response.headers.get("Content-Type") ?? "";
	if (!contentType.includes("text/html")) return response;
	return new HTMLRewriter()
		.on("head", {
			element(element) {
				element.append(`<meta name="robots" content="${ROBOTS_POLICY}" />`, {
					html: true,
				});
			},
		})
		.on(`meta[property$="image"][content^="${PRODUCTION_ORIGIN}/"]`, {
			element(meta) {
				const content = meta.getAttribute("content") ?? "";
				meta.setAttribute(
					"content",
					origin + content.slice(PRODUCTION_ORIGIN.length),
				);
			},
		})
		.transform(response);
}

function hardenResponse(response: Response, origin: string): Response {
	return rewriteHtml(withRobotsHeaders(response), origin);
}

// --- End preview anti-indexing ---

/**
 * When a redirect response is returned for an index.md request, rewrite the
 * Location header so the agent stays in Markdown land instead of landing on
 * an HTML page.
 *
 * Only rewrites relative (same-origin) Location values — external redirects
 * (e.g. to GitHub) are left untouched because appending index.md to a
 * non-docs URL would be nonsensical.
 */
function rewriteRedirectForMarkdown(
	redirect: Response,
	requestUrl: URL,
): Response {
	const location = redirect.headers.get("Location");
	if (!location) return redirect;

	try {
		const dest = new URL(location, requestUrl.origin);

		// Only rewrite same-origin redirects that point to a docs path (trailing /)
		if (dest.origin !== requestUrl.origin) return redirect;
		if (!dest.pathname.endsWith("/")) return redirect;

		dest.pathname += "index.md";

		const headers = new Headers(redirect.headers);
		headers.set("Location", dest.pathname + dest.search + dest.hash);
		return new Response(redirect.body, {
			status: redirect.status,
			headers,
		});
	} catch {
		return redirect;
	}
}

export default class extends WorkerEntrypoint<Env> {
	override async fetch(request: Request) {
		const response = await this.handleRequest(request);
		return hardenResponse(response, new URL(request.url).origin);
	}

	private async handleRequest(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const { pathname } = url;

		// Image Resizing makes a subrequest to fetch the source image. Scope the
		// bypass to /_astro/ so only asset paths skip the Worker, not arbitrary
		// client requests with a spoofed Via header.
		if (
			pathname.startsWith("/_astro/") &&
			/image-resizing/.test(request.headers.get("via") ?? "")
		) {
			return this.env.ASSETS.fetch(request);
		}

		// Preview-only robots.txt — disallows all crawling and AI content signals
		if (pathname === "/robots.txt") {
			return new Response(PREVIEW_ROBOTS_TXT, {
				headers: {
					"Content-Type": "text/plain; charset=utf-8",
					"Cache-Control": "no-store",
				},
			});
		}

		// Block sitemap endpoints on previews
		if (/^\/sitemap.*\.xml$/.test(pathname)) {
			return new Response("Not found", {
				status: 404,
				headers: {
					"Content-Type": "text/plain; charset=utf-8",
				},
			});
		}

		if (pathname.endsWith("/og.png")) {
			return handleOg(request, this.env, this.ctx, { cache: false });
		}

		if (pathname === "/.well-known/api-catalog") {
			return new Response(API_CATALOG, {
				headers: {
					"Content-Type":
						'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
				},
			});
		}

		if (pathname === "/.well-known/ai-catalog.json") {
			return new Response(AI_CATALOG_BODY, {
				headers: AI_CATALOG_HEADERS,
			});
		}

		if (pathname === "/.well-known/mcp/server-card.json") {
			const object = await this.env.MIDDLECACHE.get(
				"v1/cloudflare-mcps/server-card.json",
			);
			if (!object) {
				return new Response("server-card.json not found", { status: 404 });
			}
			return new Response(object.body, {
				headers: {
					"Content-Type": "application/json; charset=utf-8",
				},
			});
		}

		if (pathname === "/openapi.json") {
			const object = await this.env.MIDDLECACHE.get(
				"v1/cloudflare-api-schemas/openapi.json",
			);
			if (!object) {
				return new Response("openapi.json not found", { status: 404 });
			}
			return new Response(object.body, {
				headers: {
					"Content-Type": "application/json; charset=utf-8",
				},
			});
		}

		if (pathname.endsWith("/llms-full.txt")) {
			// pathname is e.g. "/llms-full.txt" or "/workers/llms-full.txt"
			// R2 key: "v1/cloudflare-docs-llms-full/llms-full.txt" or
			//         "v1/cloudflare-docs-llms-full/workers/llms-full.txt"
			const r2Key = `${LLMS_FULL_R2_PREFIX}${pathname}`;
			const object = await this.env.MIDDLECACHE.get(r2Key);

			if (!object) {
				return new Response("llms-full.txt not found", { status: 404 });
			}

			return new Response(object.body, {
				headers: {
					"Content-Type": "text/markdown; charset=utf-8",
				},
			});
		}

		const isMarkdownRequest = url.pathname.endsWith("/index.md");

		try {
			try {
				// For index.md requests, evaluate redirects against the base path
				// (without the index.md suffix) so that redirect rules written for
				// the HTML path (e.g. /learning-paths/ → /resources/) still fire.
				const evalRequest = isMarkdownRequest
					? new Request(
							url.origin +
								url.pathname.slice(0, -"index.md".length) +
								url.search,
							request,
						)
					: request;

				const redirect = await redirectsEvaluator(evalRequest, this.env.ASSETS);
				if (redirect) {
					return isMarkdownRequest
						? rewriteRedirectForMarkdown(redirect, url)
						: redirect;
				}
			} catch (error) {
				console.error("Could not evaluate redirects", error);
			}

			try {
				// Append the slash to the path only. Doing it on the full URL string
				// puts it after the query string, so rules never match.
				const forceTrailingSlashURL = new URL(request.url);
				if (!forceTrailingSlashURL.pathname.endsWith("/")) {
					forceTrailingSlashURL.pathname += "/";
				}
				const redirect = await redirectsEvaluator(
					new Request(forceTrailingSlashURL, request),
					this.env.ASSETS,
				);
				if (redirect) {
					return isMarkdownRequest
						? rewriteRedirectForMarkdown(redirect, url)
						: redirect;
				}
			} catch (error) {
				console.error(
					"Could not evaluate redirects with a forced trailing slash",
					error,
				);
			}
		} catch (error) {
			console.error("Unknown error", error);
		}

		const response = await this.env.ASSETS.fetch(request);

		if (response.status === 404) {
			if (requestsMarkdown(request)) {
				return markdownNotFound();
			}

			const modelRedirect = unavailableModelRedirect(pathname);
			if (modelRedirect) return modelRedirect;

			const section = new URL(response.url).pathname.split("/").at(1);

			if (!section) return response;

			const notFoundResponse = await this.env.ASSETS.fetch(
				`http://fakehost/${section}/404/`,
			);

			return new Response(notFoundResponse.body, {
				status: 404,
				headers: notFoundResponse.headers,
			});
		}

		return response;
	}
}
