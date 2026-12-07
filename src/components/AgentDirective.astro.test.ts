import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import AgentDirective from "./AgentDirective.astro";

const LLMS_URL = "https://developers.cloudflare.com/workers/llms.txt";
const CF_GUIDE_URL = "https://developers.cloudflare.com/cf/agents/index.md";

test("renders only the documentation index when cfCliGuideUrl is omitted", async () => {
	const container = await AstroContainer.create();
	const root = parse(
		await container.renderToString(AgentDirective, {
			props: { llmsUrl: LLMS_URL },
		}),
	);
	const blockquote = root.querySelector("blockquote.llms-txt-directive");

	expect(blockquote).not.toBeNull();
	expect(blockquote?.getAttribute("aria-hidden")).toBe("true");
	expect(blockquote?.querySelectorAll("p")).toHaveLength(1);

	const text = blockquote?.textContent.replace(/\s+/g, " ").trim();
	expect(text).toContain("Documentation Index");
	expect(text).toContain(LLMS_URL);
	expect(text).not.toContain("Cloudflare CLI");
});

test("includes the cf CLI guidance inside the blockquote when cfCliGuideUrl is set", async () => {
	const container = await AstroContainer.create();
	const root = parse(
		await container.renderToString(AgentDirective, {
			props: { llmsUrl: LLMS_URL, cfCliGuideUrl: CF_GUIDE_URL },
		}),
	);
	const blockquote = root.querySelector("blockquote.llms-txt-directive");

	expect(blockquote).not.toBeNull();
	expect(blockquote?.getAttribute("aria-hidden")).toBe("true");
	expect(blockquote?.querySelectorAll("p")).toHaveLength(2);

	const text = blockquote?.textContent.replace(/\s+/g, " ").trim();
	expect(text).toContain("Documentation Index");
	expect(text).toContain(LLMS_URL);
	expect(text).toContain("Cloudflare CLI (cf)");
	expect(text).toContain('cf cli search "<task>"');
	expect(text).toContain("existing projects with a Wrangler config file");
	expect(text).toContain(CF_GUIDE_URL);
});
