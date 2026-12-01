import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import Hero from "./Hero.astro";

test("renders cf onboarding CTA and copyable install command without a CLI switcher", async () => {
	const container = await AstroContainer.create();
	const root = parse(await container.renderToString(Hero));
	const section = root.querySelector("#hero");

	expect(section).not.toBeNull();
	expect(section?.querySelector("[data-nb-cli-toggle]")).toBeNull();
	expect(section?.querySelector("[data-nb-cli-variant]")).toBeNull();

	const links = section
		?.querySelectorAll("a[data-nb-button]")
		.map((link) => link.getAttribute("href"));
	expect(links).toEqual(["/fundamentals/get-started/", "/cf/get-started/"]);

	const codeId = "hero-cmd-install-cf";
	expect(section?.querySelector("code")?.id).toBe(codeId);
	expect(section?.querySelector("code")?.textContent?.trim()).toBe(
		"npm install -g cf",
	);
	expect(
		section
			?.querySelector("button[data-copy-target]")
			?.getAttribute("data-copy-target"),
	).toBe(codeId);
});
