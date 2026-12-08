import { describe, expect, test } from "vitest";

import { parseCatalogModels } from "./catalog-models";

const catalog = (models: object[]) => JSON.stringify({ models });

describe("parseCatalogModels", () => {
	test("keys models by the IDs their committed files used", () => {
		const parsed = parseCatalogModels(
			catalog([
				{ model_id: "openai/gpt-5" },
				{ model_id: "@cf/meta/llama-3.1-8b-instruct" },
			]),
		);
		expect(Object.keys(parsed)).toEqual([
			"openai-gpt-5",
			"llama-3.1-8b-instruct",
		]);
	});

	test("leaves out private models and models past their deprecation date", () => {
		const parsed = parseCatalogModels(
			catalog([
				{ model_id: "openai/current" },
				{ model_id: "openai/hidden", private: true },
				{
					model_id: "openai/retired",
					metadata: { planned_deprecation_date: "2000-01-01" },
				},
				{
					model_id: "openai/retiring",
					metadata: { planned_deprecation_date: "2999-01-01" },
				},
			]),
		);
		expect(Object.keys(parsed)).toEqual(["openai-current", "openai-retiring"]);
	});

	test("fails when two models map to the same ID", () => {
		expect(() =>
			parseCatalogModels(
				catalog([{ model_id: "a/b-c" }, { model_id: "a-b/c" }]),
			),
		).toThrow(/both map to the entry ID "a-b-c"/);
	});
});
