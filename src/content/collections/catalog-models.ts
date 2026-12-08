import { middlecacheLoader } from "../../util/custom-loaders";

// Published daily by the `cloudflare_ai_model_catalog` pipeline in
// middlecache-housekeeping, from the AI Gateway Models API.
const MODELS_PATH = "v1/ai-model-catalog/models.json";
const PROVIDERS_PATH = "v1/ai-model-catalog/providers.json";

type CatalogModel = {
	model_id: string;
	private?: boolean;
	metadata?: Record<string, unknown>;
};

/**
 * Entry IDs match the file names the models had when they were committed to
 * this repo: `openai/gpt-5` → `openai-gpt-5`, `@cf/meta/llama` → `llama`.
 */
function catalogModelId(modelId: string): string {
	const parts = modelId.split("/");
	if (parts.length >= 3) return parts[2];
	return modelId.replace(/[@/]/g, "-").replace(/^-+/, "");
}

function isPastDeprecation(model: CatalogModel): boolean {
	const date = model.metadata?.planned_deprecation_date;
	if (typeof date !== "string") return false;
	const timestamp = new Date(date).getTime();
	return !Number.isNaN(timestamp) && Date.now() > timestamp;
}

export function parseCatalogModels(
	fileContent: string,
): Record<string, CatalogModel> {
	const { models } = JSON.parse(fileContent) as { models: CatalogModel[] };
	const lookup: Record<string, CatalogModel> = {};
	for (const model of models) {
		if (model.private || isPastDeprecation(model)) continue;
		const id = catalogModelId(model.model_id);
		if (id in lookup) {
			throw new Error(
				`catalog-models: "${model.model_id}" and "${lookup[id].model_id}" both map to the entry ID "${id}".`,
			);
		}
		lookup[id] = model;
	}
	return lookup;
}

export const catalogModelsLoader = middlecacheLoader(MODELS_PATH, {
	parser: parseCatalogModels,
});

export const catalogProvidersLoader = middlecacheLoader(PROVIDERS_PATH, {
	parser: (fileContent: string) => {
		const { providers } = JSON.parse(fileContent) as {
			providers: { id: string }[];
		};
		return Object.fromEntries(
			providers.map((provider) => [provider.id, provider]),
		);
	},
});
