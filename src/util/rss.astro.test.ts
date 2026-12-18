import { describe, expect, test } from "vitest";

import { dropDarkImages } from "./rss";

describe("dropDarkImages", () => {
	test("keeps the light image of a themed pair", () => {
		const html =
			'<p><img src="/a.png" alt="A" class="light-only"><img src="/a.dark.png" alt="A" class="dark-only"></p>';

		expect(dropDarkImages(html)).toBe(
			'<p><img src="/a.png" alt="A" class="light-only"></p>',
		);
	});

	test("finds the class whatever surrounds it", () => {
		expect(
			dropDarkImages(
				`<img alt="A > B" src="/a.dark.png" class="zoom dark-only wide"><img class='dark-only' src='/b.dark.png'>`,
			),
		).toBe("");
	});

	test.each([
		'<img src="/a.png" alt="dark-only">',
		'<img src="/a.png" class="darker">',
		'<img src="/a.png" class="not-dark-only">',
		'<img src="/a.png" data-class="dark-only">',
		'<img src="/a.png">',
	])("leaves other images alone: %s", (html) => {
		expect(dropDarkImages(html)).toBe(html);
	});
});
