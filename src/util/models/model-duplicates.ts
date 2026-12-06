/**
 * Hides Workers AI models that the AI model catalog also serves. Matches the
 * dashboard's `aig-model-catalog-hide-workers-ai-duplicates` gate.
 */
import type { ModelView } from "./model-types";

/**
 * When `true`, the `/ai/models` list hides Workers AI models that a catalog
 * model also serves. Their pages still build. Remove this flag with the
 * dashboard gate, after every Workers AI model is in the catalog.
 */
export const HIDE_WORKERS_AI_DUPLICATES = false;

const shortModelName = (name: string): string =>
	(name.split("/").at(-1) ?? name).toLowerCase();

/**
 * Removes Workers AI models that a catalog model also serves through its
 * `workers-ai` provider. The two sources use different IDs for the same model
 * (for example `@cf/zai-org/glm-5.3` and `z-ai/glm-5.3`), so the match uses
 * the last ID segment. Catalog models without that provider never hide a
 * Workers AI model.
 */
export function withoutWorkersAiDuplicates<
	T extends Pick<ModelView, "name" | "dataSource" | "providers">,
>(models: T[]): T[] {
	const catalogNames = new Set(
		models
			.filter(
				(model) =>
					model.dataSource === "catalog" &&
					model.providers?.some((provider) => provider.id === "workers-ai"),
			)
			.map((model) => shortModelName(model.name)),
	);

	return models.filter(
		(model) =>
			model.dataSource === "catalog" ||
			!catalogNames.has(shortModelName(model.name)),
	);
}
