const FILTER_PARAM = "workflow";

export function initCatalog(root: HTMLElement) {
	const chips = root.querySelectorAll<HTMLButtonElement>("[data-filter]");
	const cards = root.querySelectorAll<HTMLElement>("[data-agent-card]");
	const emptyEl = root.querySelector<HTMLElement>("[data-filter-empty]");
	const clearBtn = root.querySelector<HTMLButtonElement>("[data-clear-filter]");

	const applyFilter = (filter: string) => {
		let visible = 0;

		cards.forEach((card) => {
			const matches =
				filter === "all" ||
				(card.dataset.match?.split(/\s+/).includes(filter) ?? false);
			card.hidden = !matches;
			if (matches) visible++;
		});

		// Chip active state (drives Tailwind `aria-pressed:` styling)
		chips.forEach((chip) => {
			const isActive = chip.dataset.filter === filter;
			chip.setAttribute("aria-pressed", String(isActive));
		});

		// Empty state
		if (emptyEl) emptyEl.hidden = visible > 0;

		// URL sync
		const url = new URL(window.location.href);
		if (filter === "all") url.searchParams.delete(FILTER_PARAM);
		else url.searchParams.set(FILTER_PARAM, filter);
		window.history.replaceState({}, "", url.toString());
	};

	// Wire up chips
	chips.forEach((chip) => {
		chip.addEventListener("click", () => {
			const filter = chip.dataset.filter;
			if (filter) applyFilter(filter);
		});
	});

	// "Clear filter" button in empty state
	clearBtn?.addEventListener("click", () => applyFilter("all"));

	// Read initial filter from URL
	const params = new URLSearchParams(window.location.search);
	const initial = params.get(FILTER_PARAM);
	if (
		initial &&
		Array.from(chips).some((chip) => chip.dataset.filter === initial)
	) {
		applyFilter(initial);
	}
}
