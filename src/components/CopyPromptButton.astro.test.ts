import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { parse } from "node-html-parser";
import { expect, test } from "vitest";

import CopyPromptButton from "./CopyPromptButton.astro";
import { AGENT_SETUP_PROMPT } from "./agents";

test("preserves the default Cloudflare agent setup prompt", async () => {
	const container = await AstroContainer.create();
	const root = parse(await container.renderToString(CopyPromptButton));
	const button = root.querySelector("button.copy-prompt-btn");

	expect(button?.getAttribute("data-prompt")).toBe(AGENT_SETUP_PROMPT);
	expect(button?.textContent).toContain("Copy prompt");
	expect(button?.textContent).toContain("Prompt copied!");
	// Both labels remain in the same grid cell so the longer translation
	// determines the width before and after copying.
	const labels = button?.querySelector(".grid");
	expect(labels?.children).toHaveLength(2);
	for (const label of labels!.children) {
		expect(label.classList.contains("col-start-1")).toBe(true);
		expect(label.classList.contains("row-start-1")).toBe(true);
		expect(label.classList.contains("hidden")).toBe(false);
	}
	expect(
		button?.querySelector('[role="status"][data-copy-prompt-status]'),
	).not.toBeNull();
});

test("renders a custom prompt without changing the default", async () => {
	const container = await AstroContainer.create();
	const prompt = "Create my first Artifacts repository and verify a Git push.";
	const root = parse(
		await container.renderToString(CopyPromptButton, { props: { prompt } }),
	);

	expect(root.querySelector("button")?.getAttribute("data-prompt")).toBe(
		prompt,
	);
	expect(prompt).not.toBe(AGENT_SETUP_PROMPT);
});

test("preserves multiline prompts and safely escapes attribute contents", async () => {
	const container = await AstroContainer.create();
	const prompt = `Use "cf" & Git.\nDo not execute <script>alert('test')</script>.`;
	const root = parse(
		await container.renderToString(CopyPromptButton, { props: { prompt } }),
	);

	expect(root.querySelector("button")?.getAttribute("data-prompt")).toBe(
		prompt,
	);
	expect(root.querySelector("button script")).toBeNull();
});

test("renders an agent CTA with a stable label and announced copy feedback", async () => {
	const container = await AstroContainer.create();
	const label = "Set up a Monitor with your agent";
	const root = parse(
		await container.renderToString(CopyPromptButton, {
			props: { label, feedback: true, prompt: "Set up a 522 Monitor." },
		}),
	);
	const button = root.querySelector("button")!;

	expect(button.textContent.trim()).toBe(label);
	expect(button.getAttribute("data-copy-feedback")).toBe("true");
	expect(button.querySelector('[role="status"]')).not.toBeNull();
	const icons = button.querySelectorAll("img");
	expect(icons).toHaveLength(8);
	for (const icon of icons) {
		const source = icon.getAttribute("src")!;
		expect(source).toMatch(/^data:image\/svg\+xml,/);
		expect(decodeURIComponent(source.split(",")[1])).toContain("<svg");
		expect(icon.getAttribute("decoding")).toBe("sync");
	}
});

test("renders an optional next-action label without changing default copy labels", async () => {
	const container = await AstroContainer.create();
	const root = parse(
		await container.renderToString(CopyPromptButton, {
			props: {
				label: "Copy prompt for your agent",
				copiedLabel: "Paste into your agent",
				feedback: true,
			},
		}),
	);
	const button = root.querySelector("button")!;
	expect(button.getAttribute("data-copied-label")).toBe(
		"Paste into your agent",
	);
	expect(button.querySelector(".grid")?.textContent).toContain(
		"Copy prompt for your agent",
	);
	expect(button.querySelector(".grid")?.textContent).toContain(
		"Paste into your agent",
	);
	expect(button.querySelector('[role="status"]')).not.toBeNull();
});
