import { afterEach, describe, expect, test, vi } from "vitest";
import { generateRedirectsEvaluator } from "redirects-in-workers";

const evaluate = (
	evaluator: ReturnType<typeof generateRedirectsEvaluator>,
	path: string,
) => evaluator(new Request(`https://example.com${path}`), null as any);

describe("redirects evaluator", () => {
	afterEach(() => vi.unstubAllGlobals());

	test("does not recompile dynamic rules per request", async () => {
		const evaluator = generateRedirectsEvaluator(
			"/a/* /b/:splat 301\n/c/* /d/:splat 302",
		);

		const compile = vi.fn();
		vi.stubGlobal(
			"RegExp",
			class extends RegExp {
				constructor(pattern: string | RegExp, flags?: string) {
					super(pattern, flags);
					compile(pattern);
				}
			},
		);

		const first = await evaluate(evaluator, "/a/one/");
		const second = await evaluate(evaluator, "/c/two/?q=1");
		const miss = await evaluate(evaluator, "/e/");

		expect(first?.headers.get("location")).toBe("/b/one/");
		expect(second?.headers.get("location")).toBe("/d/two/?q=1");
		expect(miss).toBeNull();
		expect(compile).not.toHaveBeenCalled();
	});
});
