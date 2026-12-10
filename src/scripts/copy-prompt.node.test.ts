import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { bindCopyPromptButtons, resolvePrompt } from "./copy-prompt";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
	vi.useFakeTimers();
	writeText.mockReset();
	writeText.mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { clipboard: { writeText } });
});

afterEach(() => {
	document.body.replaceChildren();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function createButton(prompt: string) {
	const button = document.createElement("button");
	button.className = "copy-prompt-btn";
	button.dataset.prompt = prompt;
	document.body.append(button);
	return button;
}

test("copies each button's own prompt and resets its confirmation", async () => {
	const defaultButton = createButton("Set up my Cloudflare agent.");
	const artifactsButton = createButton(
		"Create my Artifacts repository.\nVerify Git.",
	);
	artifactsButton.dataset.tooltip = "Set up your first Artifacts repository";
	bindCopyPromptButtons();

	defaultButton.click();
	artifactsButton.click();
	await Promise.resolve();

	expect(writeText.mock.calls).toEqual([
		[defaultButton.dataset.prompt],
		[artifactsButton.dataset.prompt],
	]);
	expect(artifactsButton.title).toBe(artifactsButton.dataset.tooltip);
	expect(artifactsButton.dataset.copied).toBe("true");
	await vi.advanceTimersByTimeAsync(1500);
	expect(artifactsButton.dataset.copied).toBeUndefined();
});

test("does not register duplicate click handlers after rebinding", async () => {
	const button = createButton("Create my Artifacts repository.");
	bindCopyPromptButtons();
	bindCopyPromptButtons();
	button.click();
	await Promise.resolve();

	expect(writeText).toHaveBeenCalledExactlyOnceWith(button.dataset.prompt);
});

test("binds newly added buttons without rebinding existing buttons", async () => {
	const existingButton = createButton("Default setup.");
	bindCopyPromptButtons();
	const newButton = createButton("Artifacts setup.");
	bindCopyPromptButtons();
	existingButton.click();
	newButton.click();
	await Promise.resolve();

	expect(writeText).toHaveBeenCalledTimes(2);
	expect(writeText).toHaveBeenLastCalledWith(newButton.dataset.prompt);
});

test("does not report success when clipboard access is rejected", async () => {
	writeText.mockRejectedValue(new Error("Clipboard access denied"));
	const button = createButton("Create my Artifacts repository.");
	bindCopyPromptButtons();
	button.click();
	await Promise.resolve();

	expect(button.dataset.copied).toBeUndefined();
	expect(document.querySelector(".tippy-content")?.textContent).toBe(
		"Couldn't copy the prompt. Try again.",
	);
});

test("keeps default success feedback at 1.5 seconds after retrying a failed copy", async () => {
	writeText.mockRejectedValueOnce(new Error("Clipboard access denied"));
	const button = createButton("Investigate my website errors.");
	bindCopyPromptButtons();
	button.click();
	await Promise.resolve();
	expect(document.querySelector("[data-tippy-root]")).not.toBeNull();

	button.click();
	await Promise.resolve();
	expect(button.dataset.copied).toBe("true");
	expect(
		document.querySelector<HTMLElement>("[data-tippy-root]")?.style.visibility,
	).toBe("hidden");
	await vi.advanceTimersByTimeAsync(1499);
	expect(button.dataset.copied).toBe("true");
	await vi.advanceTimersByTimeAsync(1);
	expect(button.dataset.copied).toBeUndefined();
});

function createFeedbackButton(copiedLabel?: string) {
	const button = createButton("Set up my 522 Monitor.");
	button.dataset.copyFeedback = "true";
	if (copiedLabel) button.dataset.copiedLabel = copiedLabel;
	button.innerHTML =
		'<span>Set up a Monitor with your agent</span><span role="status" data-copy-prompt-status></span>';
	bindCopyPromptButtons();
	return { button, status: button.querySelector('[role="status"]')! };
}

test("announces successful copy and retry feedback without replacing the CTA", async () => {
	const { button, status } = createFeedbackButton();
	writeText.mockRejectedValueOnce(new Error("denied"));
	button.click();
	await Promise.resolve();
	expect(status.textContent).toBe("Couldn't copy the prompt. Try again.");
	expect(button.dataset.copied).toBeUndefined();

	button.click();
	await Promise.resolve();
	expect(writeText).toHaveBeenLastCalledWith("Set up my 522 Monitor.");
	expect(status.textContent).toBe("Prompt copied. Paste into your agent.");
	expect(button.firstElementChild?.textContent).toBe(
		"Set up a Monitor with your agent",
	);
	await vi.advanceTimersByTimeAsync(2000);
	expect(status.textContent).toBe("");
});

test("shows the next action only after copy succeeds and retains it for 1.5 seconds", async () => {
	let finishCopy!: () => void;
	writeText.mockImplementationOnce(
		() =>
			new Promise<void>((resolve) => {
				finishCopy = resolve;
			}),
	);
	const { button, status } = createFeedbackButton("Now paste into your agent");
	button.click();
	expect(button.dataset.copied).toBeUndefined();
	finishCopy();
	await Promise.resolve();
	expect(button.dataset.copied).toBe("true");
	expect(status.textContent).toBe("Prompt copied. Paste into your agent.");
	await vi.advanceTimersByTimeAsync(1000);
	expect(button.dataset.copied).toBe("true");
	await vi.advanceTimersByTimeAsync(500);
	expect(button.dataset.copied).toBeUndefined();
	expect(status.textContent).toBe("");
});

test("ignores clicks while copying and resets the feedback timer on another copy", async () => {
	let finishCopy!: () => void;
	writeText.mockImplementationOnce(
		() =>
			new Promise<void>((resolve) => {
				finishCopy = resolve;
			}),
	);
	const { button, status } = createFeedbackButton();
	button.click();
	button.click();
	expect(writeText).toHaveBeenCalledTimes(1);
	finishCopy();
	await Promise.resolve();
	await vi.advanceTimersByTimeAsync(1000);
	button.click();
	await Promise.resolve();
	await vi.advanceTimersByTimeAsync(1000);
	expect(status.textContent).toBe("Prompt copied. Paste into your agent.");
	await vi.advanceTimersByTimeAsync(1000);
	expect(status.textContent).toBe("");
});

test.each([
	"https://developers.cloudflare.com/agents/harnesses/pi/",
	"https://preview.example.com/agents/harnesses/pi/",
	"http://localhost:4321/agents/harnesses/pi/",
])("uses the current page URL on %s", (url) => {
	const prompt = "Read {{pageUrl}}, then deploy my Pi agent.";
	const resolved = resolvePrompt(
		prompt,
		new URL(`${url}?view=full#core-pattern`),
	);
	expect(resolved).toBe(`Read ${url}, then deploy my Pi agent.`);
});
