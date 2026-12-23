import { expect, test } from "vitest";

import { collections } from "../content.config";
import { DATA_COLLECTIONS } from "./incremental-cache";

test("every data collection is part of the docs cache key", () => {
	const tracked = ["docs", "partials", "changelog"];
	const pageScoped = ["fields"];
	expect([...DATA_COLLECTIONS, ...pageScoped].sort()).toEqual(
		Object.keys(collections)
			.filter((name) => !tracked.includes(name))
			.sort(),
	);
});
