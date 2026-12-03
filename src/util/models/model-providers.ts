/**
 * Provider data for catalog models: resolves `model_providers` against the
 * provider catalog, lays out the Providers table, and finds the Workers AI
 * models that the catalog also serves under a different ID.
 */
import { modelCurrencyFormatter } from "./model-format";
import type {
	ModelProvider,
	ModelView,
	ProviderRateGroup,
} from "./model-types";

/**
 * When `true`, the `/ai/models` catalog list and `llms.txt` hide each Workers
 * AI model that has a catalog twin (refer to `findCatalogTwin`). The hidden
 * model's pages still build. Remove this flag when every Workers AI model is
 * in the catalog.
 */
export const HIDE_CATALOG_TWINS = true;

/**
 * Legacy `@cf/` names mapped to the catalog `model_id` that Workers AI serves
 * for them. Add an entry only when the heuristic in `findCatalogTwin` does not
 * match.
 */
export const CATALOG_TWIN_OVERRIDES: Record<string, string> = {};

export interface ModelProviderEntry {
	provider: string;
	pricing?: Record<string, unknown> | null;
	rates?: ProviderRateGroup[] | null;
}

/** Labels for the `pricing` keys that `TOKEN_COLUMNS` shows. */
const PRICING_KEY_LABELS: Record<string, string> = {
	input_tokens: "Input",
	input_cached_tokens: "Cached input",
	input_cache_creation_tokens: "Cache write",
	output_tokens: "Output",
};

/**
 * Builds one untiered rate group from raw `pricing`. The API sends `rates`
 * only when the provider has a pricing schema; Workers AI, for example, sends
 * `pricing` with `rates: []`. Keys ending in `_tokens` are per 1M tokens.
 * Nested tiers and `*_threshold_tokens` values are not prices, so they are
 * skipped.
 */
function ratesFromPricing(
	pricing: Record<string, unknown> | null | undefined,
): ProviderRateGroup[] {
	const rates = Object.entries(pricing ?? {}).flatMap(([key, value]) => {
		if (
			typeof value !== "number" ||
			!Number.isFinite(value) ||
			value < 0 ||
			key.endsWith("_threshold_tokens")
		) {
			return [];
		}
		const label =
			PRICING_KEY_LABELS[key] ??
			key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
		const unit = key.endsWith("_tokens") ? "per_1m_tokens" : null;
		return [{ key, label, unit, value }];
	});
	return rates.length > 0
		? [{ key: null, label: null, description: null, rates }]
		: [];
}

export interface ProviderInfo {
	id: string;
	name: string;
	aliases: string[];
	website_url?: string | null;
	icons?: { brand?: string | null; brand_dark?: string | null } | null;
}

const isHttpUrl = (value: unknown): value is string =>
	typeof value === "string" && /^https?:\/\//i.test(value);

/** Indexes the provider catalog by ID and alias, in lowercase. */
export function indexProviderInfo(
	providers: ProviderInfo[],
): Map<string, ProviderInfo> {
	const index = new Map<string, ProviderInfo>();
	for (const provider of providers) {
		for (const key of [provider.id, ...provider.aliases]) {
			index.set(key.toLowerCase(), provider);
		}
	}
	return index;
}

/**
 * Resolves `model_providers` in routing order. The API can list the same
 * provider more than once with the same rates, so the duplicates are removed.
 * A provider that is not in the catalog shows its ID as its name.
 */
export function resolveModelProviders(
	entries: ModelProviderEntry[] | null | undefined,
	info: Map<string, ProviderInfo>,
): ModelProvider[] {
	const seen = new Set<string>();
	const providers: ModelProvider[] = [];
	for (const entry of entries ?? []) {
		const schemaGroups = (entry.rates ?? []).filter(
			(group) => group.rates.length > 0,
		);
		const rateGroups =
			schemaGroups.length > 0 ? schemaGroups : ratesFromPricing(entry.pricing);
		const signature = `${entry.provider}\n${JSON.stringify(rateGroups)}`;
		if (seen.has(signature)) continue;
		seen.add(signature);

		const match = info.get(entry.provider.toLowerCase());
		const light = match?.icons?.brand;
		const dark = match?.icons?.brand_dark ?? light;
		providers.push({
			id: entry.provider,
			name: match?.name ?? entry.provider,
			websiteUrl: isHttpUrl(match?.website_url) ? match.website_url : null,
			icon: isHttpUrl(light) && isHttpUrl(dark) ? { light, dark } : null,
			rateGroups,
		});
	}
	return providers;
}

/** Untiered per-token rates that get their own column, in column order. */
const TOKEN_COLUMNS = [
	{ key: "input_tokens", label: "Input" },
	{ key: "input_cached_tokens", label: "Cached input" },
	{ key: "input_cache_creation_tokens", label: "Cache write" },
	{ key: "output_tokens", label: "Output" },
] as const;

const TIER_PATTERN = /^(under|over)_(\d+)([km]?)$/i;

/** `under_512k` → `Up to 512K tokens`. Other keys use the API label. */
function tierLabel(group: ProviderRateGroup): string | null {
	if (group.key === null) return null;
	const tier = TIER_PATTERN.exec(group.key);
	if (!tier) return group.label ?? group.key;
	const size = `${tier[2]}${tier[3].toUpperCase()}`;
	return tier[1].toLowerCase() === "under"
		? `Up to ${size} tokens`
		: `Over ${size} tokens`;
}

function formatRate(value: number, unit: string | null): string {
	const price = modelCurrencyFormatter.format(value);
	return unit === "per_1m_tokens" ? `${price} per 1M tokens` : price;
}

export interface ProviderTableRow {
	provider: ModelProvider;
	/** Formatted price per token column key. A missing key has no rate. */
	tokens: Record<string, string>;
	/** Rates that do not fit a token column, with the tier in the label. */
	other: { label: string; price: string }[];
}

export interface ProviderTable {
	/** Token columns that at least one provider has a rate for. Prices are per 1M tokens. */
	columns: { key: string; label: string }[];
	rows: ProviderTableRow[];
	hasOther: boolean;
	/** `true` when at least one provider has a rate. */
	hasPrices: boolean;
}

/**
 * Lays out the Providers table. Untiered input, cached input, cache write, and
 * output token rates get their own columns. Every other rate, including all
 * tiered rates, goes in one list per provider, so the table shows every price.
 */
export function buildProviderTable(providers: ModelProvider[]): ProviderTable {
	const used = new Set<string>();
	const rows = providers.map((provider): ProviderTableRow => {
		const tokens: Record<string, string> = {};
		const other: ProviderTableRow["other"] = [];
		for (const group of provider.rateGroups) {
			const tier = tierLabel(group);
			for (const rate of group.rates) {
				const column =
					tier === null && rate.unit === "per_1m_tokens"
						? TOKEN_COLUMNS.find((c) => c.key === rate.key)
						: undefined;
				if (column) {
					tokens[column.key] = modelCurrencyFormatter.format(rate.value);
					used.add(column.key);
				} else {
					other.push({
						label: tier ? `${tier}: ${rate.label}` : rate.label,
						price: formatRate(rate.value, rate.unit),
					});
				}
			}
		}
		return { provider, tokens, other };
	});

	return {
		columns: TOKEN_COLUMNS.filter((c) => used.has(c.key)).map((c) => ({
			key: c.key,
			label: c.label,
		})),
		rows,
		hasOther: rows.some((row) => row.other.length > 0),
		hasPrices: providers.some((p) =>
			p.rateGroups.some((g) => g.rates.length > 0),
		),
	};
}

/**
 * Finds the catalog model that Workers AI serves for a legacy `@cf/` model.
 * The catalog does not expose the `@cf/` name, so this matches a catalog model
 * that lists the `workers-ai` provider and has the same last path segment
 * (`@cf/zai-org/glm-5.3` and `z-ai/glm-5.3`). An ambiguous match returns
 * `undefined`. `CATALOG_TWIN_OVERRIDES` wins over the heuristic.
 */
export function findCatalogTwin<
	T extends Pick<ModelView, "name" | "shortName" | "providers">,
>(legacyName: string, catalog: T[]): T | undefined {
	const override = CATALOG_TWIN_OVERRIDES[legacyName];
	if (override) return catalog.find((model) => model.name === override);

	const shortName = legacyName.split("/").at(-1);
	const matches = catalog.filter(
		(model) =>
			model.shortName === shortName &&
			model.providers?.some((provider) => provider.id === "workers-ai"),
	);
	return matches.length === 1 ? matches[0] : undefined;
}

/** Models to show in catalog lists. Refer to `HIDE_CATALOG_TWINS`. */
export function listedModels<T extends Pick<ModelView, "catalogTwin">>(
	models: T[],
): T[] {
	return HIDE_CATALOG_TWINS
		? models.filter((model) => !model.catalogTwin)
		: models;
}
