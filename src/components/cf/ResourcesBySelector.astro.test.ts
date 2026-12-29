import reactRenderer from "@astrojs/react/server.js";
import { getCollection } from "astro:content";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test, vi } from "vitest";

import ResourcesBySelector from "./ResourcesBySelector.astro";

vi.mock("astro:content", async (importOriginal) => {
	const directory = ["kv", "workers"].map((id) => ({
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
		],
	};
	return {
		...(await importOriginal<typeof import("astro:content")>()),
		getCollection: async (name: string) => collections[name] ?? [],
		getEntry: async (_: string, id: string) =>
			directory.find((entry) => entry.id === id),
	};
});

test("adds the section's product to the titles, not to the page's own data", async () => {
	const container = await AstroContainer.create();
	container.addServerRenderer({
		name: "@astrojs/react",
		renderer: reactRenderer,
	});
	container.addClientRenderer({
		name: "@astrojs/react",
		entrypoint: "@astrojs/react/client.js",
	});
	const render = async () => {
		const html = await container.renderToString(ResourcesBySelector, {
			props: { types: ["example"], filterables: ["products"] },
		});
		const island = parse(html).querySelector("astro-island");
		return JSON.parse(island!.getAttribute("props")!).facets;
	};

	const facets = JSON.stringify(await render());
	expect(facets).toContain("KV");
	expect(facets).toContain("WORKERS");
	const [page] = await getCollection("docs");
	expect(page.data.products).toEqual([{ collection: "directory", id: "kv" }]);
});
