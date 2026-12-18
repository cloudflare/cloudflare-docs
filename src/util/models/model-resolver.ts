/**
 * Resolves the two model collections into a single unified `ModelView`:
 *   - `workers-ai-models` (legacy) — Cloudflare-hosted. `task` is an object;
 *     numeric specs live in the `properties[]` array.
 *   - `catalog-models` (catalog) — third-party / proxied. `task` is a string;
 *     specs are top-level fields.
 *
 * Catalog rows are keyed by `model_id`, legacy rows by `name`; a catalog row
 * shadows a legacy row when `model_id === name`. Hosting is a function of the
 * data source (catalog ⇒ proxied, legacy ⇒ hosted).
 */
import { getCollection, type CollectionEntry } from "astro:content";
import type {
	ModelBanner,
	ModelCardData,
	ModelExample,
	ModelView,
} from "./model-types";
import { getModelAuthor } from "./model-helpers";
import { CAPABILITY_PROPERTIES } from "./model-properties";
import {
	indexProviderInfo,
	providerIcon,
	resolveModelProviders,
	type ProviderInfo,
} from "./model-providers";

export type LegacyEntry = CollectionEntry<"workers-ai-models">;
export type CatalogEntry = CollectionEntry<"catalog-models">;

const isTrue = (v: unknown): boolean => v === true || v === "true";

/**
 * Author ID, name, and logo from the provider catalog. The model ID's author
 * segment can be a provider alias (`z-ai`, `zai-org`), so models from one
 * provider share one ID and name. Authors not in the catalog keep their
 * segment as the ID and name, with no logo.
 */
function resolveAuthor(
	modelName: string,
	providerInfo: Map<string, ProviderInfo>,
): Pick<ModelView, "author" | "authorName" | "authorLogo"> {
	const segment = getModelAuthor(modelName);
	const provider = providerInfo.get(segment.toLowerCase());
	return {
		author: provider?.id ?? segment,
		authorName: provider?.name ?? segment,
		authorLogo: providerIcon(provider),
	};
}

function legacyPricing(value: unknown): Record<string, unknown> {
	if (!Array.isArray(value)) return {};
	return Object.fromEntries(
		value.flatMap((entry) => {
			if (
				typeof entry !== "object" ||
				entry === null ||
				!("unit" in entry) ||
				!("price" in entry) ||
				typeof entry.unit !== "string" ||
				typeof entry.price !== "number" ||
				!Number.isFinite(entry.price) ||
				entry.price < 0
			) {
				return [];
			}
			return [[entry.unit, entry.price]];
		}),
	);
}

function buildView(args: {
	id: string;
	name: string;
	slug: string;
	displayName: string;
	dataSource: "catalog" | "legacy";
	source: number;
	hosting: "hosted" | "proxied";
	task: string;
	description: string;
	tags: string[];
	properties: Record<string, unknown>;
	propertiesList: { property_id: string; value: unknown }[];
	schema: { input: Record<string, unknown>; output: Record<string, unknown> };
	createdAt?: string;
	zdrComment?: string | null;
	modelId?: string;
	requestFormats?: string[] | null;
	pricing?: Record<string, unknown>;
	examples?: ModelExample[];
	banner?: ModelBanner | null;
	digest?: number | string;
	providerInfo: Map<string, ProviderInfo>;
}): ModelView {
	const capabilities = args.propertiesList
		.filter((p) => p.property_id in CAPABILITY_PROPERTIES && p.value === "true")
		.map((p) => CAPABILITY_PROPERTIES[p.property_id].label);

	return {
		id: args.id,
		name: args.name,
		slug: args.slug,
		shortName: args.name.split("/").at(-1) ?? args.name,
		displayName: args.displayName,
		...resolveAuthor(args.name, args.providerInfo),
		hosting: args.hosting,
		dataSource: args.dataSource,
		source: args.source,
		task: args.task,
		description: args.description,
		tags: args.tags,
		capabilities,
		beta: isTrue(args.properties.beta),
		createdAt: args.createdAt,
		properties: args.properties,
		propertiesList: args.propertiesList,
		modelId: args.modelId,
		requestFormats: args.requestFormats ?? null,
		pricing: args.pricing,
		examples: args.examples,
		banner: args.banner ?? null,
		schema: args.schema,
		zdrComment: args.zdrComment ?? null,
		digest: args.digest,
	};
}

/**
 * Catalog row → `ModelView`. Expands the flat fields + metadata into the
 * `properties` map/list (context_window, max_output_tokens, terms, info,
 * async_queue, zdr, then metadata flags) in a fixed order so badges/facets
 * work uniformly across both sources.
 */
export function catalogToResolved(
	entry: CatalogEntry,
	providerInfo: Map<string, ProviderInfo> = new Map(),
): ModelView {
	const model = entry.data as Record<string, any>;
	const properties: Record<string, unknown> = {};
	const propertiesList: { property_id: string; value: unknown }[] = [];
	const push = (property_id: string, value: unknown): void => {
		properties[property_id] = value;
		propertiesList.push({ property_id, value });
	};

	if (model.context_length != null)
		push("context_window", String(model.context_length));
	if (model.max_output_tokens != null)
		push("max_output_tokens", String(model.max_output_tokens));
	if (model.terms) push("terms", model.terms);
	if (model.external_info) push("info", model.external_info);
	if (model.supports_async) push("async_queue", "true");
	if (model.zdr === true) push("zdr", "true");

	const metadata = (model.metadata || {}) as Record<string, unknown>;
	if (metadata.lora) push("lora", "true");
	if (metadata.function_calling) push("function_calling", "true");
	if (metadata.beta) push("beta", "true");
	if (metadata.partner) push("partner", "true");
	if (metadata.realtime) push("realtime", "true");
	if (metadata.planned_deprecation_date)
		push("planned_deprecation_date", String(metadata.planned_deprecation_date));

	const schema = {
		input: (model.schema?.input ?? {}) as Record<string, unknown>,
		output: (model.schema?.output ?? {}) as Record<string, unknown>,
	};

	const view = buildView({
		id: entry.id,
		name: model.model_id,
		slug: model.model_id,
		displayName: model.name,
		dataSource: "catalog",
		source: 2,
		hosting: "proxied",
		task: model.task,
		description: model.description,
		tags: Array.isArray(model.tags) ? model.tags : [],
		properties,
		propertiesList,
		schema,
		createdAt:
			typeof model.created_at === "string" ? model.created_at : undefined,
		zdrComment: model.zdr_comment ?? null,
		modelId: model.model_id,
		requestFormats: (model.request_formats as string[] | undefined) ?? null,
		pricing: model.pricing,
		examples: (model.examples as ModelExample[] | undefined) ?? [],
		banner: (model.banner as ModelBanner | null | undefined) ?? null,
		digest: entry.digest,
		providerInfo,
	});

	return {
		...view,
		providers: resolveModelProviders(entry.data.model_providers, providerInfo),
	};
}

/** Legacy row → `ModelView`. Flattens the `properties[]` array into a map/list. */
export function legacyToResolved(
	entry: LegacyEntry,
	providerInfo: Map<string, ProviderInfo> = new Map(),
): ModelView {
	const d = entry.data as Record<string, any>;

	const properties: Record<string, unknown> = {};
	const propertiesList: { property_id: string; value: unknown }[] = [];
	for (const p of d.properties ?? []) {
		if (p.property_id === "zdr") continue;
		properties[p.property_id] = p.value;
		propertiesList.push({ property_id: p.property_id, value: p.value });
	}
	// All hosted Workers AI models support zero data retention.
	properties.zdr = "true";
	propertiesList.push({ property_id: "zdr", value: "true" });

	const schema = (d.schema ?? {}) as { input?: unknown; output?: unknown };

	return buildView({
		id: entry.id,
		name: d.name,
		slug: d.name,
		displayName: d.name.split("/").at(-1) ?? d.name,
		dataSource: "legacy",
		source: typeof d.source === "number" ? d.source : 1,
		hosting: "hosted",
		task: d.task.name,
		description: d.description,
		tags: Array.isArray(d.tags) ? d.tags : [],
		pricing: legacyPricing(properties.price),
		properties,
		propertiesList,
		schema: {
			input: (schema.input ?? {}) as Record<string, unknown>,
			output: (schema.output ?? {}) as Record<string, unknown>,
		},
		createdAt: typeof d.created_at === "string" ? d.created_at : undefined,
		digest: entry.digest,
		providerInfo,
	});
}

/**
 * Catalog models, plus the legacy models whose `name` is not shadowed by a
 * catalog `model_id`.
 */
async function loadModels(): Promise<{
	catalog: ModelView[];
	legacy: ModelView[];
}> {
	const [catalogModels, legacyModels, providers] = await Promise.all([
		getCollection("catalog-models"),
		getCollection("workers-ai-models"),
		getCollection("catalog-providers"),
	]);

	const providerInfo = indexProviderInfo(providers.map((entry) => entry.data));
	const catalogBySlug = new Map<string, ModelView>();
	for (const entry of catalogModels) {
		const resolved = catalogToResolved(entry, providerInfo);
		catalogBySlug.set(resolved.slug, resolved);
	}
	const catalog = [...catalogBySlug.values()];

	const legacy = legacyModels
		.filter((entry) => !catalogBySlug.has(entry.data.name))
		.map((entry) => legacyToResolved(entry, providerInfo));

	return { catalog, legacy };
}

/**
 * All models, catalog preferred over legacy. Catalog rows first, then legacy
 * rows whose `name` is not shadowed by a catalog `model_id`. Feeds `/ai/models`.
 */
export async function getResolvedModels(): Promise<ModelView[]> {
	const { catalog, legacy } = await loadModels();
	return [...catalog, ...legacy];
}

/**
 * Only legacy models (Cloudflare-hosted) not shadowed by a catalog `model_id`.
 * Feeds `/workers-ai/models`.
 */
export async function getLegacyModels(): Promise<ModelView[]> {
	return (await loadModels()).legacy;
}

/**
 * Every Cloudflare-hosted model: catalog `@cf/` models, then legacy models not
 * shadowed by a catalog `model_id`. Feeds the `/workers-ai/models` catalog,
 * short-slug routes, and Workers AI `llms.txt`.
 */
export async function getWorkersAiModels(): Promise<ModelView[]> {
	const { catalog, legacy } = await loadModels();
	return [
		...catalog.filter((model) => model.slug.startsWith("@cf/")),
		...legacy,
	];
}

/** Strip the heavy `schema` and `providers` data for the catalog index pages. */
export function toModelCardData(model: ModelView): ModelCardData {
	const { schema: _schema, providers: _providers, ...card } = model;
	return card;
}
