import type { WorkersAIModelsSchema } from "~/schemas";

const CATALOG_PROPERTIES = [
	"async_queue",
	"beta",
	"function_calling",
	"lora",
	"partner",
	"planned_deprecation_date",
	"realtime",
] as const;

type ModelProperty = WorkersAIModelsSchema["properties"][number];

type CatalogProperty = ModelProperty & {
	property_id: (typeof CATALOG_PROPERTIES)[number];
};

export type CatalogModel = Pick<
	WorkersAIModelsSchema,
	"id" | "name" | "description" | "created_at"
> & {
	task: Pick<WorkersAIModelsSchema["task"], "name">;
	properties: CatalogProperty[];
};

const isCatalogProperty = (
	property: ModelProperty,
): property is CatalogProperty =>
	(CATALOG_PROPERTIES as readonly string[]).includes(property.property_id);

// Everything returned here is serialized into the page's HTML as island props,
// so only include what the catalog renders. Model schemas are especially large.
export function toCatalogModel(model: WorkersAIModelsSchema): CatalogModel {
	return {
		id: model.id,
		name: model.name,
		description: model.description,
		created_at: model.created_at,
		task: { name: model.task.name },
		properties: model.properties.filter(isCatalogProperty),
	};
}
