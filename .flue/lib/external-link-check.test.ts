import { afterEach, describe, expect, it, vi } from "vitest";
import {
	checkSingleUrl,
	checkUrlBatch,
	EXTERNAL_LINK_CHECK_LABEL,
	EXTERNAL_LINK_CHECK_MARKER,
	EXTERNAL_LINK_CHECK_STATE_KEY,
	externalLinkCheckWrites,
	renderExternalLinkCheckIssueBody,
	shouldTripCircuitBreaker,
	syncExternalLinkCheckIssue,
	type ExternalLinkEntry,
	type LinkCheckResult,
} from "./external-link-check";

function makeEntry(
	url: string,
	product = "workers",
	file = `src/content/docs/${product}/index.mdx`,
	line = 10,
): ExternalLinkEntry {
	return { url, sources: [{ file, line, product }] };
}

function makeResponse(status: number): Response {
	return new Response(null, { status });
}

function makeMemoryBucket(): {
	bucket: R2Bucket;
	store: Map<string, string>;
} {
	const store = new Map<string, string>();
	const bucket = {
		get: vi.fn(async (key: string) => {
			const val = store.get(key);
			if (val === undefined) return null;
			return {
				text: async () => val,
				json: async () => JSON.parse(val),
			};
		}),
		put: vi.fn(async (key: string, value: string) => {
			store.set(key, String(value));
		}),
	} as unknown as R2Bucket;
	return { bucket, store };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("externalLinkCheckWrites", () => {
	it("follows DOCS_FLUE_REVIEW_MODE on replay and DOCS_FLUE_EXTERNAL_LINK_CHECK_MODE on scheduled runs", () => {
		expect(externalLinkCheckWrites({}, true)).toBe(false);
		expect(
			externalLinkCheckWrites({ DOCS_FLUE_REVIEW_MODE: "comment" }, true),
		).toBe(true);
		expect(
			externalLinkCheckWrites(
				{ DOCS_FLUE_EXTERNAL_LINK_CHECK_MODE: "issue" },
				true,
			),
		).toBe(false);

		expect(externalLinkCheckWrites({}, false)).toBe(false);
		expect(
			externalLinkCheckWrites({ DOCS_FLUE_REVIEW_MODE: "comment" }, false),
		).toBe(false);
		expect(
			externalLinkCheckWrites(
				{ DOCS_FLUE_EXTERNAL_LINK_CHECK_MODE: "issue" },
				false,
			),
		).toBe(true);
	});
});

describe("checkSingleUrl", () => {
	const now = () => "2026-01-01T00:00:00.000Z";

	it("returns ok on HEAD 200 without calling GET", async () => {
		const fetchImpl = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				makeResponse(200),
		);
		const res = await checkSingleUrl(makeEntry("https://ok.example.test/a"), {
			fetchImpl: fetchImpl as unknown as typeof fetch,
			now,
		});
		expect(res.outcome).toBe("ok");
		expect(res.status).toBe(200);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("HEAD");
	});

	it("flags 404 and 410 as broken", async () => {
		for (const status of [404, 410]) {
			const fetchImpl = vi.fn(async () => makeResponse(status));
			const res = await checkSingleUrl(
				makeEntry(`https://dead.test/${status}`),
				{
					fetchImpl: fetchImpl as unknown as typeof fetch,
					now,
				},
			);
			expect(res.outcome).toBe("broken");
			expect(res.status).toBe(status);
			expect(res.reason).toBe(`HTTP ${status}`);
		}
	});

	it("falls back to GET on HEAD 404, 405, and 403", async () => {
		const fetch404Ok = vi
			.fn()
			.mockResolvedValueOnce(makeResponse(404))
			.mockResolvedValueOnce(makeResponse(200));
		const res404Ok = await checkSingleUrl(
			makeEntry("https://support.google.com/a/answer/1346934"),
			{
				fetchImpl: fetch404Ok as unknown as typeof fetch,
				now,
			},
		);
		expect(res404Ok.outcome).toBe("ok");
		expect(fetch404Ok).toHaveBeenCalledTimes(2);

		const fetchImpl = vi
			.fn()
			.mockResolvedValueOnce(makeResponse(405))
			.mockResolvedValueOnce(makeResponse(200));
		const res = await checkSingleUrl(makeEntry("https://nohead.test/page"), {
			fetchImpl: fetchImpl as unknown as typeof fetch,
			now,
		});
		expect(res.outcome).toBe("ok");
		expect(fetchImpl).toHaveBeenCalledTimes(2);
		expect(fetchImpl.mock.calls[1]?.[1]?.method).toBe("GET");

		const fetch403 = vi
			.fn()
			.mockResolvedValueOnce(makeResponse(403))
			.mockResolvedValueOnce(makeResponse(403));
		const res403 = await checkSingleUrl(makeEntry("https://waf.test/page"), {
			fetchImpl: fetch403 as unknown as typeof fetch,
			now,
		});
		expect(res403.outcome).toBe("ignored");
		expect(res403.reason).toBe("HTTP 403");
	});

	it("ignores 429, 5xx, timeouts, and redirect loops", async () => {
		const fetch429 = vi.fn(async () => makeResponse(429));
		expect(
			(
				await checkSingleUrl(makeEntry("https://rate.test/"), {
					fetchImpl: fetch429 as unknown as typeof fetch,
					now,
				})
			).outcome,
		).toBe("ignored");

		const fetch503 = vi.fn(async () => makeResponse(503));
		expect(
			(
				await checkSingleUrl(makeEntry("https://down.test/"), {
					fetchImpl: fetch503 as unknown as typeof fetch,
					now,
				})
			).outcome,
		).toBe("ignored");

		const fetchTimeout = vi.fn(async () => {
			const err = new Error("The operation timed out");
			err.name = "TimeoutError";
			throw err;
		});
		const timeoutRes = await checkSingleUrl(makeEntry("https://slow.test/"), {
			fetchImpl: fetchTimeout as unknown as typeof fetch,
			now,
		});
		expect(timeoutRes.outcome).toBe("ignored");
		expect(timeoutRes.reason).toBe("Timeout");

		const fetchRedirects = vi.fn(async () => {
			throw new TypeError("Too many redirects. https://app.docker.com/login");
		});
		const redirectRes = await checkSingleUrl(
			makeEntry("https://app.docker.com/"),
			{
				fetchImpl: fetchRedirects as unknown as typeof fetch,
				now,
			},
		);
		expect(redirectRes.outcome).toBe("ignored");
		expect(redirectRes.reason).toBe("Too many redirects");
	});

	it("flags persistent DNS / network errors as broken after GET fallback", async () => {
		const fetchImpl = vi.fn(async () => {
			throw new TypeError("fetch failed: ENOTFOUND nonexistent.invalid");
		});
		const res = await checkSingleUrl(makeEntry("https://nonexistent.invalid"), {
			fetchImpl: fetchImpl as unknown as typeof fetch,
			now,
		});
		expect(res.outcome).toBe("broken");
		expect(res.status).toBeNull();
		expect(res.reason).toContain("DNS / unreachable");
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});
});

describe("checkUrlBatch", () => {
	it("checks all entries and preserves input order", async () => {
		const entries = [
			makeEntry("https://a.test/1"),
			makeEntry("https://b.test/2"),
			makeEntry("https://c.test/3"),
		];
		const fetchImpl = vi.fn(async (url: string) =>
			makeResponse(url.includes("b.test") ? 404 : 200),
		);
		const results = await checkUrlBatch(entries, {
			concurrency: 2,
			hostDelayMs: 0,
			fetchImpl: fetchImpl as unknown as typeof fetch,
		});
		expect(results.map((r) => [r.url, r.outcome])).toEqual([
			["https://a.test/1", "ok"],
			["https://b.test/2", "broken"],
			["https://c.test/3", "ok"],
		]);
	});
});

describe("shouldTripCircuitBreaker", () => {
	it("only trips when at least 20 URLs were checked and >20% failed", () => {
		expect(shouldTripCircuitBreaker(5, 5)).toBe(false);
		expect(shouldTripCircuitBreaker(19, 19)).toBe(false);
		expect(shouldTripCircuitBreaker(20, 4)).toBe(false);
		expect(shouldTripCircuitBreaker(20, 5)).toBe(true);
		expect(shouldTripCircuitBreaker(1000, 201)).toBe(true);
	});
});

describe("renderExternalLinkCheckIssueBody", () => {
	it("groups broken links by product and truncates cleanly when exceeding maxChars", () => {
		const broken: LinkCheckResult[] = [
			{
				url: "https://dead.test/workers-1",
				outcome: "broken",
				status: 404,
				reason: "HTTP 404",
				checkedAt: "2026-01-01T00:00:00.000Z",
				sources: [
					{
						file: "src/content/docs/workers/get-started.mdx",
						line: 12,
						product: "workers",
					},
				],
			},
			{
				url: "https://dead.test/d1-1",
				outcome: "broken",
				status: 410,
				reason: "HTTP 410",
				checkedAt: "2026-01-01T00:00:00.000Z",
				sources: [
					{
						file: "src/content/docs/d1/index.mdx",
						line: 5,
						product: "d1",
					},
				],
			},
		];

		const full = renderExternalLinkCheckIssueBody({
			runId: "run-1",
			checkedAt: "2026-01-01T00:00:00.000Z",
			commitSha: "abcdef1234567890",
			checkedCount: 100,
			ignoredCount: 3,
			broken,
		});
		expect(full.truncatedCount).toBe(0);
		expect(full.body).toContain(EXTERNAL_LINK_CHECK_MARKER);
		expect(full.body.indexOf("<strong>d1</strong>")).toBeLessThan(
			full.body.indexOf("<strong>workers</strong>"),
		);

		const truncated = renderExternalLinkCheckIssueBody({
			runId: "run-1",
			checkedAt: "2026-01-01T00:00:00.000Z",
			commitSha: "abcdef1234567890",
			checkedCount: 100,
			ignoredCount: 3,
			broken,
			maxChars: 850,
		});
		expect(truncated.truncatedCount).toBeGreaterThan(0);
		expect(truncated.body).toContain("omitted to stay within GitHub");
	});
});

describe("syncExternalLinkCheckIssue", () => {
	const sampleBroken: LinkCheckResult[] = [
		{
			url: "https://dead.test/404",
			outcome: "broken",
			status: 404,
			reason: "HTTP 404",
			checkedAt: "2026-01-01T00:00:00.000Z",
			sources: [
				{
					file: "src/content/docs/workers/index.mdx",
					line: 8,
					product: "workers",
				},
			],
		},
	];

	it("aborts without GitHub calls when circuit breaker trips", async () => {
		const { bucket } = makeMemoryBucket();
		const fetchSpy = vi.spyOn(globalThis, "fetch");
		const broken = Array.from({ length: 6 }, (_, i) => ({
			...sampleBroken[0],
			url: `https://dead.test/${i}`,
		}));

		const res = await syncExternalLinkCheckIssue({
			token: "ghs_test",
			bucket,
			runId: "run-cb",
			checkedAt: "2026-01-01T00:00:00.000Z",
			commitSha: "abc123",
			checkedCount: 20,
			ignoredCount: 0,
			broken,
			dryRun: false,
		});

		expect(res.action).toBe("aborted_circuit_breaker");
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("creates, updates, and closes the single rolling issue across runs", async () => {
		const { bucket, store } = makeMemoryBucket();
		const calls: Array<{ url: string; method: string; body?: unknown }> = [];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input);
			const method = init?.method ?? "GET";
			const body = init?.body ? JSON.parse(String(init.body)) : undefined;
			calls.push({ url, method, body });

			if (method === "GET" && url.includes("state=open")) {
				return new Response(JSON.stringify([]), { status: 200 });
			}
			if (method === "POST" && url.endsWith("/issues")) {
				return new Response(
					JSON.stringify({
						number: 999,
						html_url:
							"https://github.com/cloudflare/cloudflare-docs/issues/999",
					}),
					{ status: 201 },
				);
			}
			if (method === "GET" && url.endsWith("/issues/999")) {
				return new Response(
					JSON.stringify({
						number: 999,
						state: "open",
						title: "External link check: 1 broken link",
						body: EXTERNAL_LINK_CHECK_MARKER,
						labels: [{ name: EXTERNAL_LINK_CHECK_LABEL }],
					}),
					{ status: 200 },
				);
			}
			if (method === "PATCH" && url.endsWith("/issues/999")) {
				return new Response(JSON.stringify({ number: 999 }), { status: 200 });
			}
			throw new Error(`Unexpected fetch: ${method} ${url}`);
		});

		// 1. First run creates the issue.
		const created = await syncExternalLinkCheckIssue({
			token: "ghs_test",
			bucket,
			runId: "run-1",
			checkedAt: "2026-01-01T00:00:00.000Z",
			commitSha: "abc123",
			checkedCount: 50,
			ignoredCount: 0,
			broken: sampleBroken,
			dryRun: false,
		});
		expect(created.action).toBe("created");
		expect(created.issueNumber).toBe(999);
		expect(
			JSON.parse(store.get(EXTERNAL_LINK_CHECK_STATE_KEY)!).issueNumber,
		).toBe(999);

		// 2. Second run updates the existing open issue.
		const updated = await syncExternalLinkCheckIssue({
			token: "ghs_test",
			bucket,
			runId: "run-2",
			checkedAt: "2026-01-08T00:00:00.000Z",
			commitSha: "def456",
			checkedCount: 50,
			ignoredCount: 1,
			broken: sampleBroken,
			dryRun: false,
		});
		expect(updated.action).toBe("updated");
		expect(updated.issueNumber).toBe(999);

		// 3. Third run with 0 broken links closes the issue.
		const closed = await syncExternalLinkCheckIssue({
			token: "ghs_test",
			bucket,
			runId: "run-3",
			checkedAt: "2026-01-15T00:00:00.000Z",
			commitSha: "ghi789",
			checkedCount: 50,
			ignoredCount: 0,
			broken: [],
			dryRun: false,
		});
		expect(closed.action).toBe("closed");
		expect(closed.issueNumber).toBe(999);
		expect(
			JSON.parse(store.get(EXTERNAL_LINK_CHECK_STATE_KEY)!).issueNumber,
		).toBeNull();
		const lastPatch = calls.at(-1);
		expect(lastPatch?.method).toBe("PATCH");
		expect(lastPatch?.body).toMatchObject({
			state: "closed",
			state_reason: "completed",
		});
	});
});
