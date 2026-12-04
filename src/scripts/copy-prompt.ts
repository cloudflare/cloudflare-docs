import tippy from "tippy.js";

export function resolvePrompt(prompt: string, pageUrl: URL): string {
	const currentPage = new URL(pageUrl.pathname, pageUrl.origin).href;
	return prompt.replaceAll("{{pageUrl}}", currentPage);
}

export function bindCopyPromptButtons() {
	document
		.querySelectorAll<HTMLButtonElement>(".copy-prompt-btn")
		.forEach((button) => {
			if (button.dataset.bound === "true") return;
			button.dataset.bound = "true";

			const tooltip = button.dataset.tooltip;
			if (tooltip) button.setAttribute("title", tooltip);
			const feedback = button.dataset.copyFeedback
				? tippy(button, {
						trigger: "manual",
						placement: "top",
						appendTo: () => document.body,
						allowHTML: false,
						maxWidth: 280,
					})
				: undefined;
			const status = button.querySelector<HTMLElement>(
				"[data-copy-prompt-status]",
			);
			let copying = false;
			let resetTimer: ReturnType<typeof setTimeout> | undefined;

			const showFeedback = (message: string) => {
				if (resetTimer) clearTimeout(resetTimer);
				feedback?.setContent(message);
				feedback?.show();
				if (status) status.textContent = message;
				resetTimer = setTimeout(
					() => {
						delete button.dataset.copied;
						feedback?.hide();
						if (status) status.textContent = "";
					},
					feedback ? 2000 : 1500,
				);
			};

			button.addEventListener("click", async () => {
				if (copying) return;
				copying = true;
				try {
					await navigator.clipboard.writeText(
						resolvePrompt(
							button.dataset.prompt ?? "",
							new URL(window.location.href),
						),
					);
				} catch {
					delete button.dataset.copied;
					showFeedback("Couldn't copy the prompt. Try again.");
					return;
				} finally {
					copying = false;
				}
				button.dataset.copied = "true";
				showFeedback("Prompt copied. Paste into your agent.");
			});
		});
}
