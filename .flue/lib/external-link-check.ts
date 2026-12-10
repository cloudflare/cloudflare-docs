import {
	createIssue,
	getIssue,
	listOpenIssuesByLabel,
	REPO,
	updateIssue,
} from "./github";

export interface ExternalLinkSource {
	file: string;
	line: number;
	product: string;
}

export interface ExternalLinkEntry {
	url: string;
	sources: ExternalLinkSource[];
}

export interface ExternalLinksManifest {
	version: 1;
	commitSha: string | null;
	generatedAt: string;
	filesScanned: number;
	links: ExternalLinkEntry[];
}

export type LinkCheckOutcome = "ok" | "broken" | "ignored";

export interface LinkCheckResult {
	url: string;
	outcome: LinkCheckOutcome;
	status: number | null;
	reason: string;
	checkedAt: string;
	sources: ExternalLinkSource[];
}

export interface ExternalLinkCheckState {
	issueNumber: number | null;
	lastRunId: string | null;
	lastRunAt: string | null;
	lastBrokenCount: number;
}

export interface ExternalLinkCheckSyncResult {
	action: "created" | "updated" | "closed" | "noop" | "aborted_circuit_breaker";
	dryRun: boolean;
	issueNumber: number | null;
	brokenCount: number;
	checkedCount: number;
	ignoredCount: number;
	truncatedCount: number;
	renderedBody: string;
}

export const EXTERNAL_LINK_CHECK_MARKER =
	"<!-- cloudflare-docs-flue-external-link-check -->";
export const EXTERNAL_LINK_CHECK_LABEL = "external-link-check";
export const EXTERNAL_LINK_CHECK_MANIFEST_KEY =
	"external-link-check/manifest.json";
export const EXTERNAL_LINK_CHECK_STATE_KEY = "external-link-check/state.json";

export const EXTERNAL_LINK_CHECK_BATCH_SIZE = 75;
export const EXTERNAL_LINK_CHECK_CONCURRENCY = 10;
export const EXTERNAL_LINK_CHECK_TIMEOUT_MS = 10_000;
export const CIRCUIT_BREAKER_MIN_CHECKED = 20;
export const CIRCUIT_BREAKER_FAILURE_RATIO = 0.2;
export const MAX_ISSUE_BODY_CHARS = 55_000;

const USER_AGENT =
	"cloudflare-docs-external-link-check/1.0 (+https://developers.cloudflare.com)";

const HEAD_FALLBACK_STATUSES = new Set([400, 403, 404, 405, 501]);

export function runArtifactKey(runId: string, name: string): string {
	return `external-link-check/runs/${runId}/${name}`;
}

export function externalLinkCheckWrites(
	env: {
		DOCS_FLUE_REVIEW_MODE?: string;
		DOCS_FLUE_EXTERNAL_LINK_CHECK_MODE?: string;
	},
	replay: boolean,
): boolean {
	if (replay) return env.DOCS_FLUE_REVIEW_MODE === "comment";
	return env.DOCS_FLUE_EXTERNAL_LINK_CHECK_MODE === "issue";
}

function classifyHttpStatus(status: number): {
	outcome: LinkCheckOutcome;
	reason: string;
} {
	if (status >= 200 && status < 400) {
		return { outcome: "ok", reason: `HTTP ${status}` };
	}
	if (status === 404 || status === 410) {
		return { outcome: "broken", reason: `HTTP ${status}` };
	}
	return { outcome: "ignored", reason: `HTTP ${status}` };
}

function isIgnoredNetworkError(error: unknown): string | null {
	if (!(error instanceof Error)) return null;
	const name = error.name.toLowerCase();
	const msg = error.message.toLowerCase();
	if (
		name === "aborterror" ||
		name === "timeouterror" ||
		msg.includes("timed out") ||
		msg.includes("aborted")
	) {
		return "Timeout";
	}
	if (msg.includes("too many redirects")) {
		return "Too many redirects";
	}
	return null;
}

function summarizeFetchError(error: unknown): string {
	const raw = error instanceof Error ? error.message : String(error);
	const compact = raw.replace(/\s+/g, " ").trim().slice(0, 120);
	return compact ? `DNS / unreachable (${compact})` : "DNS / unreachable";
}

async function fetchStatus(
	url: string,
	method: "HEAD" | "GET",
	fetchImpl: typeof fetch,
	timeoutMs: number,
): Promise<number> {
	const res = await fetchImpl(url, {
		method,
		redirect: "follow",
		headers: {
			"User-Agent": USER_AGENT,
			Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
		},
		signal: AbortSignal.timeout(timeoutMs),
	});
	// Always cancel the response body so Workers do not hold open sockets.
	await res.body?.cancel().catch(() => {});
	return res.status;
}

/**
 * Check one external URL using HEAD with GET fallback on 400/403/405/501.
 * Flags 404, 410, and persistent DNS/connection errors as `broken`.
 * Ignores 403/429/5xx and timeouts to avoid bot-protection noise.
 */
export async function checkSingleUrl(
	entry: ExternalLinkEntry,
	options: {
		fetchImpl?: typeof fetch;
		timeoutMs?: number;
		now?: () => string;
	} = {},
): Promise<LinkCheckResult> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const timeoutMs = options.timeoutMs ?? EXTERNAL_LINK_CHECK_TIMEOUT_MS;
	const checkedAt = (options.now ?? (() => new Date().toISOString()))();

	let status: number | null = null;
	try {
		status = await fetchStatus(entry.url, "HEAD", fetchImpl, timeoutMs);
		if (HEAD_FALLBACK_STATUSES.has(status)) {
			status = await fetchStatus(entry.url, "GET", fetchImpl, timeoutMs);
		}
	} catch (error) {
		const ignoredReason = isIgnoredNetworkError(error);
		if (ignoredReason) {
			return {
				url: entry.url,
				outcome: "ignored",
				status: null,
				reason: ignoredReason,
				checkedAt,
				sources: entry.sources,
			};
		}
		// Some hosts drop HEAD connections cleanly; try GET once before flagging broken.
		try {
			status = await fetchStatus(entry.url, "GET", fetchImpl, timeoutMs);
		} catch (getError) {
			const ignoredGetReason = isIgnoredNetworkError(getError);
			if (ignoredGetReason) {
				return {
					url: entry.url,
					outcome: "ignored",
					status: null,
					reason: ignoredGetReason,
					checkedAt,
					sources: entry.sources,
				};
			}
			return {
				url: entry.url,
				outcome: "broken",
				status: null,
				reason: summarizeFetchError(getError),
				checkedAt,
				sources: entry.sources,
			};
		}
	}

	const { outcome, reason } = classifyHttpStatus(status);
	return {
		url: entry.url,
		outcome,
		status,
		reason,
		checkedAt,
		sources: entry.sources,
	};
}

function hostOf(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return "";
	}
}

/**
 * Check a batch of URLs with bounded concurrency and light per-host spacing.
 */
export async function checkUrlBatch(
	entries: ExternalLinkEntry[],
	options: {
		concurrency?: number;
		hostDelayMs?: number;
		timeoutMs?: number;
		fetchImpl?: typeof fetch;
		now?: () => string;
	} = {},
): Promise<LinkCheckResult[]> {
	const concurrency = Math.max(
		1,
		options.concurrency ?? EXTERNAL_LINK_CHECK_CONCURRENCY,
	);
	const hostDelayMs = options.hostDelayMs ?? 200;
	const results: LinkCheckResult[] = new Array(entries.length);
	const lastHostHit = new Map<string, number>();
	let cursor = 0;

	async function worker(): Promise<void> {
		while (true) {
			const idx = cursor++;
			if (idx >= entries.length) return;
			const entry = entries[idx];

			if (hostDelayMs > 0) {
				const host = hostOf(entry.url);
				if (host) {
					const last = lastHostHit.get(host) ?? 0;
					const wait = last + hostDelayMs - Date.now();
					if (wait > 0) {
						await new Promise((resolve) => setTimeout(resolve, wait));
					}
					lastHostHit.set(host, Date.now());
				}
			}

			results[idx] = await checkSingleUrl(entry, {
				fetchImpl: options.fetchImpl,
				timeoutMs: options.timeoutMs,
				now: options.now,
			});
		}
	}

	const workerCount = Math.min(concurrency, entries.length);
	await Promise.all(Array.from({ length: workerCount }, () => worker()));
	return results;
}

export function partitionBatches<T>(items: T[], batchSize: number): T[][] {
	const batches: T[][] = [];
	for (let i = 0; i < items.length; i += batchSize) {
		batches.push(items.slice(i, i + batchSize));
	}
	return batches;
}

export function shouldTripCircuitBreaker(
	checkedCount: number,
	brokenCount: number,
): boolean {
	if (checkedCount < CIRCUIT_BREAKER_MIN_CHECKED) return false;
	return brokenCount / checkedCount > CIRCUIT_BREAKER_FAILURE_RATIO;
}

function escapeTableCell(text: string): string {
	return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function shortSourceLabel(file: string, line: number): string {
	const short = file
		.replace(/^src\/content\/docs\//, "")
		.replace(/^src\/content\//, "");
	return `${short}:${line}`;
}

function formatSourceLinks(
	sources: ExternalLinkSource[],
	commitSha: string | null,
): string {
	const ref = commitSha ?? "production";
	const shown = sources.slice(0, 3).map((src) => {
		const label = shortSourceLabel(src.file, src.line);
		const href = `https://github.com/${REPO}/blob/${ref}/${src.file}#L${src.line}`;
		return `[${escapeTableCell(label)}](${href})`;
	});
	if (sources.length > 3) {
		shown.push(`+${sources.length - 3} more`);
	}
	return shown.join("<br>");
}

export function renderExternalLinkCheckIssueBody(params: {
	runId: string;
	checkedAt: string;
	commitSha: string | null;
	checkedCount: number;
	ignoredCount: number;
	broken: LinkCheckResult[];
	maxChars?: number;
}): { body: string; truncatedCount: number } {
	const maxChars = params.maxChars ?? MAX_ISSUE_BODY_CHARS;
	const commitText = params.commitSha
		? `\`${params.commitSha.slice(0, 10)}\``
		: "`production`";

	const headerLines = [
		EXTERNAL_LINK_CHECK_MARKER,
		"",
		"Automated external link check for `cloudflare/cloudflare-docs`.",
		"",
		`- **Last checked:** ${params.checkedAt}`,
		`- **Commit:** ${commitText}`,
		`- **Checked URLs:** ${params.checkedCount}`,
		`- **Confirmed broken (404 / 410 / DNS):** ${params.broken.length}`,
		`- **Ignored (403 / 429 / 5xx / timeout):** ${params.ignoredCount}`,
		`- **Run ID:** \`${params.runId}\``,
		"",
	];

	if (params.broken.length === 0) {
		headerLines.push("No broken external links found.");
		return { body: headerLines.join("\n"), truncatedCount: 0 };
	}

	// Group broken links by product directory (each link appears under every product that references it).
	const byProduct = new Map<
		string,
		Array<{ result: LinkCheckResult; sources: ExternalLinkSource[] }>
	>();
	for (const result of params.broken) {
		const sourcesByProduct = new Map<string, ExternalLinkSource[]>();
		for (const src of result.sources) {
			const product = src.product || "other";
			let list = sourcesByProduct.get(product);
			if (!list) {
				list = [];
				sourcesByProduct.set(product, list);
			}
			list.push(src);
		}
		if (sourcesByProduct.size === 0) {
			sourcesByProduct.set("other", []);
		}
		for (const [product, sources] of sourcesByProduct.entries()) {
			let list = byProduct.get(product);
			if (!list) {
				list = [];
				byProduct.set(product, list);
			}
			list.push({ result, sources });
		}
	}

	const products = [...byProduct.keys()].sort((a, b) => {
		if (a === "other") return 1;
		if (b === "other") return -1;
		return a.localeCompare(b);
	});

	let body = headerLines.join("\n") + "\n";
	let truncatedCount = 0;
	const footerReserve = 300;

	for (const product of products) {
		const items = byProduct
			.get(product)!
			.sort((a, b) => a.result.url.localeCompare(b.result.url));
		const sectionOpen = `<details>\n<summary><strong>${escapeTableCell(product)}</strong> (${items.length})</summary>\n\n| Status | URL | Source |\n| --- | --- | --- |\n`;
		const sectionClose = "\n</details>\n\n";

		const rows: string[] = [];
		let projected = body.length + sectionOpen.length + sectionClose.length;

		for (const item of items) {
			const row = `| ${escapeTableCell(item.result.reason)} | ${escapeTableCell(item.result.url)} | ${formatSourceLinks(item.sources, params.commitSha)} |\n`;
			if (projected + row.length > maxChars - footerReserve) {
				truncatedCount++;
				continue;
			}
			rows.push(row);
			projected += row.length;
		}

		if (rows.length > 0) {
			body += sectionOpen + rows.join("") + sectionClose;
		}
	}

	if (truncatedCount > 0) {
		body += `\n> **Note:** ${truncatedCount} additional broken link entries were omitted to stay within GitHub's issue size limit. Full results are stored in R2 under \`${runArtifactKey(params.runId, "summary.json")}\`.\n`;
	}

	return { body: body.trimEnd() + "\n", truncatedCount };
}

export async function readExternalLinkCheckState(
	bucket: R2Bucket,
): Promise<ExternalLinkCheckState> {
	const obj = await bucket.get(EXTERNAL_LINK_CHECK_STATE_KEY);
	if (!obj) {
		return {
			issueNumber: null,
			lastRunId: null,
			lastRunAt: null,
			lastBrokenCount: 0,
		};
	}
	return (await obj.json()) as ExternalLinkCheckState;
}

export async function writeExternalLinkCheckState(
	bucket: R2Bucket,
	state: ExternalLinkCheckState,
): Promise<void> {
	await bucket.put(
		EXTERNAL_LINK_CHECK_STATE_KEY,
		JSON.stringify(state, null, 2),
		{
			httpMetadata: { contentType: "application/json" },
		},
	);
}

async function findOpenTrackingIssue(
	token: string,
	state: ExternalLinkCheckState,
): Promise<number | null> {
	if (state.issueNumber != null) {
		try {
			const existing = await getIssue(token, state.issueNumber);
			if (
				existing.state === "open" &&
				(existing.body ?? "").includes(EXTERNAL_LINK_CHECK_MARKER)
			) {
				return existing.number;
			}
		} catch {
			// Fall through to label search if the stored issue was deleted or inaccessible.
		}
	}

	const openIssues = await listOpenIssuesByLabel(
		token,
		EXTERNAL_LINK_CHECK_LABEL,
	);
	const matched = openIssues.find((issue) =>
		(issue.body ?? "").includes(EXTERNAL_LINK_CHECK_MARKER),
	);
	return matched?.number ?? null;
}

export async function syncExternalLinkCheckIssue(params: {
	token: string | null;
	bucket: R2Bucket;
	runId: string;
	checkedAt: string;
	commitSha: string | null;
	checkedCount: number;
	ignoredCount: number;
	broken: LinkCheckResult[];
	dryRun: boolean;
}): Promise<ExternalLinkCheckSyncResult> {
	const {
		token,
		bucket,
		runId,
		checkedAt,
		commitSha,
		checkedCount,
		ignoredCount,
		broken,
		dryRun,
	} = params;

	const { body: renderedBody, truncatedCount } =
		renderExternalLinkCheckIssueBody({
			runId,
			checkedAt,
			commitSha,
			checkedCount,
			ignoredCount,
			broken,
		});

	if (shouldTripCircuitBreaker(checkedCount, broken.length)) {
		return {
			action: "aborted_circuit_breaker",
			dryRun,
			issueNumber: null,
			brokenCount: broken.length,
			checkedCount,
			ignoredCount,
			truncatedCount,
			renderedBody,
		};
	}

	const title = `External link check: ${broken.length} broken link${broken.length === 1 ? "" : "s"}`;

	if (dryRun || !token) {
		return {
			action: broken.length > 0 ? "created" : "noop",
			dryRun: true,
			issueNumber: null,
			brokenCount: broken.length,
			checkedCount,
			ignoredCount,
			truncatedCount,
			renderedBody,
		};
	}

	const state = await readExternalLinkCheckState(bucket);
	const openIssueNumber = await findOpenTrackingIssue(token, state);

	if (broken.length === 0) {
		if (openIssueNumber != null) {
			await updateIssue(token, openIssueNumber, {
				title: "External link check: 0 broken links",
				body: renderedBody,
				state: "closed",
				state_reason: "completed",
			});
			await writeExternalLinkCheckState(bucket, {
				issueNumber: null,
				lastRunId: runId,
				lastRunAt: checkedAt,
				lastBrokenCount: 0,
			});
			return {
				action: "closed",
				dryRun: false,
				issueNumber: openIssueNumber,
				brokenCount: 0,
				checkedCount,
				ignoredCount,
				truncatedCount,
				renderedBody,
			};
		}
		await writeExternalLinkCheckState(bucket, {
			issueNumber: null,
			lastRunId: runId,
			lastRunAt: checkedAt,
			lastBrokenCount: 0,
		});
		return {
			action: "noop",
			dryRun: false,
			issueNumber: null,
			brokenCount: 0,
			checkedCount,
			ignoredCount,
			truncatedCount,
			renderedBody,
		};
	}

	if (openIssueNumber != null) {
		await updateIssue(token, openIssueNumber, {
			title,
			body: renderedBody,
		});
		await writeExternalLinkCheckState(bucket, {
			issueNumber: openIssueNumber,
			lastRunId: runId,
			lastRunAt: checkedAt,
			lastBrokenCount: broken.length,
		});
		return {
			action: "updated",
			dryRun: false,
			issueNumber: openIssueNumber,
			brokenCount: broken.length,
			checkedCount,
			ignoredCount,
			truncatedCount,
			renderedBody,
		};
	}

	const created = await createIssue(token, {
		title,
		body: renderedBody,
		labels: [EXTERNAL_LINK_CHECK_LABEL],
	});
	await writeExternalLinkCheckState(bucket, {
		issueNumber: created.number,
		lastRunId: runId,
		lastRunAt: checkedAt,
		lastBrokenCount: broken.length,
	});
	return {
		action: "created",
		dryRun: false,
		issueNumber: created.number,
		brokenCount: broken.length,
		checkedCount,
		ignoredCount,
		truncatedCount,
		renderedBody,
	};
}
