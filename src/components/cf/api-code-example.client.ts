import { initTabs, mount, writeUrlParam } from "@cloudflare/nimbus-docs/client";

const rails = new Set<(language: string) => void>();

function initCodeRail(container: HTMLElement): () => void {
	const select = container.querySelector<HTMLSelectElement>(
		"[data-nb-choice-select]",
	);
	const panels = Array.from(
		container.querySelectorAll<HTMLElement>("[data-nb-choice-panel]"),
	);
	const key = container.dataset.nbChoice;
	const parameter = container.dataset.nbChoiceParam;
	if (!select || panels.length === 0 || !key) return () => {};

	const panelFor = (id: string) =>
		panels.find((panel) => panel.dataset.nbChoicePanel === id);
	const languageOf = (panel: HTMLElement) =>
		(
			panel.dataset.nbChoiceKind ??
			panel.dataset.nbChoicePanel ??
			""
		).toLowerCase();
	const firstFor = (language: string) =>
		panels.find((panel) => languageOf(panel) === language.toLowerCase());

	const show = (panel: HTMLElement | undefined) => {
		if (!panel) return;
		for (const candidate of panels) candidate.hidden = candidate !== panel;
		const id = panel.dataset.nbChoicePanel ?? "";
		if (select.value !== id) select.value = id;
	};
	const showLanguage = (language: string) => {
		const current = panelFor(select.value);
		if (current && languageOf(current) === language.toLowerCase()) return;
		show(firstFor(language));
	};
	rails.add(showLanguage);

	const onChange = () => {
		const panel = panelFor(select.value);
		if (!panel) return;
		show(panel);
		const language = languageOf(panel);
		for (const apply of rails) {
			if (apply !== showLanguage) apply(language);
		}
		try {
			localStorage.setItem(key, language);
		} catch {
			// localStorage may be unavailable.
		}
		if (parameter) writeUrlParam(parameter, select.value);
	};
	select.addEventListener("change", onChange);

	const onStorage = (event: StorageEvent) => {
		if (event.key === key && event.newValue) showLanguage(event.newValue);
	};
	window.addEventListener("storage", onStorage);

	return () => {
		rails.delete(showLanguage);
		select.removeEventListener("change", onChange);
		window.removeEventListener("storage", onStorage);
	};
}

mount("[data-nb-lang-picker]", initCodeRail);

function initResponseToggle(container: HTMLElement): () => void {
	const instance = initTabs({
		container,
		tabSelector: "[data-nb-resp-trigger]",
		panelSelector: "[data-nb-resp-panel]",
	});
	return () => instance.destroy();
}

mount("[data-nb-resp-toggle]", initResponseToggle);
