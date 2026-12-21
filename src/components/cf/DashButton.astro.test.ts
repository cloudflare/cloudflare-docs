import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import DashButton from "./DashButton.astro";

const url = "/?to=/:account/members";

test("keeps existing dashboard buttons styled as buttons", async () => {
	const container = await AstroContainer.create();
	const root = parse(
		await container.renderToString(DashButton, { props: { url } }),
	);
	const link = root.querySelector("a")!;
	expect(link.getAttribute("href")).toBe(`https://dash.cloudflare.com${url}`);
	expect(link.getAttribute("class")).toContain("rounded-full");
});

test("renders an inline dashboard link with custom text and no button classes", async () => {
	const container = await AstroContainer.create();
	const root = parse(
		await container.renderToString(DashButton, {
			props: { url, inline: true },
			slots: { default: "Account members ↗" },
		}),
	);
	const link = root.querySelector("a")!;
	expect(link.textContent).toBe("Account members ↗");
	expect(link.getAttribute("href")).toBe(`https://dash.cloudflare.com${url}`);
	expect(link.getAttribute("class")).toBeUndefined();
	expect(link.getAttribute("rel")).toBe("noopener noreferrer");
});

test.each([false, true])(
	"rejects unknown routes when inline is %s",
	async (inline) => {
		const container = await AstroContainer.create();
		await expect(
			container.renderToString(DashButton, {
				props: { url: "/?to=/:account/does-not-exist", inline },
			}),
		).rejects.toThrow("[DashButton] No route found");
	},
);
