/**
 * WebMCP — exposes Cloudflare Docs site tools to AI agents via the browser.
 * Spec: https://webmachinelearning.github.io/webmcp/
 */

// Global WebMCP types (`document.modelContext`, `WebMCP.*`).
import type {} from "@w3c/webmcp-polyfill";

const AI_SEARCH_URL =
	"https://ai-search.developers.cloudflare.com/api/ai-search/search";
const LLMS_TXT_URL = "https://developers.cloudflare.com/llms.txt";

// Cache for list-directories results — fetched once per session.
let directoriesCache: DirectoryEntry[] | null = null;

interface DirectoryEntry {
	name: string;
	url: string;
	description: string;
	group: string;
}

interface AiSearchResponse {
	success: boolean;
	result?: {
		chunks: Array<{
			item: {
				key: string;
				metadata?: {
					title?: string;
					description?: string;
				};
			};
		}>;
	};
	error?: string;
}

// ---------------------------------------------------------------------------
// Tool: search
// ---------------------------------------------------------------------------
async function executeSearch(input: object): Promise<unknown> {
	const { query, limit = 5 } = input as { query: string; limit?: number };

	const clampedLimit = Math.min(Math.max(1, limit), 20);

	const response = await fetch(AI_SEARCH_URL, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json",
			"cf-ai-search-source": "snippet-search",
		},
		body: JSON.stringify({
			messages: [{ role: "user", content: query }],
			stream: false,
			ai_search_options: {
				retrieval: {
					metadata_only: true,
					max_num_results: clampedLimit,
				},
			},
		}),
	});

	if (!response.ok) {
		throw new Error(`Search failed: ${response.status} ${response.statusText}`);
	}

	const data = (await response.json()) as AiSearchResponse;
	if (!data.success || !data.result) {
		throw new Error(data.error ?? "Search returned an invalid response");
	}

	return data.result.chunks.map(({ item }) => ({
		title: item.metadata?.title ?? "Untitled",
		url: item.key,
		snippet: item.metadata?.description ?? "",
	}));
}

// ---------------------------------------------------------------------------
// Tool: list-directories
// ---------------------------------------------------------------------------
async function executeListDirectories(
	_input: object,
): Promise<DirectoryEntry[]> {
	if (directoriesCache) {
		return directoriesCache;
	}

	const response = await fetch(LLMS_TXT_URL);
	if (!response.ok) {
		throw new Error(
			`Failed to fetch directory: ${response.status} ${response.statusText}`,
		);
	}

	const text = await response.text();
	const results: DirectoryEntry[] = [];
	let currentGroup = "";

	for (const line of text.split("\n")) {
		// Group headings: "## Application performance"
		const headingMatch = /^##\s+(.+)$/.exec(line);
		if (headingMatch) {
			currentGroup = headingMatch[1].trim();
			continue;
		}

		// Product entries: "- [Name](url): description"
		const entryMatch = /^-\s+\[([^\]]+)\]\(([^)]+)\)(?::\s+(.*))?$/.exec(line);
		if (entryMatch) {
			const name = entryMatch[1].trim();
			// Convert per-product llms.txt URL to the docs root URL
			const llmsUrl = entryMatch[2].trim();
			const url = llmsUrl.replace(/\/llms\.txt$/, "/");
			const description = (entryMatch[3] ?? "").trim();

			results.push({ name, url, description, group: currentGroup });
		}
	}

	directoriesCache = results;
	return results;
}

// ---------------------------------------------------------------------------
// Registration / lifecycle
// ---------------------------------------------------------------------------
// Native WebMCP is Chromium-only and gated behind an origin trial or flag. Load the W3C polyfill
// elsewhere so the tools are available in every browser. It never replaces a native implementation.
async function getModelContext(): Promise<WebMCP.ModelContext | undefined> {
	if (!isSecureContext) {
		return undefined;
	}
	if (!("modelContext" in document)) {
		await import("@w3c/webmcp-polyfill/auto");
	}
	return document.modelContext;
}

// Aborting unregisters the current page's tools.
let controller: AbortController | null = null;

// `registerTool` returns a promise; a rejection (e.g. duplicate name) must not go unhandled.
function register(
	modelContext: WebMCP.ModelContext,
	tool: WebMCP.ModelContextTool,
	signal: AbortSignal,
): void {
	const warn = (err: unknown) =>
		console.warn(`WebMCP: failed to register "${tool.name}"`, err);
	try {
		Promise.resolve(modelContext.registerTool(tool, { signal })).catch(warn);
	} catch (err) {
		warn(err);
	}
}

async function registerTools(): Promise<void> {
	const modelContext = await getModelContext();
	if (!modelContext) {
		return;
	}

	// Initial load fires both DOMContentLoaded and astro:page-load. Abort the earlier
	// registration before registering again, so each page keeps one set of tools.
	controller?.abort();
	controller = new AbortController();
	const { signal } = controller;

	register(
		modelContext,
		{
			name: "search",
			title: "Search Cloudflare Docs",
			description:
				"Full-text search across Cloudflare developer documentation. Returns matching pages with titles, URLs, and content snippets. Use this to find documentation on any Cloudflare product or feature.",
			inputSchema: {
				type: "object",
				properties: {
					query: {
						type: "string",
						description: "The search query",
					},
					limit: {
						type: "integer",
						description:
							"Maximum number of results to return (1–20, default 5)",
						default: 5,
						minimum: 1,
						maximum: 20,
					},
				},
				required: ["query"],
			},
			execute: executeSearch,
			annotations: { readOnlyHint: true },
		},
		signal,
	);

	register(
		modelContext,
		{
			name: "list-directories",
			title: "List Cloudflare Docs Products",
			description:
				"Returns a list of all Cloudflare products available in the developer documentation, including each product's name, docs URL, short description, and category group. Use this to discover what products exist before searching or navigating.",
			inputSchema: {
				type: "object",
				properties: {},
			},
			execute: executeListDirectories,
			annotations: { readOnlyHint: true },
		},
		signal,
	);

	// Unregister all tools on Astro page transitions.
	document.addEventListener(
		"astro:before-swap",
		() => {
			controller?.abort();
			controller = null;
		},
		{ once: true },
	);
}

// Register on initial load and after each Astro page navigation.
// The polyfill import can fail (CSP, offline, extensions); log instead of an unhandled rejection.
const onLoad = () => {
	registerTools().catch((err) => console.warn("WebMCP: setup failed", err));
};
document.addEventListener("astro:page-load", onLoad);

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", onLoad);
} else {
	onLoad();
}
