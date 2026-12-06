import { modelProviderPricingSchema } from "../../schemas/model-provider-pricing";
import { isProviderThreshold, rawProviderRateUnit } from "./model-providers";

/**
 * Read-only model pricing checks. Display prices, provider rates and hosted
 * Neuron prices have different semantics; never equate them implicitly.
 */
export interface PricingIssue {
	severity: "error" | "review";
	code: string;
	source: string;
	model?: string;
	detail: string;
	context?: string;
	suggestion?: string;
}

export type PricingCollection = "legacy" | "catalog";

export interface PricingRate {
	model: string;
	scope: "legacy" | "catalog" | "provider";
	provider?: string;
	tier?: string | null;
	key: string;
	unit: string;
	value: number;
	source: string;
}

export interface PricingData {
	models: string[];
	rates: PricingRate[];
	issues: PricingIssue[];
	providerRatesCompared: number;
	providerRatesSeen: number;
	thresholds: PricingRate[];
}

export interface ModelRecord {
	source: string;
	data: unknown;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const nonempty = (value: unknown): value is string =>
	typeof value === "string" && value.trim().length > 0;

export const isPrice = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value) && value >= 0;

/** Normalize notation, not billing dimensions (direction, tier, transport). */
export function normalizePricingUnit(unit: string): string {
	return unit
		.trim()
		.toLowerCase()
		.replace(/\s+/g, " ")
		.replace(/^per m /, "per 1m ")
		.replace(/\b512 by 512\b/g, "512x512");
}

/** A fractional value and the place value of its last written digit. */
interface Decimal {
	numerator: bigint;
	denominator: bigint;
	quantum: bigint;
}

interface Fraction {
	numerator: bigint;
	denominator: bigint;
}

interface Interval {
	low: Fraction;
	high: Fraction;
}

/** Preserve authored decimal precision, including trailing zeros and exponents. */
function decimal(value: string): Decimal | null {
	if (value.length > 100) return null;
	const match = /^(0|[1-9]\d*)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(value);
	if (!match) return null;
	const digits = match[2] ?? "";
	const power = Number(match[3] ?? 0) - digits.length;
	if (!Number.isInteger(power) || Math.abs(power) > 400) return null;
	const numerator = BigInt(match[1] + digits);
	return power < 0
		? { numerator, denominator: 10n ** BigInt(-power), quantum: 1n }
		: {
				numerator: numerator * 10n ** BigInt(power),
				denominator: 1n,
				quantum: 10n ** BigInt(power),
			};
}

const lessOrEqual = (a: Fraction, b: Fraction): boolean =>
	a.numerator * b.denominator <= b.numerator * a.denominator;

function roundedInterval(value: Decimal): Interval {
	// Treat an explicitly zero price as free, not an unknown rounded charge.
	if (value.numerator === 0n) {
		const zero = { numerator: 0n, denominator: 1n };
		return { low: zero, high: zero };
	}
	const low = 2n * value.numerator - value.quantum;
	return {
		low: {
			numerator: low > 0n ? low : 0n,
			denominator: 2n * value.denominator,
		},
		high: {
			numerator: 2n * value.numerator + value.quantum,
			denominator: 2n * value.denominator,
		},
	};
}

function multiply(
	value: Fraction,
	numerator: bigint,
	denominator: bigint,
): Fraction {
	return {
		numerator: value.numerator * numerator,
		denominator: value.denominator * denominator,
	};
}

function intervalsOverlap(a: Interval, b: Interval): boolean {
	return lessOrEqual(a.low, b.high) && lessOrEqual(b.low, a.high);
}

/** Convert the documented USD amount per 1,000 Neurons to USD per Neuron. */
function usdPerNeuron(usdPerThousand: string): Fraction | null {
	const rate = decimal(usdPerThousand);
	if (!rate || rate.numerator <= 0n) return null;
	return multiply(rate, 1n, 1000n);
}

/**
 * Test overlap of the two rounding intervals, not a fixed percentage tolerance.
 * null means a number could not be parsed, not that the comparison succeeded.
 */
export function compatibleNeuronPrice(
	usd: string,
	neurons: string,
	usdPerThousand = "0.011",
): boolean | null {
	const a = decimal(usd);
	const b = decimal(neurons);
	const conversion = usdPerNeuron(usdPerThousand);
	if (!a || !b || !conversion) return null;
	const range = roundedInterval(b);
	return intervalsOverlap(roundedInterval(a), {
		low: multiply(range.low, conversion.numerator, conversion.denominator),
		high: multiply(range.high, conversion.numerator, conversion.denominator),
	});
}

/** Show alternatives without choosing which of two contradictory prices is authoritative. */
export function suggestNeuronConversion(
	usd: string,
	neurons: string,
	base: string,
): string | undefined {
	const dollars = decimal(usd);
	const count = decimal(neurons);
	const conversion = usdPerNeuron(base);
	if (!dollars || !count || !conversion) return undefined;
	const rounded = (value: Fraction, places: number) => {
		const scale = 10n ** BigInt(places);
		const scaled =
			(2n * value.numerator * scale + value.denominator) /
			(2n * value.denominator);
		const digits = scaled.toString().padStart(places + 1, "0");
		return places
			? digits.slice(0, -places) + "." + digits.slice(-places)
			: digits;
	};
	const suggest = (
		value: Fraction,
		original: string,
		check: (candidate: string) => boolean | null,
	) => {
		for (
			let places = original.split(".")[1]?.length ?? 0;
			places <= 12;
			places++
		) {
			const candidate = rounded(value, places);
			if (check(candidate) === true) return candidate;
		}
		return null;
	};
	const expectedNeurons = suggest(
		multiply(dollars, conversion.denominator, conversion.numerator),
		neurons,
		(candidate) => compatibleNeuronPrice(usd, candidate, base),
	);
	const expectedUsd = suggest(
		multiply(count, conversion.numerator, conversion.denominator),
		usd,
		(candidate) => compatibleNeuronPrice(candidate, neurons, base),
	);
	const alternatives = [
		expectedNeurons === null
			? null
			: "If USD is authoritative: " + expectedNeurons + " Neurons.",
		expectedUsd === null
			? null
			: "If Neurons are authoritative: $" + expectedUsd + ".",
	].filter(Boolean);
	return alternatives.length
		? alternatives.join(" ") +
				" Confirm the intended billing rate before editing."
		: undefined;
}

/** Metadata and docs may each round to a different precision. */
export function compatibleDisplayedPrice(a: string, b: string): boolean | null {
	const left = decimal(a);
	const right = decimal(b);
	return left && right
		? intervalsOverlap(roundedInterval(left), roundedInterval(right))
		: null;
}

/** Same model, source family, provider, tier, rate key and unit. */
export function pricingRateIdentity(
	rate: Omit<PricingRate, "source" | "value">,
): string {
	return JSON.stringify([
		rate.scope,
		rate.model,
		rate.provider ?? null,
		rate.tier ?? null,
		rate.key,
		rate.unit,
	]);
}

type ReportIssue = (
	severity: PricingIssue["severity"],
	code: string,
	detail: string,
	context?: string,
) => void;
type AddRate = (
	scope: PricingRate["scope"],
	key: string,
	unit: string,
	value: unknown,
	provider?: string,
	tier?: string | null,
) => void;
type AddThreshold = (
	provider: string,
	tier: string | null,
	key: string,
	value: unknown,
) => void;
interface ModelCollector {
	issue: ReportIssue;
	add: AddRate;
	threshold: AddThreshold;
}

interface ProviderCoverage {
	seen: Set<string>;
	compared: Set<string>;
}

/** An ambiguous rate never participates in later comparisons. */
function rememberRate(
	rate: PricingRate,
	accepted: Map<string, PricingRate>,
	ambiguous: Set<string>,
	conflict: () => void,
) {
	const id = pricingRateIdentity(rate);
	if (ambiguous.has(id)) return;
	const previous = accepted.get(id);
	if (previous && previous.value !== rate.value) {
		conflict();
		accepted.delete(id);
		ambiguous.add(id);
	} else if (!previous) accepted.set(id, rate);
}

const tierContext = (provider: string, tier?: string | null) =>
	JSON.stringify([provider, tier ?? null]);

function collectLegacyPricing(
	data: Record<string, unknown>,
	{ issue, add }: ModelCollector,
) {
	if (!Array.isArray(data.properties)) {
		issue("error", "invalid-properties", "Expected a model properties array.");
		return;
	}
	const properties = data.properties.filter(
		(p) => isRecord(p) && p.property_id === "price",
	);
	if (properties.length === 0) {
		issue("review", "missing-pricing", "No legacy price property.");
		return;
	}
	if (properties.length !== 1 || !Array.isArray(properties[0].value)) {
		issue(
			"error",
			"invalid-pricing",
			"Expected exactly one price property containing an array.",
		);
		return;
	}
	if (properties[0].value.length === 0) {
		issue("review", "missing-pricing", "Empty legacy price array.");
	}
	for (const p of properties[0].value) {
		if (!isRecord(p) || !nonempty(p.unit)) {
			issue("error", "invalid-rate", "Missing legacy price unit.");
			continue;
		}
		if (p.currency !== "USD") {
			issue(
				"review",
				"unsupported-currency",
				"Legacy price is not explicitly denominated in USD.",
			);
			continue;
		}
		const unit = normalizePricingUnit(p.unit);
		add("legacy", unit, unit, p.price);
	}
}

/** Raw-only providers and structured providers share the same threshold rules. */
function collectRawProviderRates(
	values: Record<string, unknown>,
	provider: string,
	tier: string | null,
	collector: ModelCollector,
	represented?: Set<string>,
) {
	const { issue, add, threshold } = collector;
	const context = tierContext(provider, tier);
	for (const [key, value] of Object.entries(values)) {
		if (isProviderThreshold(key)) {
			threshold(provider, tier, key, value);
			continue;
		}
		if (represented) {
			if (tier === null && isRecord(value)) {
				collectRawProviderRates(value, provider, key, collector, represented);
				continue;
			}
			if (represented.has(JSON.stringify([tier, key]))) continue;
			issue(
				"review",
				"unmatched-raw-provider-rate",
				"Raw provider rate has no structured counterpart: " + key + ".",
				context,
			);
		} else if (typeof value !== "number") {
			issue(
				"review",
				"unsupported-price-format",
				"Non-numeric provider price: " + key + ".",
				context,
			);
		}
		if (typeof value === "number")
			add(
				"provider",
				key,
				rawProviderRateUnit(key) ?? "raw:" + key,
				value,
				provider,
				tier,
			);
	}
}

function collectProviderPricing(
	candidate: unknown,
	model: string,
	coverage: ProviderCoverage,
	collector: ModelCollector,
) {
	const { issue, add, threshold } = collector;
	const context =
		isRecord(candidate) && nonempty(candidate.provider)
			? candidate.provider
			: undefined;
	const parsed = modelProviderPricingSchema.safeParse(candidate);
	if (!parsed.success) {
		issue(
			"error",
			"invalid-provider-schema",
			"Provider record does not match the catalog schema: " +
				parsed.error.issues
					.map((problem) => problem.path.join(".") + " (" + problem.code + ")")
					.join(", "),
			context,
		);
		return;
	}
	const entry = parsed.data;
	const provider = entry.provider;
	if (!nonempty(provider)) {
		issue("error", "invalid-provider", "Missing provider identity.", context);
		return;
	}
	const raw = entry.pricing ?? undefined;
	if (!entry.rates?.length) {
		if (raw && Object.keys(raw).length)
			collectRawProviderRates(raw, provider, null, collector);
		else
			issue(
				"review",
				"missing-provider-pricing",
				"Provider has no structured or raw prices.",
				context,
			);
		return;
	}
	const represented = new Set<string>();
	for (const group of entry.rates) {
		if (!(group.key === null || nonempty(group.key))) {
			issue("error", "invalid-rate-group", "Malformed provider tier.", context);
			continue;
		}
		const tier = group.key;
		const groupContext = tierContext(provider, tier);
		const tierRaw =
			tier === null ? raw : raw && isRecord(raw[tier]) ? raw[tier] : undefined;
		if (group.rates.length === 0)
			issue(
				"review",
				"missing-provider-pricing",
				"Empty provider rate group.",
				groupContext,
			);
		for (const rate of group.rates) {
			if (
				!nonempty(rate.key) ||
				!nonempty(rate.label) ||
				!(rate.unit === null || nonempty(rate.unit))
			) {
				issue(
					"error",
					"invalid-provider-rate",
					"Malformed provider rate key, label or unit.",
					groupContext,
				);
				continue;
			}
			represented.add(JSON.stringify([tier, rate.key]));
			if (isProviderThreshold(rate.key)) {
				threshold(provider, tier, rate.key, rate.value);
				issue(
					"review",
					"structured-threshold",
					"Token threshold is not a monetary rate: " + rate.key + ".",
					groupContext,
				);
				continue;
			}
			const identity = pricingRateIdentity({
				scope: "provider",
				model,
				provider,
				tier,
				key: rate.key,
				unit: rate.unit ?? rate.label,
			});
			if (isPrice(rate.value)) coverage.seen.add(identity);
			add(
				"provider",
				rate.key,
				rate.unit ?? rate.label,
				rate.value,
				provider,
				tier,
			);
			const expectedUnit = rawProviderRateUnit(rate.key);
			if (expectedUnit && rate.unit !== expectedUnit) {
				issue(
					"review",
					"provider-unit-mismatch",
					"Token rate does not declare the expected per-million unit: " +
						rate.key +
						".",
					groupContext,
				);
				continue;
			}
			const rawValue = tierRaw?.[rate.key];
			// Compare only the corresponding key in the same provider/tier.
			if (isPrice(rate.value) && isPrice(rawValue)) {
				coverage.compared.add(identity);
				if (rawValue !== rate.value)
					issue(
						"review",
						"provider-rate-drift",
						"Raw and structured provider rates differ for " +
							rate.key +
							": " +
							rawValue +
							" vs " +
							rate.value +
							" USD.",
						groupContext,
					);
			} else if (rawValue !== undefined && !isPrice(rawValue)) {
				issue(
					"error",
					"invalid-price",
					"Invalid raw provider price for " + rate.key + ".",
					groupContext,
				);
			} else {
				issue(
					"review",
					"unmatched-provider-rate",
					"No equivalent raw provider price for " + rate.key + ".",
					groupContext,
				);
			}
		}
	}
	// Missing structured counterparts must remain visible, including new raw keys.
	if (raw) collectRawProviderRates(raw, provider, null, collector, represented);
}

function collectCatalogPricing(
	data: Record<string, unknown>,
	model: string,
	coverage: ProviderCoverage,
	collector: ModelCollector,
) {
	const { issue, add } = collector;
	// Model display prices are a separate layer from provider-specific rates.
	// In particular, a top-level gateway price need not equal a provider price.
	if (!isRecord(data.pricing)) {
		issue("review", "missing-pricing", "No catalog display pricing object.");
	} else {
		if (Object.keys(data.pricing).length === 0)
			issue("review", "missing-pricing", "Empty catalog display pricing.");
		for (const [key, value] of Object.entries(data.pricing)) {
			if (typeof value !== "number") {
				issue(
					"review",
					"unsupported-price-format",
					"Non-numeric catalog price: " + key + ".",
				);
				continue;
			}
			add("catalog", key, key, value);
		}
	}

	if (data.model_providers == null) {
		issue("review", "missing-providers", "No provider records.");
		return;
	}
	if (!Array.isArray(data.model_providers)) {
		issue("error", "invalid-providers", "Expected a provider array.");
		return;
	}
	if (data.model_providers.length === 0) {
		issue("review", "missing-providers", "Empty provider array.");
	}
	for (const candidate of data.model_providers)
		collectProviderPricing(candidate, model, coverage, collector);
}

/** Validate the existing legacy and unified catalog JSON shapes. */
export function collectModelPricing(
	records: ModelRecord[],
	collection: PricingCollection,
): PricingData {
	const result: PricingData = {
		models: [],
		rates: [],
		issues: [],
		providerRatesCompared: 0,
		providerRatesSeen: 0,
		thresholds: [],
	};
	const models = new Set<string>();
	const coverage: ProviderCoverage = { seen: new Set(), compared: new Set() };
	const rates = new Map<string, PricingRate>();
	const ambiguous = new Set<string>();
	const thresholds = new Map<string, PricingRate>();
	const ambiguousThresholds = new Set<string>();
	for (const { source, data } of records) {
		const model = isRecord(data)
			? data[collection === "legacy" ? "name" : "model_id"]
			: undefined;
		const issue: ReportIssue = (severity, code, detail, context) => {
			result.issues.push({
				severity,
				code,
				source,
				model: nonempty(model) ? model : undefined,
				detail,
				context,
			});
		};
		if (!isRecord(data) || !nonempty(model)) {
			issue("error", "invalid-model", "Missing model identity.");
			continue;
		}
		if (models.has(model)) {
			issue(
				"error",
				"duplicate-model",
				"Model identity is repeated in this collection.",
			);
			continue;
		}
		models.add(model);
		result.models.push(model);
		const add: AddRate = (scope, key, unit, value, provider, tier) => {
			const context =
				provider === undefined ? undefined : tierContext(provider, tier);
			if (!isPrice(value)) {
				issue(
					"error",
					"invalid-price",
					"Expected a finite nonnegative USD rate for " +
						key +
						" (" +
						(typeof value === "number" ? String(value) : typeof value) +
						").",
					context,
				);
				return;
			}
			rememberRate(
				{ scope, model, key, unit, value, provider, tier, source },
				rates,
				ambiguous,
				() =>
					issue(
						"review",
						"ambiguous-rate",
						"Conflicting rates share the same identity: " + key + ".",
						context,
					),
			);
		};
		const threshold: AddThreshold = (provider, tier, key, value) => {
			const context = tierContext(provider, tier);
			if (!isPrice(value) || !Number.isSafeInteger(value)) {
				issue(
					"error",
					"invalid-threshold",
					"Invalid token threshold: " +
						key +
						" (" +
						(typeof value === "number" ? String(value) : typeof value) +
						").",
					context,
				);
				return;
			}
			rememberRate(
				{
					scope: "provider",
					model,
					provider,
					tier,
					key,
					unit: "tokens",
					value,
					source,
				},
				thresholds,
				ambiguousThresholds,
				() =>
					issue(
						"review",
						"ambiguous-threshold",
						"Conflicting token thresholds for " + key + ".",
						context,
					),
			);
		};
		const collector = { issue, add, threshold };
		if (collection === "legacy") collectLegacyPricing(data, collector);
		else collectCatalogPricing(data, model, coverage, collector);
	}
	result.rates = [...rates.values()];
	result.providerRatesSeen = coverage.seen.size;
	// Count each identity once, excluding rates rejected as ambiguous.
	result.providerRatesCompared = [...coverage.compared].filter((id) =>
		rates.has(id),
	).length;
	result.thresholds = [...thresholds.values()];
	return result;
}

/** Compare read-only API exports to their own local collection, never across providers. */
export function comparePricingSnapshots(
	local: PricingData,
	remote: PricingData,
): {
	compared: number;
	issues: PricingIssue[];
} {
	const issues: PricingIssue[] = [];
	const remoteRates = new Map(
		remote.rates.map((rate) => [pricingRateIdentity(rate), rate]),
	);
	const localRates = new Map(
		local.rates.map((rate) => [pricingRateIdentity(rate), rate]),
	);
	const remoteModels = new Set(remote.models);
	const localModels = new Set(local.models);
	let compared = 0;
	for (const model of localModels) {
		if (!remoteModels.has(model))
			issues.push({
				severity: "review",
				code: "snapshot-model-missing",
				source: "api-snapshot",
				model,
				detail: "Local model absent from API snapshot.",
			});
	}
	for (const model of remoteModels) {
		if (!localModels.has(model))
			issues.push({
				severity: "review",
				code: "snapshot-model-new",
				source: "api-snapshot",
				model,
				detail: "API model absent from local collection.",
			});
	}
	for (const [id, rate] of localRates) {
		if (!remoteModels.has(rate.model)) continue;
		const observed = remoteRates.get(id);
		if (!observed) {
			issues.push({
				severity: "review",
				code: "snapshot-rate-missing",
				source: rate.source,
				model: rate.model,
				detail: "No equivalent rate in API snapshot: " + rate.key + ".",
			});
			continue;
		}
		compared++;
		if (observed.value !== rate.value)
			issues.push({
				severity: "review",
				code: "snapshot-rate-drift",
				source: rate.source,
				model: rate.model,
				detail:
					"Local and API rates differ for " +
					rate.key +
					": " +
					rate.value +
					" vs " +
					observed.value +
					" USD.",
			});
	}
	for (const [id, rate] of remoteRates) {
		if (localModels.has(rate.model) && !localRates.has(id))
			issues.push({
				severity: "review",
				code: "snapshot-rate-new",
				source: rate.source,
				model: rate.model,
				detail: "API rate has no local counterpart: " + rate.key + ".",
			});
	}
	return { compared, issues };
}

/**
 * Compare an exact, human-reviewed metered Neuron amount per quantity of the
 * documented billing unit. This is a usage check, not an invoice audit.
 */
export function compatibleMeteredPrice(
	usd: string,
	neurons: number,
	quantity: number,
	usdPerThousand = "0.011",
): boolean | null {
	const price = decimal(usd);
	const usage = isPrice(neurons) ? decimal(String(neurons)) : null;
	const units =
		isPrice(quantity) && quantity > 0 ? decimal(String(quantity)) : null;
	const conversion = usdPerNeuron(usdPerThousand);
	if (!price || !usage || !units || units.numerator === 0n || !conversion)
		return null;
	const observed = multiply(
		usage,
		conversion.numerator * units.denominator,
		conversion.denominator * units.numerator,
	);
	const range = roundedInterval(price);
	return lessOrEqual(range.low, observed) && lessOrEqual(observed, range.high);
}
