import { describe, expect, test } from "vitest";
import { toSelectorResource } from "./resources";

const doc = {
	id: "workers/examples/a",
	collection: "docs",
	body: "# Raw MDX",
	filePath: "src/content/docs/workers/examples/a.mdx",
	data: {
		title: "A",
		description: "About A",
		head: [
			{ tag: "meta", attrs: { name: "robots" }, content: "" },
			{ tag: "title", attrs: {}, content: "A for SEO" },
		],
		pcx_content_type: "example",
		tags: ["AI"],
		products: [{ id: "workers", collection: "directory" }],
		sidebar: { order: 1 },
	},
} as unknown as Parameters<typeof toSelectorResource>[0];

describe("toSelectorResource", () => {
	test("only keeps fields that the island reads", () => {
		expect(toSelectorResource(doc, ["Workers"])).toStrictEqual({
			id: "workers/examples/a",
			collection: "docs",
			data: {
				title: "A",
				description: "About A",
				head: [{ tag: "title", attrs: {}, content: "A for SEO" }],
			},
		});
	});

	test("keeps filterable fields, with products as resolved titles", () => {
		const { data } = toSelectorResource(
			doc,
			["Workers"],
			["pcx_content_type", "products", "tags"],
		);

		expect(data).toMatchObject({
			pcx_content_type: "example",
			productTitles: ["Workers"],
			tags: ["AI"],
		});
		expect(data).not.toHaveProperty("products");
	});

	test("keeps reviewed only when it is set", () => {
		const reviewed = new Date("2025-01-15");
		const entry = { ...doc, data: { ...doc.data, reviewed } } as typeof doc;

		expect(toSelectorResource(entry, []).data.reviewed).toBe(reviewed);
		expect(toSelectorResource(doc, []).data).not.toHaveProperty("reviewed");
	});
});
