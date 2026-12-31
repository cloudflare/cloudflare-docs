import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
	collectionCoverage,
	newPricingIssues,
	pricingChanges,
	readLiteralPromotions,
	readPricingFile,
	sha256,
} from "./pricing-validation-inputs";
import {
	collectModelPricing,
	type PricingIssue,
} from "../src/util/models/pricing-validation";
import { validatePricingTable } from "../src/util/models/pricing-table";
import type { ModelPromotion } from "../src/util/models/model-promotions";

const model = "@cf/test/new-model";
const date = new Date("2026-12-06T00:00:00Z");
const promotion: ModelPromotion = {
	displayName: "Example",
	promoPrice: 0.1,
	standardPrice: 0.24,
	unit: "per M input tokens",
	endsAt: "2026-12-01T00:00:00Z",
};

describe("pricing input provenance", () => {
	it("reads the existing promotion literal without executing code", () => {
		const source =
			"export const modelPromotions: Record<string, ModelPromotion> = " +
			JSON.stringify({ [model]: promotion }) +
			";";
		expect(readLiteralPromotions(source)).toEqual({ [model]: promotion });
		expect(readLiteralPromotions("const modelPromotions = {};")).toEqual({});
	});
	it("rejects computed, duplicate and malformed baseline configuration", () => {
		expect(() =>
			readLiteralPromotions("const modelPromotions = loadPromotions();"),
		).toThrow();
		expect(() =>
			readLiteralPromotions("const modelPromotions = {...other};"),
		).toThrow();
		expect(() =>
			readLiteralPromotions("const modelPromotions = {a: {}, a: {}};"),
		).toThrow();
		expect(() =>
			readLiteralPromotions("const modelPromotions = {a: {unit:'x'}};"),
		).toThrow();
	});
	it("identifies exact input bytes with a reproducible digest", () => {
		expect(sha256("abc")).toBe(
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		);
		expect(sha256("abc\n")).not.toBe(sha256("abc"));
	});
});

describe("bounded pricing file reads", () => {
	it("reads the actual bytes and rejects oversized and non-regular files", async () => {
		const directory = await fs.mkdtemp(path.join(tmpdir(), "pricing-input-"));
		try {
			const file = path.join(directory, "snapshot.json");
			const bytes = Buffer.from([0x7b, 0x7d, 0x0a, 0xff]);
			await fs.writeFile(file, bytes);
			expect(await readPricingFile(file, 4)).toEqual(bytes);
			await expect(readPricingFile(file, 3)).rejects.toThrow(
				"regular pricing input",
			);
			await expect(readPricingFile(directory, 32)).rejects.toThrow(
				"regular pricing input",
			);
		} finally {
			await fs.rm(directory, { recursive: true, force: true });
		}
	});
});

describe("new pricing issues", () => {
	const old: PricingIssue = {
		severity: "error",
		code: "neuron-conversion",
		model,
		source: "workers-ai/platform/pricing.mdx:124",
		detail: "USD and Neurons disagree",
	};
	it("does not fail again just because a known problem moved to another line", () => {
		expect(
			newPricingIssues(
				[old],
				[{ ...old, source: "workers-ai/platform/pricing.mdx:130" }],
			),
		).toEqual([]);
	});
	it("reports changed amounts, affected models and additional occurrences", () => {
		const changed = { ...old, detail: "Different USD and Neurons disagree" };
		const other = { ...old, model: "@cf/test/other" };
		expect(newPricingIssues([old], [old, changed, other, old])).toEqual([
			changed,
			other,
			old,
		]);
	});
	it("does not let an old provider error mask a new error in a different tier", () => {
		const first = {
			...old,
			source: "catalog.json",
			context: "provider-a/tier-a",
		};
		const second = { ...first, context: "provider-a/tier-b" };
		expect(newPricingIssues([first], [second])).toEqual([second]);
	});
	it("keeps review items distinguishable and permits removal of old issues", () => {
		const review = { ...old, severity: "review" as const };
		expect(newPricingIssues([old], [review])).toEqual([review]);
		expect(newPricingIssues([old], [])).toEqual([]);
	});
});

describe("pricing changes and coverage", () => {
	const input = (usd: number, threshold: number, includeExtra = false) => ({
		legacy: collectModelPricing(
			[
				{
					source: "legacy.json",
					data: {
						name: model,
						properties: [
							{
								property_id: "price",
								value: [
									{
										unit: "per novel billing unit",
										price: usd,
										currency: "USD",
									},
								],
							},
						],
					},
				},
				...(includeExtra
					? [
							{
								source: "extra.json",
								data: { name: "@cf/test/extra", properties: [] },
							},
						]
					: []),
			],
			"legacy",
		),
		catalog: collectModelPricing(
			[
				{
					source: "catalog.json",
					data: {
						model_id: "test/catalog",
						pricing: { "New billing unit": usd },
						model_providers: [
							{
								provider: "provider-a",
								pricing: {
									input_tokens: usd,
									long_context_threshold_tokens: threshold,
								},
								rates: [],
							},
						],
					},
				},
			],
			"catalog",
		),
		promotions: {} as Record<string, ModelPromotion>,
	});
	const docs = (
		usd: string,
		neurons: string,
		inputs: ReturnType<typeof input>,
	) =>
		validatePricingTable(
			[
				"Workers AI is priced at **$0.011 per 1,000 Neurons**.",
				"| Model | Price in Tokens | Price in Neurons |",
				"| --- | --- | --- |",
				"| " +
					model +
					" | $" +
					usd +
					" per novel billing unit | " +
					neurons +
					" neurons per novel billing unit |",
			].join("\n"),
			inputs.legacy,
			inputs.promotions,
			date,
		);
	it("reports new and changed prices without treating all intended price changes as defects", () => {
		const before = input(0.1, 1000);
		const after = input(0.2, 2000, true);
		const changes = pricingChanges(
			before,
			docs("0.100", "9091", before),
			after,
			docs("0.200", "18182", after),
		);
		expect(
			changes
				.filter((change) => change.kind === "changed")
				.map((change) => change.scope)
				.sort(),
		).toEqual(["catalog", "documentation", "legacy", "provider", "threshold"]);
		expect(
			changes.find((change) => change.scope === "threshold"),
		).toMatchObject({ before: 1000, after: 2000, provider: "provider-a" });
		expect(changes.find((change) => change.scope === "model")).toMatchObject({
			kind: "added",
			model: "@cf/test/extra",
		});
		expect(
			pricingChanges(
				after,
				docs("0.200", "18182", after),
				before,
				docs("0.100", "9091", before),
			).find((change) => change.scope === "model")?.kind,
		).toBe("removed");
		expect(
			docs("0.200", "18182", after).issues.filter(
				(issue) => issue.severity === "error",
			),
		).toEqual([]);
	});
	it("reports promotion changes and ignores unrelated source row moves", () => {
		const before = input(0.1, 1000);
		const after = { ...before, promotions: { [model]: promotion } };
		const oldTable = docs("0.100", "9091", before);
		const moved = {
			...oldTable,
			rates: oldTable.rates.map((rate) => ({
				...rate,
				source: "pricing.mdx:999",
			})),
		};
		expect(pricingChanges(before, oldTable, before, moved)).toEqual([]);
		expect(pricingChanges(before, oldTable, after, moved)).toMatchObject([
			{ scope: "promotion", kind: "added", model },
		]);
	});
	it("counts models without usable prices separately from valid coverage", () => {
		expect(collectionCoverage(input(0.1, 1000, true).legacy)).toEqual({
			models: 2,
			modelsWithUsableRates: 1,
			modelsWithoutUsableRates: 1,
			usableRates: 1,
		});
	});
});
