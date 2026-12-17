import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import Image from "./Image.astro";

const src = "~/assets/images/style-guide/images/request-flow.svg";
const dark = "~/assets/images/style-guide/images/request-flow-dark.svg";

async function render(props: Record<string, unknown>) {
	const container = await AstroContainer.create();
	const root = parse(await container.renderToString(Image, { props }));
	return root.querySelectorAll("img");
}

test("renders one image from a path", async () => {
	const images = await render({ src, alt: "A request", class: "wide" });

	expect(images).toHaveLength(1);
	expect(images[0].getAttribute("src")).toContain("request-flow.svg");
	expect(images[0].getAttribute("alt")).toBe("A request");
	expect(images[0].getAttribute("class")).toBe("wide");
	expect(images[0].getAttribute("width")).toBe("520");
});

test("renders a light and a dark image when given a dark version", async () => {
	const images = await render({ src, dark, alt: "A request", class: "wide" });

	expect(images.map((image) => image.getAttribute("class"))).toEqual([
		"wide light-only",
		"wide dark-only",
	]);
	expect(images.map((image) => image.getAttribute("alt"))).toEqual([
		"A request",
		"A request",
	]);
	expect(images[0].getAttribute("src")).toContain("request-flow.svg");
	expect(images[1].getAttribute("src")).toContain("request-flow-dark.svg");
});

test("accepts an imported image", async () => {
	const imported = (
		await import("~/assets/images/style-guide/images/request-flow.svg")
	).default;
	const images = await render({ src: imported, alt: "A request" });

	expect(images).toHaveLength(1);
	expect(images[0].getAttribute("src")).toContain("request-flow.svg");
});

test("names a path it cannot find", async () => {
	await expect(
		render({ src, dark: "~/assets/images/missing.svg", alt: "" }),
	).rejects.toThrow('<Image> cannot find "~/assets/images/missing.svg"');
});
