// @vitest-environment happy-dom
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { afterEach, expect, test } from "vitest";
import { initCatalog } from "./catalog-filter";
import { AGENTS } from "./agents";
import CatalogWithFilter from "./CatalogWithFilter.astro";
import OtherAgents from "./OtherAgents.astro";
import AgentHeader from "./AgentHeader.astro";

test("the catalog keeps match attributes even for agents without capabilities", async () => {
	const container = await AstroContainer.create();
	const empty = {
		...AGENTS[0],
		capabilities: {
			ide: false,
			terminal: false,
			standalone: false,
			cloud: false,
			extension: false,
			open_source: false,
		},
	};
	const multi = {
		...AGENTS[1],
		capabilities: { ...empty.capabilities, terminal: true, cloud: true },
	};
	const agents = [empty, multi];
	const root = parse(
		await container.renderToString(CatalogWithFilter, { props: { agents } }),
	);
	const cards = root.querySelectorAll("[data-agent-grid] > a[data-agent-card]");
	expect(cards.map((card) => card.getAttribute("data-match"))).toEqual([
		"",
		"terminal cloud",
	]);
	for (const [index, agent] of agents.entries()) {
		const card = cards[index];
		expect(card.getAttribute("class")).toContain("[&[hidden]]:hidden");
		expect(card.getAttribute("href")).toBe(`/agent-setup/${agent.slug}/`);
		expect(
			card.querySelectorAll("img").map((img) => img.getAttribute("src")),
		).toEqual(
			["light", "dark"].map(
				(theme) => `/icons/agents/${agent.icon}/${theme}.svg`,
			),
		);
	}
});

test("related cards exclude only the current guide and never participate in filtering", async () => {
	const container = await AstroContainer.create();
	const root = parse(
		await container.renderToString(OtherAgents, {
			props: { currentSlug: "codex" },
		}),
	);
	for (const card of root.querySelectorAll("a"))
		expect(card.getAttribute("class")).not.toContain("[&[hidden]]:hidden");
	expect(root.querySelector("[data-agent-card], [data-match]")).toBeNull();
	expect(root.querySelectorAll("a").map((a) => a.getAttribute("href"))).toEqual(
		AGENTS.filter((a) => a.slug !== "codex").map(
			(a) => `/agent-setup/${a.slug}/`,
		),
	);
});

test("the Codex header shows a badge per active capability", async () => {
	const container = await AstroContainer.create();
	const codex = AGENTS.find((agent) => agent.slug === "codex")!;
	const header = parse(
		await container.renderToString(AgentHeader, { props: { slug: "codex" } }),
	);
	expect(header.querySelectorAll("[data-agent-tooltip]").length).toBe(
		Object.values(codex.capabilities).filter(Boolean).length,
	);
});

async function renderCatalog(agents: typeof AGENTS) {
	const container = await AstroContainer.create();
	const fixture = document.createElement("div");
	fixture.innerHTML = await container.renderToString(CatalogWithFilter, {
		props: { agents },
	});
	const root = fixture.querySelector<HTMLElement>("[data-agent-catalog]")!;
	initCatalog(root);
	return root;
}

afterEach(() => {
	window.history.replaceState({}, "", "/");
});

test("the catalog restores workflow from the URL and syncs cards and controls", async () => {
	window.history.replaceState({}, "", "/agent-setup/?workflow=terminal");
	const root = await renderCatalog(AGENTS);
	for (const filter of [
		"terminal",
		"ide",
		"cloud",
		"extension",
		"all",
	] as const) {
		if (filter !== "terminal")
			root
				.querySelector<HTMLButtonElement>(`[data-filter="${filter}"]`)!
				.click();
		expect(window.location.search).toBe(
			filter === "all" ? "" : `?workflow=${filter}`,
		);
		const pressed = root.querySelectorAll<HTMLElement>(
			'[data-filter][aria-pressed="true"]',
		);
		expect(Array.from(pressed, (chip) => chip.dataset.filter)).toEqual([
			filter,
		]);
		const visible = root.querySelectorAll<HTMLAnchorElement>(
			"[data-agent-card]:not([hidden])",
		);
		const expected = AGENTS.filter(
			(agent) => filter === "all" || agent.capabilities[filter],
		);
		expect(Array.from(visible, (a) => a.getAttribute("href"))).toEqual(
			expected.map((agent) => `/agent-setup/${agent.slug}/`),
		);
		expect(root.querySelector<HTMLElement>("[data-filter-empty]")!.hidden).toBe(
			expected.length > 0,
		);
	}
});

test("clear filter restores the catalog when no agents match", async () => {
	const agents = [
		{
			...AGENTS[0],
			capabilities: { ...AGENTS[0].capabilities, terminal: false },
		},
	];
	const root = await renderCatalog(agents);
	root.querySelector<HTMLButtonElement>('[data-filter="terminal"]')!.click();
	const empty = root.querySelector<HTMLElement>("[data-filter-empty]")!;
	const card = root.querySelector<HTMLElement>("[data-agent-card]")!;
	expect(empty.hidden).toBe(false);
	expect(card.hidden).toBe(true);
	root.querySelector<HTMLButtonElement>("[data-clear-filter]")!.click();
	expect(empty.hidden).toBe(true);
	expect(card.hidden).toBe(false);
	expect(window.location.search).toBe("");
});

test.each(["open_source", "bogus"])(
	"ignores a workflow without a filter button (%s)",
	async (workflow) => {
		window.history.replaceState({}, "", "/agent-setup/?workflow=" + workflow);
		const root = await renderCatalog(AGENTS);
		expect(
			root.querySelector('[data-filter="all"]')?.getAttribute("aria-pressed"),
		).toBe("true");
		expect(
			root.querySelectorAll("[data-agent-card]:not([hidden])"),
		).toHaveLength(AGENTS.length);
	},
);
