/**
 * Wires ApiExample. The language tabs save the reader's language under the
 * API reference code rail's key, so a language picked in either opens first in
 * the other. The response peek opens in place, and closing it keeps its button
 * where the reader clicked.
 */
import { initTabs, mount } from "@cloudflare/nimbus-docs/client";

const LANGUAGE_KEY = "nb-api-code-rail__lang";

mount("[data-nb-api-example-langs]", (container) => {
	const tabs = initTabs({
		container,
		tabSelector: "[data-nb-ax-tab]",
		panelSelector: "[data-nb-ax-panel]",
		sync: { key: LANGUAGE_KEY, getLabel: (tab) => tab.dataset.nbAxLang ?? "" },
	});
	return () => tabs.destroy();
});

mount("[data-nb-ax-peek]", (peek) => {
	const button = peek.querySelector<HTMLButtonElement>("[data-nb-ax-more]");
	const box = peek.querySelector<HTMLElement>(".nb-ax-box");
	if (!button || !box) return () => {};

	const toggle = () => {
		const open = peek.dataset.open !== "true";
		const from = box.offsetHeight;
		const buttonTop = button.getBoundingClientRect().top;
		peek.dataset.open = String(open);
		button.setAttribute("aria-expanded", String(open));
		if (!open) {
			window.scrollBy({
				top: button.getBoundingClientRect().top - buttonTop,
				behavior: "instant",
			});
			return;
		}
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		box.animate(
			[{ height: `${from}px` }, { height: `${box.offsetHeight}px` }],
			{
				duration: 280,
				easing: "cubic-bezier(0.2, 0, 0, 1)",
			},
		);
	};
	button.addEventListener("click", toggle);
	return () => button.removeEventListener("click", toggle);
});
