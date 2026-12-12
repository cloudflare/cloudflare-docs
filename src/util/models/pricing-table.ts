import {
	compatibleDisplayedPrice,
	compatibleMeteredPrice,
	compatibleNeuronPrice,
	isPrice,
	isRecord,
	normalizePricingUnit,
	suggestNeuronConversion,
	type PricingData,
	type PricingIssue,
} from "./pricing-validation";
import type { ModelPromotion } from "./model-promotions";

export interface DocumentedRate {
	model: string;
	unit: string;
	usd: string;
	neurons: string;
	source: string;
	from?: number;
	until?: number;
}

export interface PricingTableResult {
	neuronUsdPer1000: string | null;
	rows: number;
	rates: DocumentedRate[];
	issues: PricingIssue[];
	compared: number;
	metadataCompared: number;
	activeDocumentedRates: number;
	rowsWithRates: number;
	legacyRatesWithoutDocumentedMatch: number;
}

// A numeric token is checked independently of the unit and bounded before
// applying the regular expression. Do not backtrack through arbitrary prose.
const NUMBER = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;
const isAmount = (value: string) => value.length <= 100 && NUMBER.test(value);

type AmountAndUnit = { amount: string; unit: string };
function firstWord(text: string): [string, string] {
	const end = text.search(/\s/);
	return end === -1
		? [text, ""]
		: [text.slice(0, end), text.slice(end).trimStart()];
}

function parseRate(
	text: string,
	kind: "usd" | "neurons",
): AmountAndUnit | null {
	if (kind === "usd" && !text.startsWith("$")) return null;
	const [amount, remainder] = firstWord(kind === "usd" ? text.slice(1) : text);
	if (!isAmount(amount)) return null;
	if (kind === "usd") return remainder ? { amount, unit: remainder } : null;
	const [label, unit] = firstWord(remainder);
	return label.toLowerCase() === "neurons" && unit ? { amount, unit } : null;
}

function splitSuffix(text: string, marker: string): [string, string] | null {
	const start = text.lastIndexOf(marker);
	if (start < 1 || !text.endsWith(")")) return null;
	return [
		text.slice(0, start).trimEnd(),
		text.slice(start + marker.length, -1),
	];
}

const stripSeparators = (value: string) => value.replaceAll(",", "");
const splitRates = (cell: string) =>
	cell
		.split(/<br\s*\/?>/i)
		.map((part) => part.trim())
		.filter(Boolean);

const columns = (line: string) =>
	line
		.trim()
		.slice(1, -1)
		.split("|")
		.map((cell) => cell.trim());

/** Preserve source line numbers while excluding fenced Markdown examples. */
function pricingLines(content: string): string[] {
	let fence: string | null = null;
	return content.split(/\r?\n/).map((text) => {
		const line = text.trim();
		const marker = /^(?:`{3,}|~{3,})/.exec(line)?.[0];
		if (fence) {
			if (
				marker &&
				marker[0] === fence[0] &&
				marker.length >= fence.length &&
				!line.slice(marker.length).trim()
			)
				fence = null;
			return "";
		}
		if (!marker) return line;
		fence = marker;
		return "";
	});
}

type RowIssue = (
	severity: PricingIssue["severity"],
	code: string,
	detail: string,
	model?: string,
	suggestion?: string,
) => void;
type AddRate = (
	usd: string,
	neurons: string,
	unit: string,
	from?: number,
	until?: number,
) => void;

/** Parse the existing explicit promotion notation without scanning arbitrary prose. */
function addPromotionRates(
	cells: string[],
	model: string,
	transport: string,
	promotions: Record<string, ModelPromotion>,
	issue: RowIssue,
	add: AddRate,
): boolean {
	const usd = parseRate(cells[1], "usd");
	const neurons = parseRate(cells[2], "neurons");
	const promo = usd && splitSuffix(usd.unit, " (promo until ");
	const next = neurons && splitSuffix(neurons.unit, " (then ");
	if (!promo && !next) return false;
	const separator = promo?.[1].lastIndexOf("; then $") ?? -1;
	const date =
		promo && separator !== -1
			? Date.parse(promo[1].slice(0, separator) + " UTC")
			: Number.NaN;
	const standardUsd =
		promo && separator !== -1
			? promo[1].slice(separator + "; then $".length)
			: "";
	if (
		!usd ||
		!neurons ||
		!promo ||
		!next ||
		!Number.isFinite(date) ||
		!isAmount(standardUsd) ||
		!isAmount(next[1]) ||
		normalizePricingUnit(promo[0]) !== normalizePricingUnit(next[0])
	) {
		issue(
			"review",
			"unsupported-promotion",
			"Cannot establish equivalent promotional and standard rates.",
			model,
		);
		return true;
	}
	const unit = normalizePricingUnit(promo[0]) + transport;
	add(usd.amount, neurons.amount, unit, undefined, date);
	add(standardUsd, next[1], unit, date);
	const promotion = promotions[model];
	if (
		!promotion ||
		Date.parse(promotion.endsAt) !== date ||
		normalizePricingUnit(promotion.unit) !== unit ||
		compatibleDisplayedPrice(
			stripSeparators(usd.amount),
			String(promotion.promoPrice),
		) !== true ||
		compatibleDisplayedPrice(
			stripSeparators(standardUsd),
			String(promotion.standardPrice),
		) !== true
	) {
		issue(
			"review",
			"promotion-drift",
			"Documentation promotion differs from the model promotion configuration.",
			model,
		);
	}
	return true;
}

/** Match columns by equivalent billing units, never by the order of cells. */
function addStandardRates(
	cells: string[],
	model: string,
	transport: string,
	issue: RowIssue,
	add: AddRate,
) {
	const usdRates = splitRates(cells[1]);
	const neuronRates = splitRates(cells[2]);
	if (!usdRates.length || usdRates.length !== neuronRates.length) {
		issue(
			"review",
			"unmatched-table-rates",
			"The two pricing columns have different rate counts.",
			model,
		);
		return;
	}
	const neuronByUnit = new Map<string, string>();
	let unsupported = false;
	for (const text of neuronRates) {
		const match = parseRate(text, "neurons");
		if (!match || /\b(?:then|promo until)\b/i.test(match.unit)) {
			unsupported = true;
			continue;
		}
		const unit = normalizePricingUnit(match.unit) + transport;
		if (neuronByUnit.has(unit)) {
			issue(
				"error",
				"duplicate-neuron-unit",
				"Duplicate Neuron unit: " + unit + ".",
				model,
			);
			unsupported = true;
		}
		neuronByUnit.set(unit, match.amount);
	}
	if (unsupported) {
		issue(
			"review",
			"unsupported-table-rate",
			"Unsupported or ambiguous Neuron price format.",
			model,
		);
		return;
	}
	const usdUnits = new Set<string>();
	for (const text of usdRates) {
		const match = parseRate(text, "usd");
		if (!match || /\b(?:then|promo until)\b/i.test(match.unit)) {
			issue(
				"review",
				"unsupported-table-rate",
				"Unsupported USD price format.",
				model,
			);
			continue;
		}
		const unit = normalizePricingUnit(match.unit) + transport;
		if (usdUnits.has(unit)) {
			issue(
				"error",
				"duplicate-usd-unit",
				"Duplicate USD unit: " + unit + ".",
				model,
			);
			continue;
		}
		usdUnits.add(unit);
		const neurons = neuronByUnit.get(unit);
		if (neurons === undefined) {
			issue(
				"review",
				"unmatched-table-unit",
				"No equivalent Neuron unit for " + unit + ".",
				model,
			);
			continue;
		}
		add(match.amount, neurons, unit);
		neuronByUnit.delete(unit);
	}
	for (const unit of neuronByUnit.keys())
		issue(
			"review",
			"unmatched-table-unit",
			"No equivalent USD unit for " + unit + ".",
			model,
		);
}

/** Parse only the recognized three-column Workers AI pricing tables. */
export function validatePricingTable(
	content: string,
	legacy: PricingData,
	promotions: Record<string, ModelPromotion>,
	now: Date,
): PricingTableResult {
	// Read the explicitly documented base conversion. A missing or conflicting
	// base rate must not produce a misleading arithmetic verdict for all models.
	const lines = pricingLines(content);
	const baseRates = [
		...lines
			.join("\n")
			.matchAll(
				/\$(\d{1,100}(?:\.\d{1,100})?)[ \t]*(?:per|\/)[ \t]*1,?000[ \t]+neurons\b/gi,
			),
	].map((match) => match[1]);
	const base =
		baseRates.length &&
		Number.isFinite(Number(baseRates[0])) &&
		Number(baseRates[0]) > 0 &&
		baseRates.every((rate) => Number(rate) === Number(baseRates[0]))
			? baseRates[0]
			: null;
	const result: PricingTableResult = {
		neuronUsdPer1000: base,
		rows: 0,
		rates: [],
		issues: [],
		compared: 0,
		metadataCompared: 0,
		activeDocumentedRates: 0,
		rowsWithRates: 0,
		legacyRatesWithoutDocumentedMatch: 0,
	};
	if (!base)
		result.issues.push({
			severity: "error",
			code: "invalid-neuron-base-rate",
			source: "workers-ai/platform/pricing.mdx",
			detail: "Missing or conflicting USD price per 1,000 Neurons.",
		});

	const activeRates = new Map<string, DocumentedRate>();
	const ambiguous = new Set<string>();
	const seen = new Set<string>();
	let table = false;
	let header = false;
	let tables = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].trim();
		const source = "workers-ai/platform/pricing.mdx:" + (i + 1);
		const issue = (
			severity: PricingIssue["severity"],
			code: string,
			detail: string,
			model?: string,
			suggestion?: string,
		) =>
			result.issues.push({
				severity,
				code,
				source,
				model,
				detail,
				suggestion,
				context:
					severity === "error" && !model
						? line.replace(/\s+/g, " ")
						: undefined,
			});
		if (!line.startsWith("|") || !line.endsWith("|")) {
			if (header)
				issue("error", "invalid-table", "Pricing table has no separator.");
			if (table && line.startsWith("|"))
				issue("error", "invalid-table-row", "Incomplete pricing table row.");
			table = false;
			header = false;
			continue;
		}
		const cells = columns(line);
		if (
			cells.length === 3 &&
			cells[0] === "Model" &&
			cells[1] === "Price in Tokens" &&
			cells[2] === "Price in Neurons"
		) {
			table = false;
			header = true;
			tables++;
			continue;
		}
		if (header) {
			table =
				cells.length === 3 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
			header = false;
			if (!table)
				issue("error", "invalid-table", "Invalid pricing table separator.");
			continue;
		}
		if (!table) {
			if (/^\|[\s`]*@cf\//.test(line))
				issue(
					"review",
					"unrecognized-pricing-table",
					"Hosted model row outside a recognized pricing table.",
				);
			continue;
		}
		result.rows++;
		if (cells.length !== 3) {
			issue(
				"error",
				"invalid-table-row",
				"Expected three pricing table cells.",
			);
			continue;
		}
		const modelMatch = /^`?(@cf\/[^()\s`]+)`?(?:\s+\((WebSocket)\))?$/i.exec(
			cells[0],
		);
		if (!modelMatch) {
			issue(
				"review",
				"unsupported-model-label",
				"Unsupported model label in pricing table.",
			);
			continue;
		}
		const model = modelMatch[1];
		const transport = modelMatch[2] ? " (websocket)" : "";
		const add = (
			usd: string,
			neurons: string,
			unit: string,
			from?: number,
			until?: number,
		) => {
			const rate = {
				model,
				unit,
				usd: stripSeparators(usd),
				neurons: stripSeparators(neurons),
				source,
				from,
				until,
			};
			const id = JSON.stringify([model, unit, from ?? null, until ?? null]);
			if (seen.has(id)) {
				issue(
					"error",
					"duplicate-documented-rate",
					"Duplicate documented rate for " + unit + ".",
					model,
				);
			}
			seen.add(id);
			result.rates.push(rate);
			const compatible = base
				? compatibleNeuronPrice(rate.usd, rate.neurons, base)
				: null;
			if (base && compatible === null)
				issue("error", "invalid-amount", "Unsupported numeric price.", model);
			else if (compatible !== null) {
				result.compared++;
				if (!compatible)
					issue(
						"error",
						"neuron-conversion",
						"$" +
							rate.usd +
							" does not match " +
							rate.neurons +
							" Neurons for " +
							unit +
							" at $" +
							base +
							"/1,000 Neurons.",
						model,
						suggestNeuronConversion(rate.usd, rate.neurons, base!),
					);
			}
			if (
				(from === undefined || now.getTime() >= from) &&
				(until === undefined || now.getTime() < until)
			) {
				const activeId = JSON.stringify([model, unit]);
				if (activeRates.has(activeId) || ambiguous.has(activeId)) {
					issue(
						"review",
						"ambiguous-documented-rate",
						"More than one effective price for " + unit + ".",
						model,
					);
					activeRates.delete(activeId);
					ambiguous.add(activeId);
				} else activeRates.set(activeId, rate);
			}
		};

		if (addPromotionRates(cells, model, transport, promotions, issue, add))
			continue;
		addStandardRates(cells, model, transport, issue, add);
	}
	if (header)
		result.issues.push({
			severity: "error",
			code: "invalid-table",
			source: "workers-ai/platform/pricing.mdx",
			detail: "Pricing table has no separator.",
		});
	if (tables === 0 || result.rows === 0)
		result.issues.push({
			severity: "error",
			code: "no-pricing-rows",
			source: "workers-ai/platform/pricing.mdx",
			detail: "No recognized model pricing rows.",
		});

	compareDocumentedMetadata(result, legacy, activeRates, promotions, now);
	return result;
}

/** Compare only unambiguous active prices against equivalent legacy metadata. */
function compareDocumentedMetadata(
	result: PricingTableResult,
	legacy: PricingData,
	activeRates: Map<string, DocumentedRate>,
	promotions: Record<string, ModelPromotion>,
	now: Date,
) {
	const metadata = new Map(
		legacy.rates
			.filter((rate) => rate.scope === "legacy")
			.map((rate) => [JSON.stringify([rate.model, rate.unit]), rate]),
	);
	result.activeDocumentedRates = activeRates.size;
	result.rowsWithRates = new Set(result.rates.map((rate) => rate.source)).size;
	for (const [id, rate] of metadata) {
		if (activeRates.has(id)) continue;
		result.legacyRatesWithoutDocumentedMatch++;
		result.issues.push({
			severity: "review",
			code: "metadata-without-documented-rate",
			source: rate.source,
			model: rate.model,
			detail: "No equivalent active pricing table rate for " + rate.unit + ".",
		});
	}

	for (const [id, rate] of activeRates) {
		const stored = metadata.get(id);
		if (!stored) {
			result.issues.push({
				severity: "review",
				code: "unmatched-metadata",
				source: rate.source,
				model: rate.model,
				detail: "No equivalent legacy USD rate for " + rate.unit + ".",
			});
			continue;
		}
		const promotion = promotions[rate.model];
		// The resolver deliberately overrides the base price during an active
		// promotion. Compare what the model page actually displays, not the
		// underlying standard rate in that case.
		const effective =
			promotion &&
			now.getTime() < Date.parse(promotion.endsAt) &&
			normalizePricingUnit(promotion.unit) === rate.unit &&
			isPrice(promotion.promoPrice)
				? promotion.promoPrice
				: stored.value;
		result.metadataCompared++;
		if (compatibleDisplayedPrice(rate.usd, String(effective)) !== true)
			result.issues.push({
				severity: "review",
				code: "metadata-drift",
				source: rate.source,
				model: rate.model,
				detail:
					"Effective documented price $" +
					rate.usd +
					" differs from model-page price $" +
					effective +
					" for " +
					rate.unit +
					".",
			});
	}
	for (const [model, promotion] of Object.entries(promotions)) {
		const source = "model-promotions.ts";
		const report = (
			severity: PricingIssue["severity"],
			code: string,
			detail: string,
		) => result.issues.push({ severity, code, source, model, detail });
		const end = Date.parse(promotion.endsAt);
		if (
			!Number.isFinite(end) ||
			!isPrice(promotion.promoPrice) ||
			!isPrice(promotion.standardPrice) ||
			promotion.promoPrice >= promotion.standardPrice ||
			!promotion.unit.trim()
		) {
			report(
				"error",
				"invalid-promotion",
				"Promotion requires a valid end, unit and lower promotional price.",
			);
			continue;
		}
		const unit = normalizePricingUnit(promotion.unit);
		const stored = metadata.get(JSON.stringify([model, unit]));
		if (
			now.getTime() >= end &&
			stored &&
			compatibleDisplayedPrice(
				String(promotion.standardPrice),
				String(stored.value),
			) !== true
		)
			report(
				"review",
				"expired-promotion-drift",
				"Expired promotion standard price differs from the current metadata.",
			);
		else if (!stored)
			report(
				"review",
				"unmatched-promotion",
				"Promotion has no equivalent legacy rate.",
			);
	}
}

/** Runtime evidence is supplied and approved by a human; no inference is run. */
export function validateMeteringEvidence(
	evidence: unknown,
	rates: DocumentedRate[],
	neuronUsdPer1000: string | null,
): {
	compared: number;
	issues: PricingIssue[];
} {
	const issues: PricingIssue[] = [];
	let compared = 0;
	if (!neuronUsdPer1000)
		return {
			compared,
			issues: [
				{
					severity: "review",
					code: "unverified-metering-conversion",
					source: "runtime-evidence",
					detail: "No verified documented Neuron conversion rate.",
				},
			],
		};
	if (!Array.isArray(evidence) || evidence.length === 0)
		return {
			compared,
			issues: [
				{
					severity: "error",
					code: "invalid-metering-evidence",
					source: "runtime-evidence",
					detail: "Expected a nonempty array of usage evidence.",
				},
			],
		};
	for (const [index, item] of evidence.entries()) {
		const source = "runtime-evidence:" + (index + 1);
		const model =
			isRecord(item) && typeof item.model === "string" ? item.model : undefined;
		const review = (code: string, detail: string) =>
			issues.push({ severity: "review", code, source, model, detail });
		if (
			!isRecord(item) ||
			!model ||
			typeof item.unit !== "string" ||
			typeof item.observedAt !== "string" ||
			!Number.isFinite(Date.parse(item.observedAt)) ||
			!isPrice(item.neurons) ||
			!isPrice(item.quantity) ||
			item.quantity <= 0 ||
			item.scope !== "workers-ai-neurons" ||
			item.sampleInterval !== 1 ||
			item.errorCode !== 0 ||
			item.isolated !== true ||
			item.reviewed !== true
		) {
			review(
				"unverified-metering-evidence",
				"Requires successful, isolated, unsampled usage with human-reviewed unit and billing scope.",
			);
			continue;
		}
		const at = Date.parse(item.observedAt);
		const unit = normalizePricingUnit(item.unit);
		const candidates = rates.filter(
			(rate) =>
				rate.model === model &&
				rate.unit === unit &&
				(rate.from === undefined || at >= rate.from) &&
				(rate.until === undefined || at < rate.until),
		);
		if (candidates.length !== 1) {
			review(
				"unmatched-metering-unit",
				"No unique equivalent documented rate at the observation time.",
			);
			continue;
		}
		const compatible = compatibleMeteredPrice(
			candidates[0].usd,
			item.neurons,
			item.quantity,
			neuronUsdPer1000,
		);
		if (compatible === null) {
			review("invalid-metering-amount", "Cannot compare metered quantity.");
			continue;
		}
		compared++;
		if (!compatible)
			review(
				"metering-drift",
				"Observed Neuron usage differs from the documented USD rate; review billing scope, time and usage.",
			);
	}
	return { compared, issues };
}
