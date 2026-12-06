import { describe, expect, it } from "vitest";
import { withoutWorkersAiDuplicates } from "./model-duplicates";

const model = (
	name: string,
	dataSource: "catalog" | "legacy",
	providers: string[] = [],
) => ({
	name,
	dataSource,
	providers: providers.map((id) => ({
		id,
		name: id,
		websiteUrl: null,
		icon: null,
		rateGroups: [],
	})),
});

describe("withoutWorkersAiDuplicates", () => {
	it("hides a Workers AI model when a catalog model lists the workers-ai provider", () => {
		const models = [
			model("z-ai/GLM-5.3", "catalog", ["workers-ai", "subconscious"]),
			model("@cf/zai-org/glm-5.3", "legacy"),
			model("@cf/meta/llama-4", "legacy"),
		];

		expect(withoutWorkersAiDuplicates(models).map((m) => m.name)).toEqual([
			"z-ai/GLM-5.3",
			"@cf/meta/llama-4",
		]);
	});

	it("keeps a Workers AI model when the catalog model does not run on Workers AI", () => {
		const models = [
			model("z-ai/glm-5.3", "catalog", ["subconscious"]),
			model("@cf/zai-org/glm-5.3", "legacy"),
		];

		expect(withoutWorkersAiDuplicates(models)).toEqual(models);
	});
});
