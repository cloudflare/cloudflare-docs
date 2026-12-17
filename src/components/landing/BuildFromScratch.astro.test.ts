import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import BuildFromScratch from "./BuildFromScratch.astro";

test("renders copyable cf onboarding commands directly without a Wrangler/CF switcher", async () => {
	const container = await AstroContainer.create();
	const root = parse(await container.renderToString(BuildFromScratch));
	const section = root.querySelector("#build");

	expect(section).not.toBeNull();
	expect(section?.hasAttribute("data-nb-cli-preference-scope")).toBe(false);
	expect(section?.querySelector("[data-nb-cli-toggle]")).toBeNull();
	expect(section?.querySelector("[data-nb-cli-variant]")).toBeNull();

	for (const [panelId, expected] of Object.entries({
		compute: {
			command: "npx cf init my-app",
			ctaHref: "/cf/get-started/first-worker/",
		},
		ai: {
			command:
				'npx cf ai run @cf/deepseek-ai/deepseek-v4.1-flash-1214 --prompt "Write a haiku about lava lamps"',
			ctaHref: "/workers-ai/models/",
		},
		storage: {
			command: "npx cf d1 create --name my-database",
			ctaHref: "/d1/get-started/",
		},
		media: {
			command: "npx cf images create --file ./image.png",
			ctaHref: "/images/get-started/introduction/",
		},
	})) {
		const panel = section?.querySelector(`#build-panel-${panelId}`);
		const codeId = `build-cmd-${panelId}`;
		expect(panel?.querySelector("code")?.id).toBe(codeId);
		expect(panel?.querySelector("code")?.textContent?.trim()).toBe(
			expected.command,
		);
		expect(
			panel
				?.querySelector("button[data-copy-target]")
				?.getAttribute("data-copy-target"),
		).toBe(codeId);
		expect(
			panel?.querySelector("a[data-nb-button]")?.getAttribute("href"),
		).toBe(expected.ctaHref);
	}
});
