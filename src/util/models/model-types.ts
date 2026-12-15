/** Client-safe model type definitions. No runtime. */

/** A single labelled code sample carried by a model example. */
export interface CodeSnippet {
	label: string;
	language?: string;
	code: string;
}

/**
 * One `examples[]` entry. The first example powers the Usage section; the rest
 * render in the Examples disclosure list.
 */
export interface ModelExample {
	name: string;
	description?: string;
	input?: unknown;
	output?: Record<string, unknown>;
	raw_response?: unknown;
	code_snippets?: CodeSnippet[];
}

/** In-page notice rendered as an Aside on the detail page. */
export interface ModelBanner {
	severity: string;
	title?: string | null;
	text: string;
	link?: { url: string; label: string } | null;
}

/** A distinct API mode for a model (e.g. sync, streaming, batch). */
export interface ApiMode {
	id: string;
	name: string;
	description?: string;
	input: Record<string, unknown>;
	output: Record<string, unknown>;
}

/** One rate from a provider's pricing schema, in USD per `unit`. */
export interface ProviderRate {
	key: string;
	label: string;
	/** `per_1m_tokens`, or `null` when `label` names the unit. */
	unit: string | null;
	value: number;
}

/**
 * Rates in one pricing tier. `key` is `null` for untiered rates; tier keys
 * look like `under_512k`.
 */
export interface ProviderRateGroup {
	key: string | null;
	label: string | null;
	description: string | null;
	rates: ProviderRate[];
}

/** A provider that serves a catalog model. */
export interface ModelProvider {
	/** Provider ID, as `cf-aig-allowed-providers` accepts it. */
	id: string;
	name: string;
	websiteUrl: string | null;
	icon: { light: string; dark: string } | null;
	rateGroups: ProviderRateGroup[];
}

/** Unified model shape, resolved from either the catalog or legacy collection. */
export interface ModelView {
	/** Collection entry id (filename), e.g. `openai-tts-1` / `aura-1`. */
	id: string;
	/** Full model id, e.g. `@cf/meta/...` (legacy) or `openai/tts-1` (catalog). */
	name: string;
	/** URL slug used by `/ai/models/[...name]`. */
	slug: string;
	/** Last path segment of `name` — card title + the `/workers-ai` slug. */
	shortName: string;
	/** Human-readable name. */
	displayName: string;
	/**
	 * Author ID: the provider catalog ID when the model ID's author segment
	 * matches a provider ID or alias (`z-ai` → `zai`), else that segment.
	 */
	author: string;
	/** Author display name from the provider catalog, else `author`. */
	authorName: string;
	/** Provider catalog brand icons. `null` shows a letter tile. */
	authorLogo: { light: string; dark: string } | null;
	/** "hosted" (Cloudflare) | "proxied" (third-party). */
	hosting: "hosted" | "proxied";
	dataSource: "catalog" | "legacy";
	source: number;
	task: string;
	description: string;
	tags: string[];
	/** Derived capability labels (filter facet + badges). */
	capabilities: string[];
	beta: boolean;
	createdAt?: string;
	/** Flat property_id → value map (per-model info table). */
	properties: Record<string, unknown>;
	/** Ordered property list — badges render in this order. */
	propertiesList: { property_id: string; value: unknown }[];
	/** `model_id` (`openai/tts-1`) — drives the dashboard pricing link. Catalog-only. */
	modelId?: string;
	/** Accepted request formats (e.g. `["responses","chat-completions"]`). Catalog-only. */
	requestFormats?: string[] | null;
	pricing?: Record<string, unknown>;
	/** Usage (first) + Examples list (rest). Catalog-only. */
	examples?: ModelExample[];
	/** In-page notice. Catalog-only. */
	banner?: ModelBanner | null;
	/** Combined/raw JSON Schema. Heavy — stripped from `ModelCardData`. */
	schema: { input: Record<string, unknown>; output: Record<string, unknown> };
	/** Optional ZDR note, surfaced as the ZDR badge tooltip. */
	zdrComment?: string | null;
	/** Content digest from the source collection entry, for incremental build cacheKey. */
	digest?: number | string;
	/** Providers that serve the model, in routing order. Catalog-only. */
	providers?: ModelProvider[];
}

/** Slim projection for the catalog index pages. Drops the heavy `schema` and `providers` data. */
export type ModelCardData = Omit<ModelView, "schema" | "providers">;
