import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import Hero from "./Hero.astro";

test("renders cf CLI CTA without a CLI switcher or inline install command", async () => {
	const container = await AstroContainer.create();
	const root = parse(await container.renderToString(Hero));
	const section = root.querySelector("#hero");

	expect(section).not.toBeNull();
	expect(section?.querySelector("[data-nb-cli-toggle]")).toBeNull();
	expect(section?.querySelector("[data-nb-cli-variant]")).toBeNull();
	expect(section?.querySelector("code")).toBeNull();

	const linkButtons = section?.querySelectorAll("a[data-nb-button]") ?? [];
	expect(linkButtons.map((link) => link.getAttribute("href"))).toEqual([
		"/fundamentals/get-started/",
		"/cf/get-started/",
	]);
	expect(linkButtons[1]?.textContent?.trim()).toBe("Get started with cf CLI");
});
