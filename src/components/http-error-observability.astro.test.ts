import { experimental_AstroContainer as AstroContainer } from "astro/container";
import mdxRenderer from "@astrojs/mdx/server.js";
import { parse } from "node-html-parser";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { components } from "../mdx-components";

import Error520 from "../content/docs/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-520.mdx";
import Error521 from "../content/docs/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-521.mdx";
import Error522 from "../content/docs/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-522.mdx";
import Error523 from "../content/docs/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-523.mdx";
import Error524 from "../content/docs/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524.mdx";
import Observability from "../content/partials/support/http-error-observability.mdx";

// Vitest has no Astro content store. Resolve the real MDX partial rather than
// mocking Render or copying its markup, so its parameter checks still run.
vi.mock("astro:content", async (importOriginal) => {
	const original = await importOriginal<typeof import("astro:content")>();
	const loadPartial = async (id: string) => {
		if (id === "support/http-error-observability") {
			return import("../content/partials/support/http-error-observability.mdx");
		}
		if (id === "support/error-522-observability") {
			return import("../content/partials/support/error-522-observability.mdx");
		}
		throw new Error(`Unexpected test partial: ${id}`);
	};
	return {
		...original,
		getEntry: async (collection: string, id: string) => {
			expect(collection).toBe("partials");
			const partial = await loadPartial(id);
			return { id, collection, data: partial.frontmatter };
		},
		render: async (entry: { id: string }) => ({
			Content: (await loadPartial(entry.id)).Content,
		}),
	};
});

async function createContainer() {
	const container = await AstroContainer.create();
	container.addServerRenderer({ renderer: mdxRenderer });
	return container;
}

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

describe.each([
	{ code: 520, Page: Error520, diagnosis: "origin server logs" },
	{ code: 521, Page: Error521, diagnosis: "firewall" },
	{ code: 522, Page: Error522, diagnosis: undefined },
	{ code: 523, Page: Error523, diagnosis: "routing" },
	{ code: 524, Page: Error524, diagnosis: "read timeouts" },
])("error $code observability callout", ({ code, Page, diagnosis }) => {
	let root: ReturnType<typeof parse>;
	beforeAll(async () => {
		const container = await createContainer();
		root = parse(
			await container.renderToString(Page, {
				props: { components },
				request: new Request(
					`https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-${code}/`,
				),
			}),
		);
	});

	test("keeps the correct incident context in the copied prompt", () => {
		expect(normalize(root.textContent)).toContain(
			"How to catch this error before your visitors do",
		);
		const buttons = root.querySelectorAll("button.copy-prompt-btn");
		expect(buttons).toHaveLength(1);
		const prompt = buttons[0].getAttribute("data-prompt")!;
		expect(prompt).toContain(`I'm investigating ${code} errors`);
		expect(prompt).toContain(`number of HTTP requests returning ${code}`);
		expect(prompt).toContain(
			"https://developers.cloudflare.com/agent-setup/prompt.md",
		);
		expect(prompt).toContain(
			"https://developers.cloudflare.com/observability/logs/",
		);
		if (diagnosis) expect(prompt).toContain(diagnosis);
	});

	test("keeps agent and dashboard monitoring count-based and scoped to the incident", () => {
		const prompt = root
			.querySelector("button.copy-prompt-btn")!
			.getAttribute("data-prompt")!;
		const dashboard = root.querySelector("details")!;
		const agentMonitor = prompt.split("(2)")[1].split("\n\nFirst,")[0];
		const dashboardMonitor =
			dashboard.querySelectorAll("ol > li")[1].textContent;
		for (const text of [normalize(agentMonitor), normalize(dashboardMonitor)]) {
			expect(text).toContain("HTTP Requests → Count rows");
			expect(text).toContain("hostname");
			expect(text).toContain("clientRequestHttpHost");
			expect(text).toContain(`edgeResponseStatus to ${code}`);
			expect(text).toContain("error-count threshold");
			expect(text).toContain("how often to check");
			expect(text).not.toContain("in a time window");
			expect(text).not.toMatch(
				/error rate|percentage|countIf|ACCOUNT_ID|Custom SQL/,
			);
		}
		expect(dashboard.querySelector("pre")).toBeNull();
		expect(
			dashboard.querySelector('a[href*="find-account-and-zone-ids"]'),
		).toBeNull();
		expect(prompt).toContain(
			"if it does not, guide me through the query builder",
		);
		expect(prompt).toContain(
			"Confirm the monitor threshold, averaging window, check frequency, and notification destination before creating it",
		);
	});

	test("keeps agent instructions out of dashboard copy", () => {
		const dashboard = root.querySelector("details")!;
		expect(dashboard).not.toBeNull();
		const text = normalize(dashboard.textContent);
		expect(text).not.toMatch(/ask me|my hosting provider|I'm investigating/i);
		expect(text).toContain(`Edge status code = ${code}`);
		expect(text).toContain(`Monitor ${code} error spikes`);
		if (diagnosis) expect(text).not.toContain(diagnosis);
	});

	test("keeps dashboard links inside their instruction paragraphs", () => {
		const dashboard = root.querySelector("details")!;
		const links = dashboard.querySelectorAll(
			'a[href^="https://dash.cloudflare.com/"]',
		);
		expect(links).toHaveLength(2);
		for (const [index, link] of links.entries()) {
			expect(link.parentNode?.tagName).toBe("P");
			expect(normalize(link.parentNode?.textContent ?? "")).toContain(
				index === 0 ? "In Logs ↗, select" : "In Monitors ↗, create",
			);
		}
		expect(links[0].getAttribute("href")).toBe(
			"https://dash.cloudflare.com/?to=/:account/observability/logs",
		);
		expect(links[1].getAttribute("href")).toBe(
			"https://dash.cloudflare.com/?to=/:account/notifications/custom",
		);
		expect(dashboard.querySelector("p p")).toBeNull();
	});

	test("limits the optional Origin Analytics recommendation to the timeout page", () => {
		const links = root
			.querySelector("details")!
			.querySelectorAll('a[href="/speed/origin-analytics/"]');
		expect(links).toHaveLength(code === 524 ? 1 : 0);
	});
});

test("never renders prompt-only diagnosis in dashboard instructions", async () => {
	const container = await createContainer();
	const diagnosis = "AGENT_ONLY: ask me for private origin evidence.";
	const root = parse(
		await container.renderToString(Observability, {
			props: { errorCode: "523", agentDiagnosis: diagnosis },
		}),
	);
	expect(
		root.querySelector("button.copy-prompt-btn")!.getAttribute("data-prompt"),
	).toContain(diagnosis);
	expect(root.querySelector("details")!.textContent).not.toContain(diagnosis);
});
