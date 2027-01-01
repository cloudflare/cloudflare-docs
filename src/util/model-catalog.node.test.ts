import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import ModelCatalog from "~/components/ModelCatalog";
import type { WorkersAIModelsSchema } from "~/schemas";
import { toCatalogModel, type CatalogModel } from "./model-catalog";

const dir = "src/content/workers-ai-models";
const models: WorkersAIModelsSchema[] = readdirSync(dir).map((file) =>
	JSON.parse(readFileSync(`${dir}/${file}`, "utf8")),
);

describe("toCatalogModel", () => {
	test("drops fields the catalog does not render", () => {
		for (const model of models.map(toCatalogModel)) {
			expect(Object.keys(model).sort()).toEqual([
				"created_at",
				"description",
				"id",
				"name",
				"properties",
				"task",
			]);
			expect(Object.keys(model.task)).toEqual(["name"]);
		}
	});

	test("renders the same catalog as the full records", () => {
		const render = (models: CatalogModel[]) =>
			renderToStaticMarkup(createElement(ModelCatalog, { models }));

		expect(render(models.map(toCatalogModel))).toBe(
			render(models as CatalogModel[]),
		);
	});
});
