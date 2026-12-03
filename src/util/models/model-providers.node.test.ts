import { describe, expect, it } from "vitest";
import {
	buildProviderTable,
	findCatalogTwin,
	indexProviderInfo,
	resolveModelProviders,
} from "./model-providers";
import type { ProviderRateGroup } from "./model-types";

const tokenRates: ProviderRateGroup[] = [
	{
		key: null,
		label: null,
		description: null,
		rates: [
			{
				key: "input_tokens",
				label: "Input",
				unit: "per_1m_tokens",
				value: 1.4,
			},
			{
				key: "output_tokens",
				label: "Output",
				unit: "per_1m_tokens",
				value: 4.4,
			},
		],
	},
];

const info = indexProviderInfo([
	{
		id: "google",
		name: "Google",
		aliases: ["google-vertex-ai"],
		website_url: "https://cloud.google.com/",
		icons: { brand: "https://example.com/g.svg", brand_dark: null },
	},
]);

describe("model providers", () => {
	it("resolves names through aliases, keeps order, and drops duplicate entries", () => {
		const providers = resolveModelProviders(
			[
				{ provider: "workers-ai", rates: null },
				{ provider: "google-vertex-ai", rates: tokenRates },
				{ provider: "google-vertex-ai", rates: tokenRates },
			],
			info,
		);

		expect(providers.map((p) => [p.id, p.name])).toEqual([
			["workers-ai", "workers-ai"],
			["google-vertex-ai", "Google"],
		]);
		expect(providers[1].icon).toEqual({
			light: "https://example.com/g.svg",
			dark: "https://example.com/g.svg",
		});
	});

	it("puts untiered token rates in columns and every other rate in the list", () => {
		const table = buildProviderTable(
			resolveModelProviders(
				[
					{ provider: "a", rates: tokenRates },
					{
						provider: "b",
						rates: [
							{
								key: "under_512k",
								label: "under_512k",
								description: null,
								rates: [
									{
										key: "input_tokens",
										label: "Input",
										unit: "per_1m_tokens",
										value: 0.3,
									},
								],
							},
							{
								key: null,
								label: null,
								description: null,
								rates: [
									{
										key: "output_image_count",
										label: "Per image",
										unit: null,
										value: 0.04,
									},
								],
							},
						],
					},
					{ provider: "c", rates: null },
				],
				new Map(),
			),
		);

		expect(table.columns.map((c) => c.key)).toEqual([
			"input_tokens",
			"output_tokens",
		]);
		expect(table.rows[0].tokens).toEqual({
			input_tokens: "$1.40",
			output_tokens: "$4.40",
		});
		expect(table.rows[1].tokens).toEqual({});
		expect(table.rows[1].other).toEqual([
			{ label: "Up to 512K tokens: Input", price: "$0.30 per 1M tokens" },
			{ label: "Per image", price: "$0.04" },
		]);
		expect(table.hasOther).toBe(true);
		expect(table.hasPrices).toBe(true);
	});

	it("uses raw pricing when the provider has no rate schema", () => {
		const table = buildProviderTable(
			resolveModelProviders(
				[
					{
						provider: "workers-ai",
						pricing: {
							input_tokens: 1.4,
							output_tokens: 4.4,
							long_context_threshold_tokens: 200000,
							output_image_count: 0.04,
						},
						rates: [],
					},
				],
				new Map(),
			),
		);

		expect(table.rows[0].tokens).toEqual({
			input_tokens: "$1.40",
			output_tokens: "$4.40",
		});
		expect(table.rows[0].other).toEqual([
			{ label: "Output image count", price: "$0.04" },
		]);
	});

	it("reports no prices when no provider has a rate", () => {
		const table = buildProviderTable(
			resolveModelProviders([{ provider: "a", rates: null }], new Map()),
		);
		expect(table.columns).toEqual([]);
		expect(table.hasPrices).toBe(false);
	});
});

describe("findCatalogTwin", () => {
	const catalogModel = (name: string, providers: string[]) => ({
		name,
		shortName: name.split("/").at(-1) ?? name,
		providers: providers.map((id) => ({
			id,
			name: id,
			websiteUrl: null,
			icon: null,
			rateGroups: [],
		})),
	});

	it("matches a catalog model that Workers AI serves under the same short name", () => {
		const twin = catalogModel("z-ai/glm-5.3", ["workers-ai", "subconscious"]);
		const catalog = [twin, catalogModel("openai/glm-5.3-other", ["openai"])];

		expect(findCatalogTwin("@cf/zai-org/glm-5.3", catalog)).toBe(twin);
	});

	it("does not match when Workers AI does not serve the catalog model", () => {
		const catalog = [catalogModel("z-ai/glm-5.3", ["subconscious"])];

		expect(findCatalogTwin("@cf/zai-org/glm-5.3", catalog)).toBeUndefined();
	});

	it("does not match when more than one catalog model matches", () => {
		const catalog = [
			catalogModel("a/glm-5.3", ["workers-ai"]),
			catalogModel("b/glm-5.3", ["workers-ai"]),
		];

		expect(findCatalogTwin("@cf/zai-org/glm-5.3", catalog)).toBeUndefined();
	});
});
