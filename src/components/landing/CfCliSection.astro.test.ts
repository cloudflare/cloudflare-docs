import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import CfCliSection from "./CfCliSection.astro";

test("renders cf CLI overview, copyable install command, and onboarding links", async () => {
	const container = await AstroContainer.create();
	const root = parse(await container.renderToString(CfCliSection));
	const section = root.querySelector("#cf-cli");

	expect(section).not.toBeNull();

	const codeId = "cf-cli-cmd-install";
	expect(section?.querySelector("code")?.id).toBe(codeId);
	expect(section?.querySelector("code")?.textContent?.trim()).toBe(
		"npm install -g cf",
	);
	expect(
		section
			?.querySelector("button[data-copy-target]")
			?.getAttribute("data-copy-target"),
	).toBe(codeId);

	const ctaHrefs = section
		?.querySelectorAll("a[data-nb-button]")
		.map((link) => link.getAttribute("href"));
	expect(ctaHrefs).toEqual(["/cf/get-started/", "/cf/"]);

	const workflowHrefs = section
		?.querySelectorAll("a:not([data-nb-button])")
		.map((link) => link.getAttribute("href"));
	expect(workflowHrefs).toEqual([
		"/cf/get-started/first-worker/",
		"/cf/get-started/resources/",
		"/cf/wrangler/",
	]);
});
