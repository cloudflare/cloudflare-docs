import reactRenderer from "@astrojs/react/server.js";
import { getCollection } from "astro:content";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test, vi } from "vitest";

import ResourcesBySelector from "./ResourcesBySelector.astro";

vi.mock("astro:content", async (importOriginal) => {
	const directory = ["kv", "r2", "workers"].map((id) => ({
		id,
		collection: "directory",
		data: { name: id.toUpperCase() },
	}));
	const collections: Record<string, unknown[]> = {
		directory,
		docs: [
			{
				id: "workers/examples/cache",
				collection: "docs",
				data: {
					title: "Cache",
					pcx_content_type: "example",
					products: [{ collection: "directory", id: "kv" }],
				},
			},
			{
				id: "r2/examples/upload",
				collection: "docs",
				data: { title: "Upload", pcx_content_type: "example" },
			},
		],
	};
	return {
		...(await importOriginal<typeof import("astro:content")>()),
		getCollection: async (name: string) => collections[name] ?? [],
		getEntry: async (_: string, id: string) =>
			directory.find((entry) => entry.id === id),
	};
});

const renderFacets = async () => {
	const container = await AstroContainer.create();
	container.addServerRenderer({
		name: "@astrojs/react",
		renderer: reactRenderer,
	});
	container.addClientRenderer({
		name: "@astrojs/react",
		entrypoint: "@astrojs/react/client.js",
	});
	const html = await container.renderToString(ResourcesBySelector, {
		props: { types: ["example"], filterables: ["products"] },
	});
	const island = parse(html).querySelector("astro-island");
	return JSON.stringify(JSON.parse(island!.getAttribute("props")!).facets);
};

test("offers each page's products and its section's product as filters", async () => {
	const facets = await renderFacets();
	expect(facets).toContain("KV");
	expect(facets).toContain("WORKERS");
	// Its only page has no `products` field.
	expect(facets).toContain("R2");
});

test("leaves the listed page's own products alone", async () => {
	await renderFacets();
	const [page] = await getCollection("docs");
	expect(page.data.products).toEqual([{ collection: "directory", id: "kv" }]);
});
