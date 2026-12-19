import { describe, expect, it } from "vitest";
import {
	collectModelPricing,
	comparePricingSnapshots,
	compatibleDisplayedPrice,
	compatibleMeteredPrice,
	compatibleNeuronPrice,
	normalizePricingUnit,
	suggestNeuronConversion,
	type ModelRecord,
} from "./pricing-validation";
import {
	validateMeteringEvidence,
	validatePricingTable,
} from "./pricing-table";
import type { ModelPromotion } from "./model-promotions";
import {
	snapshotIntegrity,
	snapshotRecords,
} from "../../../bin/validate-model-pricing";

const model = "@cf/test/model";
const unit = "per M input tokens";
const before = new Date("2026-11-30T23:59:59Z");
const after = new Date("2026-12-01T00:00:00Z");
const row = (usd: string, neurons: string, name = model) =>
	"| " + name + " | " + usd + " | " + neurons + " |";
const table = (...rows: string[]) =>
	[
		"Workers AI is priced at **$0.011 per 1,000 Neurons**.",
		"",
		"| Model | Price in Tokens | Price in Neurons |",
		"| --- | --- | --- |",
		...rows,
	].join("\n");
const record = (data: unknown): ModelRecord => ({
	source: "fixture.json",
	data,
});
const legacy = (
	value: unknown = 0.1,
	priceUnit = unit,
	currency = "USD",
	name = model,
) =>
	collectModelPricing(
		[
			record({
				name,
				properties: [
					{
						property_id: "price",
						value: [{ unit: priceUnit, price: value, currency }],
					},
				],
			}),
		],
		"legacy",
	);
const promotion: ModelPromotion = {
	displayName: "Example",
	promoPrice: 0.1,
	standardPrice: 0.24,
	unit,
	endsAt: "2026-12-01T00:00:00Z",
};
const promotionRow = row(
	"$0.100 per M input tokens (promo until Dec 1, 2026; then $0.240)",
	"9091 neurons per M input tokens (then 21818)",
);
const codes = (result: { issues: { code: string }[] }) =>
	result.issues.map((issue) => issue.code);

describe("decimal pricing compatibility", () => {
	it.each([
		["0.027", "2457", true],
		["0.0005", "46.63", true],
		["0.00033795", "30.72", true],
		["0.00033795", "0.51", false],
		["0.100", "9091", true],
		["0.240", "21818", true],
		["0.0000528", "4.80", true],
		["0", "0", true],
		["0", "1", false],
	] as const)("checks USD %s versus %s Neurons", (usd, neurons, expected) => {
		expect(compatibleNeuronPrice(usd, neurons)).toBe(expected);
	});
	it("uses the authored precision, rather than a fixed percentage tolerance", () => {
		expect(compatibleDisplayedPrice("0.00033795", "0.000338")).toBe(true);
		expect(compatibleDisplayedPrice("0.100", "0.24")).toBe(false);
		expect(compatibleDisplayedPrice("0.100", "0.101")).toBe(true);
		expect(compatibleDisplayedPrice("0.1000", "0.1010")).toBe(false);
		expect(compatibleDisplayedPrice("0.00000251", "2.51e-6")).toBe(true);
	});
	it.each(["-1", "NaN", "Infinity", "", "1e9999", "2,3"])(
		"rejects malformed or negative amount %s",
		(value) => {
			expect(compatibleNeuronPrice(value, "1")).toBeNull();
		},
	);
	it("uses a supplied base conversion instead of assuming a fixed rate forever", () => {
		expect(compatibleNeuronPrice("0.020", "1000", "0.020")).toBe(true);
		expect(compatibleNeuronPrice("0.020", "1000", "0.011")).toBe(false);
		expect(compatibleNeuronPrice("0.020", "1000", "0")).toBeNull();
	});
	it("normalizes notation without collapsing transport, direction or cache state", () => {
		expect(normalizePricingUnit("  per M INPUT tokens ")).toBe(
			"per 1m input tokens",
		);
		expect(normalizePricingUnit("per 512 by 512 tile")).toBe(
			"per 512x512 tile",
		);
		expect(normalizePricingUnit("per M cached input tokens")).not.toBe(
			normalizePricingUnit(unit),
		);
		expect(normalizePricingUnit("per audio minute (websocket)")).not.toBe(
			normalizePricingUnit("per audio minute"),
		);
		expect(normalizePricingUnit("per audio minute input")).not.toBe(
			normalizePricingUnit("per audio minute"),
		);
	});
});

describe("legacy and catalog price validation", () => {
	it("retains explicit USD zero and finite prices", () => {
		expect(legacy(0).rates[0].value).toBe(0);
		expect(legacy().issues).toEqual([]);
	});
	it.each([-1, NaN, Infinity, "0.1", null, true])(
		"rejects invalid legacy price %s",
		(value) => {
			expect(codes(legacy(value))).toContain("invalid-price");
		},
	);
	it("does not compare different currencies as dollars", () => {
		const result = legacy(0.1, unit, "EUR");
		expect(codes(result)).toContain("unsupported-currency");
		expect(result.rates).toHaveLength(0);
	});
	it("reports missing and duplicate model metadata", () => {
		const result = collectModelPricing(
			[
				record({ name: model, properties: [] }),
				record({ name: model, properties: [] }),
			],
			"legacy",
		);
		expect(codes(result)).toEqual(["missing-pricing", "duplicate-model"]);
	});
	it("does not silently select one of conflicting identical-unit legacy prices", () => {
		const result = collectModelPricing(
			[
				record({
					name: model,
					properties: [
						{
							property_id: "price",
							value: [
								{ unit, price: 1, currency: "USD" },
								{ unit, price: 2, currency: "USD" },
							],
						},
					],
				}),
			],
			"legacy",
		);
		expect(result.rates).toHaveLength(0);
		expect(codes(result)).toContain("ambiguous-rate");
	});
	const provider = (name: string, value: number, raw = value) => ({
		provider: name,
		pricing: { input_tokens: raw },
		rates: [
			{
				key: null,
				label: null,
				description: null,
				rates: [
					{ key: "input_tokens", label: "Input", unit: "per_1m_tokens", value },
				],
			},
		],
	});
	const catalog = (...providers: unknown[]) =>
		collectModelPricing(
			[
				record({
					model_id: "test/model",
					pricing: { "Input tokens (per 1M)": 0.5 },
					model_providers: providers,
				}),
			],
			"catalog",
		);
	it("does not require gateway display prices and prices from different providers to be equal", () => {
		const result = catalog(provider("a", 1), provider("b", 2));
		expect(result.issues).toEqual([]);
		expect(result.providerRatesCompared).toBe(2);
		expect(result.rates.map((rate) => rate.value)).toEqual([0.5, 1, 2]);
	});
	it("reports drift only between corresponding raw and structured provider rates", () => {
		expect(codes(catalog(provider("a", 1, 2)))).toEqual([
			"provider-rate-drift",
		]);
	});
	it("preserves tier identity and validates nested raw prices", () => {
		const group = (key: string, value: number) => ({
			key,
			label: key,
			description: null,
			rates: [
				{ key: "input_tokens", label: "Input", unit: "per_1m_tokens", value },
			],
		});
		const result = catalog({
			provider: "a",
			pricing: {
				under_512k: { input_tokens: 1 },
				over_512k: { input_tokens: 2 },
			},
			rates: [group("under_512k", 1), group("over_512k", 2)],
		});
		expect(result.issues).toEqual([]);
		expect(result.providerRatesCompared).toBe(2);
		expect(
			result.rates
				.filter((rate) => rate.scope === "provider")
				.map((rate) => rate.tier),
		).toEqual(["under_512k", "over_512k"]);
	});
	it("handles repeated provider records without double-counting identical prices", () => {
		const result = catalog(provider("a", 1), provider("a", 1));
		expect(
			result.rates.filter((rate) => rate.scope === "provider"),
		).toHaveLength(1);
		expect(result.providerRatesSeen).toBe(1);
		expect(result.providerRatesCompared).toBe(1);
		expect(result.issues).toEqual([]);
	});
	it("counts the same provider rate separately for different models", () => {
		const result = collectModelPricing(
			["test/one", "test/two"].map((model_id) =>
				record({
					model_id,
					pricing: { input: 1 },
					model_providers: [provider("a", 1)],
				}),
			),
			"catalog",
		);
		expect(result.providerRatesSeen).toBe(2);
		expect(result.providerRatesCompared).toBe(2);
	});
	it("does not count conflicting provider prices as usable comparisons", () => {
		const result = catalog(provider("a", 1), provider("a", 2));
		expect(result.providerRatesSeen).toBe(1);
		expect(result.providerRatesCompared).toBe(0);
		expect(result.rates.filter((rate) => rate.scope === "provider")).toEqual(
			[],
		);
		expect(codes(result)).toContain("ambiguous-rate");
	});
	it("still reports raw price drift in repeated provider records", () => {
		const result = catalog(provider("a", 1), provider("a", 1, 2));
		expect(result.providerRatesSeen).toBe(1);
		expect(result.providerRatesCompared).toBe(1);
		expect(codes(result)).toContain("provider-rate-drift");
	});
	it("does not misclassify numeric token thresholds as dollar prices", () => {
		const result = catalog({
			provider: "a",
			pricing: { input_tokens: 1, long_context_threshold_tokens: 100000 },
			rates: [],
		});
		expect(
			result.rates
				.filter((rate) => rate.scope === "provider")
				.map((rate) => rate.key),
		).toEqual(["input_tokens"]);
		expect(result.providerRatesSeen).toBe(0);
		expect(result.providerRatesCompared).toBe(0);
		expect(result.thresholds).toHaveLength(1);
	});
	it("reports unrepresented raw prices and validates thresholds in structured records", () => {
		const entry = provider("a", 1);
		const result = catalog({
			...entry,
			pricing: {
				input_tokens: 1,
				output_tokens: 2,
				long_context_threshold_tokens: -1,
			},
		});
		expect(codes(result)).toContain("unmatched-raw-provider-rate");
		expect(codes(result)).toContain("invalid-threshold");
		expect(
			result.rates.some(
				(rate) => rate.key === "output_tokens" && rate.value === 2,
			),
		).toBe(true);
	});
	it("does not compare raw token rates with a conflicting structured unit", () => {
		const entry = provider("a", 1);
		entry.rates[0].rates[0].unit = "per_second";
		const result = catalog(entry);
		expect(result.providerRatesSeen).toBe(1);
		expect(result.providerRatesCompared).toBe(0);
		expect(codes(result)).toContain("provider-unit-mismatch");
	});

	it("does not treat a structured token threshold as a monetary price", () => {
		const result = collectModelPricing(
			[
				record({
					model_id: "test/threshold",
					pricing: {},
					model_providers: [
						{
							provider: "test",
							pricing: { context_threshold_tokens: 512000 },
							rates: [
								{
									key: null,
									label: null,
									description: null,
									rates: [
										{
											key: "context_threshold_tokens",
											label: "Context threshold",
											unit: "tokens",
											value: 512000,
										},
									],
								},
							],
						},
					],
				}),
			],
			"catalog",
		);
		expect(result.rates).toEqual([]);
		expect(result.providerRatesSeen).toBe(0);
		expect(result.providerRatesCompared).toBe(0);
		expect(result.thresholds).toHaveLength(1);
		expect(result.thresholds[0].value).toBe(512000);
		expect(codes(result)).toContain("structured-threshold");
	});
	it.each([{ key: "" }, { label: " " }, { unit: "" }])(
		"does not count malformed structured provider rates: %j",
		(fields) => {
			const entry = provider("a", 1);
			Object.assign(entry.rates[0].rates[0], fields);
			const result = catalog(entry);
			expect(result.providerRatesSeen).toBe(0);
			expect(result.providerRatesCompared).toBe(0);
			expect(codes(result)).toContain("invalid-provider-rate");
		},
	);
	it("does not count negative structured provider prices", () => {
		const result = catalog(provider("a", -1, 1));
		expect(result.providerRatesSeen).toBe(0);
		expect(result.providerRatesCompared).toBe(0);
		expect(codes(result)).toContain("invalid-price");
	});
	it("counts valid structured rates without raw counterparts as unmatched", () => {
		const result = catalog({ ...provider("a", 0), pricing: {} });
		expect(result.providerRatesSeen).toBe(1);
		expect(result.providerRatesCompared).toBe(0);
		expect(codes(result)).toContain("unmatched-provider-rate");
	});
	it("counts zero as a valid comparable monetary rate", () => {
		const result = catalog(provider("a", 0));
		expect(result.providerRatesSeen).toBe(1);
		expect(result.providerRatesCompared).toBe(1);
		expect(result.issues).toEqual([]);
	});
	it("reports missing prices and unknown formats explicitly", () => {
		const result = catalog({ provider: "a", pricing: null });
		expect(codes(result)).toContain("missing-provider-pricing");
		const malformed = collectModelPricing(
			[
				record({
					model_id: "test/model",
					pricing: { input: "contact sales", output: -1 },
					model_providers: [],
				}),
			],
			"catalog",
		);
		expect(codes(malformed)).toContain("unsupported-price-format");
		expect(codes(malformed)).toContain("invalid-price");
	});
	it("detects snapshot drift without comparing different providers", () => {
		const local = catalog(provider("a", 1));
		const same = catalog(provider("a", 1));
		expect(comparePricingSnapshots(local, same)).toEqual({
			compared: 2,
			issues: [],
		});
		const changed = comparePricingSnapshots(local, catalog(provider("a", 2)));
		expect(codes(changed)).toEqual(["snapshot-rate-drift"]);
		const different = comparePricingSnapshots(local, catalog(provider("b", 2)));
		expect(different.compared).toBe(1);
		expect(codes(different)).toEqual([
			"snapshot-rate-missing",
			"snapshot-rate-new",
		]);
	});
	it("reports missing models rather than claiming that an incomplete snapshot matches", () => {
		const result = comparePricingSnapshots(
			legacy(),
			legacy(1, unit, "USD", "@cf/test/other"),
		);
		expect(result.compared).toBe(0);
		expect(codes(result)).toEqual([
			"snapshot-model-missing",
			"snapshot-model-new",
		]);
	});
});

describe("Workers AI pricing table", () => {
	it("finds Smart Turn-style conversion errors and accepts the corrected rate", () => {
		const bad = table(
			row(
				"$0.00033795 per audio minute input",
				"0.51 neurons per audio minute input",
			),
		);
		const metadata = legacy(0.000338, "per audio minute input");
		const report = validatePricingTable(bad, metadata, {}, after);
		expect(codes(report)).toContain("neuron-conversion");
		expect(report.compared).toBe(1);
		expect(
			validatePricingTable(
				bad.replace("0.51 neurons", "30.72 neurons"),
				metadata,
				{},
				after,
			).issues,
		).toEqual([]);
	});
	it("matches multiple rates by unit rather than cell order", () => {
		const page = table(
			row(
				"$0.100 per M input tokens <br/> $0.240 per M output tokens",
				"21818 neurons per M output tokens <br/> 9,091 neurons per M input tokens",
			),
		);
		const result = validatePricingTable(page, legacy(), {}, after);
		expect(result.compared).toBe(2);
		expect(result.issues.filter((issue) => issue.severity === "error")).toEqual(
			[],
		);
	});
	it("does not compare input, output or websocket rates as interchangeable", () => {
		const result = validatePricingTable(
			table(
				row(
					"$0.1 per audio minute input",
					"9091 neurons per audio minute input",
					model + " (WebSocket)",
				),
			),
			legacy(0.1, "per audio minute input"),
			{},
			after,
		);
		expect(result.metadataCompared).toBe(0);
		expect(codes(result)).toContain("unmatched-metadata");
		const mismatch = validatePricingTable(
			table(row("$0.1 per M input tokens", "9091 neurons per M output tokens")),
			legacy(),
			{},
			after,
		);
		expect(mismatch.compared).toBe(0);
		expect(codes(mismatch)).toContain("unmatched-table-unit");
	});
	it("does not silently pass malformed, empty or duplicate table rows", () => {
		expect(
			codes(validatePricingTable("No pricing table", legacy(), {}, after)),
		).toContain("no-pricing-rows");
		expect(
			codes(
				validatePricingTable(
					table("| " + model + " | $0.1 |"),
					legacy(),
					{},
					after,
				),
			),
		).toContain("invalid-table-row");
		const entry = row(
			"$0.100 per M input tokens",
			"9091 neurons per M input tokens",
		);
		expect(
			codes(validatePricingTable(table(entry, entry), legacy(), {}, after)),
		).toContain("duplicate-documented-rate");
	});
	it("ignores pricing tables inside fenced code", () => {
		const page = table(
			row("$0.100 per M input tokens", "9091 neurons per M input tokens"),
		);
		const fenced = [
			"~~~md",
			table(row("$100 per M input tokens", "1 neurons per M input tokens")),
			"~~~",
			page,
		].join("\n");
		const result = validatePricingTable(fenced, legacy(), {}, after);
		expect(result.rows).toBe(1);
		expect(result.issues).toEqual([]);
	});

	it("ignores conflicting conversion declarations and shorter closing fences inside examples", () => {
		const page = table(
			row("$0.100 per M input tokens", "9091 neurons per M input tokens"),
		);
		const example = [
			"~~~~md",
			"$1 / 1,000 Neurons",
			"~~~",
			row("$9 per M input tokens", "1 neurons per M input tokens"),
			"~~~~",
			page,
		].join("\n");
		const result = validatePricingTable(example, legacy(), {}, after);
		expect(result.neuronUsdPer1000).toBe("0.011");
		expect(result.compared).toBe(1);
		expect(result.issues).toEqual([]);
	});
	it("reports an oversized malformed numeric token without attempting a conversion", () => {
		const page = table(
			row(
				"$" + "1".repeat(100_000) + " per M input tokens",
				"9091 neurons per M input tokens",
			),
		);
		const result = validatePricingTable(page, legacy(), {}, after);
		expect(result.compared).toBe(0);
		expect(codes(result)).toContain("unsupported-table-rate");
	});
	it("uses the documented base rate and rejects conflicting conversion declarations", () => {
		const page = table(
			row("$0.020 per M input tokens", "1000 neurons per M input tokens"),
		).replace("$0.011 per 1,000", "$0.020 per 1,000");
		expect(validatePricingTable(page, legacy(0.02), {}, after).issues).toEqual(
			[],
		);
		const conflicting = validatePricingTable(
			page + "\n$0.011 / 1,000 Neurons",
			legacy(0.02),
			{},
			after,
		);
		expect(conflicting.compared).toBe(0);
		expect(codes(conflicting)).toContain("invalid-neuron-base-rate");
	});
	it("validates both prices of a promotion and applies its exclusive end time", () => {
		const page = table(promotionRow);
		const promos = { [model]: promotion };
		const active = validatePricingTable(page, legacy(0.24), promos, before);
		expect(active.compared).toBe(2);
		expect(active.metadataCompared).toBe(1);
		expect(active.issues).toEqual([]);
		const expired = validatePricingTable(page, legacy(0.1), promos, after);
		expect(codes(expired)).toContain("metadata-drift");
		expect(codes(expired)).toContain("expired-promotion-drift");
		expect(expired.issues.every((issue) => issue.severity === "review")).toBe(
			true,
		);
		expect(
			validatePricingTable(page, legacy(0.24), promos, after).issues,
		).toEqual([]);
	});
	it("checks the arithmetic of both promotional and standard rates", () => {
		const report = validatePricingTable(
			table(promotionRow.replace("21818", "2")),
			legacy(0.24),
			{ [model]: promotion },
			after,
		);
		expect(codes(report)).toContain("neuron-conversion");
	});
});

describe("optional read-only API and usage evidence", () => {
	it("accepts existing API export shapes and excludes private/deprecated records", () => {
		const valid = { name: model, properties: [] };
		expect(
			snapshotRecords(
				{
					models: [
						valid,
						{ ...valid, private: true },
						{
							...valid,
							properties: [
								{
									property_id: "planned_deprecation_date",
									value: "2026-11-01",
								},
							],
						},
					],
				},
				"legacy",
				after,
			),
		).toEqual([{ source: "legacy-api-snapshot:1", data: valid }]);
		const catalog = { model_id: "test/model", metadata: {} };
		expect(
			snapshotRecords(
				{
					result: [
						catalog,
						{ model_id: "private/model", private: true },
						{
							model_id: "old/model",
							metadata: { planned_deprecation_date: "2026-11-01" },
						},
					],
				},
				"catalog",
				after,
			),
		).toHaveLength(1);
		expect(snapshotRecords([catalog], "catalog", after)).toHaveLength(1);
	});
	it("rejects unsuccessful or empty exports", () => {
		expect(() =>
			snapshotRecords(
				{ success: false, result: [{ model_id: "test/model" }] },
				"catalog",
				after,
			),
		).toThrow();
		expect(() => snapshotRecords({ result: [] }, "catalog", after)).toThrow();
		expect(() =>
			snapshotRecords(
				[{ model_id: "private/model", private: true }],
				"catalog",
				after,
			),
		).toThrow();
	});
	const evidence = {
		model,
		unit,
		observedAt: "2026-12-06T00:00:00Z",
		neurons: 9090.90909090909,
		quantity: 1,
		scope: "workers-ai-neurons",
		sampleInterval: 1,
		errorCode: 0,
		isolated: true,
		reviewed: true,
	};
	const rates = validatePricingTable(
		table(row("$0.100 per M input tokens", "9091 neurons per M input tokens")),
		legacy(),
		{},
		after,
	).rates;
	it("compares human-reviewed, isolated and unsampled usage", () => {
		expect(
			compatibleMeteredPrice("0.00033795", 3.1460518569983997, 6.144 / 60),
		).toBe(true);
		expect(validateMeteringEvidence([evidence], rates, "0.011")).toEqual({
			compared: 1,
			issues: [],
		});
	});
	it.each([
		{ reviewed: false },
		{ isolated: false },
		{ sampleInterval: 2 },
		{ errorCode: 1 },
		{ quantity: 0 },
		{ scope: "gateway" },
		{ observedAt: "invalid" },
	])("does not claim validation of incomplete evidence %j", (override) => {
		const result = validateMeteringEvidence(
			[{ ...evidence, ...override }],
			rates,
			"0.011",
		);
		expect(result.compared).toBe(0);
		expect(codes(result)).toContain("unverified-metering-evidence");
	});
	it("reports metering drift and unmatched units for human review, not billing certainty", () => {
		expect(
			codes(
				validateMeteringEvidence(
					[{ ...evidence, neurons: 21818 }],
					rates,
					"0.011",
				),
			),
		).toContain("metering-drift");
		expect(
			codes(
				validateMeteringEvidence(
					[{ ...evidence, unit: "per M output tokens" }],
					rates,
					"0.011",
				),
			),
		).toContain("unmatched-metering-unit");
		expect(codes(validateMeteringEvidence([evidence], rates, null))).toContain(
			"unverified-metering-conversion",
		);
	});
});

describe("coverage and correction suggestions", () => {
	it("suggests both arithmetic alternatives without assuming the intended price", () => {
		const suggestion = suggestNeuronConversion("0.00033795", "0.51", "0.011");
		expect(suggestion).toContain("30.72 Neurons");
		expect(suggestion).toContain("$0.00000561");
		expect(suggestion).toContain("Confirm");
		expect(suggestNeuronConversion("invalid", "0.51", "0.011")).toBeUndefined();
	});
	it("detects unrepresented legacy rates and reports both coverage directions", () => {
		const result = validatePricingTable(
			table(row("$0.100 per novel unit", "9091 neurons per novel unit")),
			legacy(0.1),
			{},
			after,
		);
		expect(result.activeDocumentedRates).toBe(1);
		expect(result.rowsWithRates).toBe(1);
		expect(result.metadataCompared).toBe(0);
		expect(result.legacyRatesWithoutDocumentedMatch).toBe(1);
		expect(codes(result)).toContain("unmatched-metadata");
		expect(codes(result)).toContain("metadata-without-documented-rate");
	});
	it("supports a future model's previously unseen but equivalent unit", () => {
		const result = validatePricingTable(
			table(row("$0.100 per novel unit", "9091 neurons per novel unit")),
			legacy(0.1, "per novel unit"),
			{},
			after,
		);
		expect(result.compared).toBe(1);
		expect(result.metadataCompared).toBe(1);
		expect(result.issues).toEqual([]);
	});
	it("applies the same catalog schema used by content ingestion", () => {
		const result = collectModelPricing(
			[
				record({
					model_id: "test/future",
					pricing: { "New media unit": 0.4 },
					model_providers: [
						{
							provider: "new-provider",
							pricing: { novel_rate: 0.4 },
							rates: [
								{
									key: null,
									label: null,
									description: null,
									rates: [
										{
											key: "novel_rate",
											label: "New media unit",
											unit: "per_novel_unit",
											value: 0.4,
										},
									],
								},
							],
						},
					],
				}),
			],
			"catalog",
		);
		expect(result.issues).toEqual([]);
		expect(result.providerRatesSeen).toBe(1);
		expect(result.providerRatesCompared).toBe(1);
		const malformed = collectModelPricing(
			[
				record({
					model_id: "test/future",
					pricing: {},
					model_providers: [
						{ provider: "new-provider", rates: [{ key: null, rates: [] }] },
					],
				}),
			],
			"catalog",
		);
		expect(codes(malformed)).toContain("invalid-provider-schema");
	});
});

describe("API snapshot integrity", () => {
	const captured = new Date("2026-12-06T12:00:00Z");
	const result = [{ model_id: "test/model" }];
	const complete = {
		result,
		success: true,
		result_info: { count: 1, total_count: 1, page: 1, per_page: 100 },
		snapshot_at: "2026-12-06T11:00:00Z",
	};
	it("records declared complete and recent snapshots without asserting more than the metadata says", () => {
		expect(snapshotIntegrity(complete, "catalog", captured)).toMatchObject({
			received: 1,
			expected: 1,
			pagination: "reported-complete",
			freshness: "declared-recent",
			issues: [],
		});
	});

	it("accepts ISO minute precision and rejects malformed timestamps and unsuccessful integrity envelopes", () => {
		expect(
			snapshotIntegrity(
				{ ...complete, snapshot_at: "2026-12-06T11:00Z" },
				"catalog",
				captured,
			).freshness,
		).toBe("declared-recent");
		expect(() =>
			snapshotIntegrity(
				{ ...complete, snapshot_at: "T".repeat(100_000) + "Z" },
				"catalog",
				captured,
			),
		).toThrow("Invalid API snapshot timestamp");
		expect(() =>
			snapshotIntegrity({ ...complete, success: false }, "catalog", captured),
		).toThrow("API export reports failure");
	});
	it("reports incomplete pages and stale capture times as review items", () => {
		const report = snapshotIntegrity(
			{
				...complete,
				result_info: { count: 1, total_count: 20, page: 2, per_page: 10 },
				snapshot_at: "2026-12-05T11:59:59Z",
			},
			"catalog",
			captured,
		);
		expect(report.pagination).toBe("partial");
		expect(report.freshness).toBe("stale");
		expect(report.issues.map((issue) => issue.code)).toEqual([
			"partial-snapshot",
			"stale-snapshot",
		]);
	});
	it("does not infer completeness or freshness from successful retrieval alone", () => {
		const report = snapshotIntegrity(result, "catalog", captured);
		expect(report).toMatchObject({
			received: 1,
			expected: null,
			pagination: "unknown",
			capturedAt: null,
			freshness: "unknown",
		});
		expect(report.issues.map((issue) => issue.code)).toEqual([
			"snapshot-completeness-unknown",
			"snapshot-freshness-unknown",
		]);
	});
	it.each([
		{ count: 2, total_count: 1, page: 1 },
		{ count: 1, total_count: 0, page: 1 },
		{ count: 1, total_count: 1, page: 0 },
		{ count: 1, total_count: 1, per_page: 0 },
		{ count: "1", total_count: 1, page: 1 },
	])("rejects inconsistent pagination: %j", (result_info) => {
		expect(() =>
			snapshotIntegrity({ ...complete, result_info }, "catalog", captured),
		).toThrow();
	});
	it.each(["not a date", "2026-12-06T11:00:00", "2026-12-06T13:00:00Z", null])(
		"rejects unsupported capture dates: %j",
		(snapshot_at) => {
			expect(() =>
				snapshotIntegrity({ ...complete, snapshot_at }, "catalog", captured),
			).toThrow();
		},
	);
	it("rejects unsuccessful and error-bearing API envelopes even if models are present", () => {
		expect(() =>
			snapshotRecords({ ...complete, success: false }, "catalog", captured),
		).toThrow();
		expect(() =>
			snapshotRecords(
				{ ...complete, errors: [{ message: "synthetic failure" }] },
				"catalog",
				captured,
			),
		).toThrow();
		expect(() =>
			snapshotRecords({ ...complete, errors: [] }, "catalog", captured),
		).not.toThrow();
	});
});
