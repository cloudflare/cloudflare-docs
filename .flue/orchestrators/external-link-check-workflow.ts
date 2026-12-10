/**
 * ExternalLinkCheckWorkflow (`EXTERNAL_LINK_CHECK`): weekly check of external
 * links across docs and partials, with a 24-hour re-check on failures before
 * updating the single rolling GitHub issue.
 */
import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { getInstallationToken } from "../lib/github";
import {
	checkUrlBatch,
	EXTERNAL_LINK_CHECK_BATCH_SIZE,
	EXTERNAL_LINK_CHECK_MANIFEST_KEY,
	externalLinkCheckWrites,
	partitionBatches,
	runArtifactKey,
	syncExternalLinkCheckIssue,
	type ExternalLinkEntry,
	type ExternalLinksManifest,
	type LinkCheckResult,
} from "../lib/external-link-check";

export interface ExternalLinkCheckParams {
	replay?: boolean;
	skipRecheck?: boolean;
	products?: string[];
	urls?: string[];
	manifestKey?: string;
}

export interface ExternalLinkCheckEnv {
	DOCS_FLUE_BUCKET: R2Bucket;
	DOCS_FLUE_REVIEW_MODE?: string;
	DOCS_FLUE_EXTERNAL_LINK_CHECK_MODE?: string;
	[key: string]: unknown;
}

const STEP_CONFIG = {
	retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
	timeout: "10 minutes",
} as const;

async function putJson(
	bucket: R2Bucket,
	key: string,
	data: unknown,
): Promise<void> {
	await bucket.put(key, JSON.stringify(data), {
		httpMetadata: { contentType: "application/json" },
	});
}

async function getJson<T>(bucket: R2Bucket, key: string): Promise<T | null> {
	const obj = await bucket.get(key);
	if (!obj) return null;
	return (await obj.json()) as T;
}

export class ExternalLinkCheckWorkflow extends WorkflowEntrypoint<
	ExternalLinkCheckEnv,
	ExternalLinkCheckParams
> {
	async run(
		event: Readonly<WorkflowEvent<ExternalLinkCheckParams>>,
		step: WorkflowStep,
	): Promise<Record<string, unknown>> {
		const params = event.payload ?? {};
		const replay = params.replay ?? false;
		const skipRecheck = params.skipRecheck ?? replay;
		const runId = event.instanceId;
		const startedAt = event.timestamp.toISOString();
		const writes = externalLinkCheckWrites(this.env, replay);
		const bucket = this.env.DOCS_FLUE_BUCKET;

		const prepared = await step.do("prepare", STEP_CONFIG, async () => {
			let entries: ExternalLinkEntry[] = [];
			let commitSha: string | null = null;

			if (params.urls && params.urls.length > 0) {
				entries = params.urls.map((url) => ({
					url,
					sources: [{ file: "replay", line: 1, product: "replay" }],
				}));
			} else {
				const manifestKey =
					params.manifestKey ?? EXTERNAL_LINK_CHECK_MANIFEST_KEY;
				const manifest = await getJson<ExternalLinksManifest>(
					bucket,
					manifestKey,
				);
				if (!manifest) {
					return {
						missingManifest: true as const,
						manifestKey,
						batchCount: 0,
						totalUrls: 0,
						commitSha: null,
					};
				}
				commitSha = manifest.commitSha;
				entries = manifest.links;

				if (params.products && params.products.length > 0) {
					const allowed = new Set(params.products.map((p) => p.toLowerCase()));
					entries = entries
						.map((entry) => ({
							url: entry.url,
							sources: entry.sources.filter((s) =>
								allowed.has(s.product.toLowerCase()),
							),
						}))
						.filter((entry) => entry.sources.length > 0);
				}
			}

			const batches = partitionBatches(entries, EXTERNAL_LINK_CHECK_BATCH_SIZE);
			await Promise.all(
				batches.map((batch, i) =>
					putJson(
						bucket,
						runArtifactKey(runId, `input-batch-${i}.json`),
						batch,
					),
				),
			);

			return {
				missingManifest: false as const,
				manifestKey: params.manifestKey ?? EXTERNAL_LINK_CHECK_MANIFEST_KEY,
				batchCount: batches.length,
				totalUrls: entries.length,
				commitSha,
			};
		});

		if (prepared.missingManifest) {
			console.warn({
				message: `External link check skipped: manifest not found at ${prepared.manifestKey}`,
				event: "external_link_check",
				runId,
				action: "missing_manifest",
			});
			return {
				runId,
				startedAt,
				finishedAt: new Date().toISOString(),
				skipped: "missing_manifest",
				manifestKey: prepared.manifestKey,
			};
		}

		// Pass 1: check every URL batch.
		for (let i = 0; i < prepared.batchCount; i++) {
			await step.do(`pass1-batch-${i}`, STEP_CONFIG, async () => {
				const batch =
					(await getJson<ExternalLinkEntry[]>(
						bucket,
						runArtifactKey(runId, `input-batch-${i}.json`),
					)) ?? [];
				const results = await checkUrlBatch(batch);
				await putJson(
					bucket,
					runArtifactKey(runId, `pass1-batch-${i}.json`),
					results,
				);
				const broken = results.filter((r) => r.outcome === "broken").length;
				const ignored = results.filter((r) => r.outcome === "ignored").length;
				return { checked: results.length, broken, ignored };
			});
		}

		const pass1Summary = await step.do(
			"collect-pass1",
			STEP_CONFIG,
			async () => {
				const broken: LinkCheckResult[] = [];
				let checkedCount = 0;
				let ignoredCount = 0;

				for (let i = 0; i < prepared.batchCount; i++) {
					const batch =
						(await getJson<LinkCheckResult[]>(
							bucket,
							runArtifactKey(runId, `pass1-batch-${i}.json`),
						)) ?? [];
					checkedCount += batch.length;
					for (const item of batch) {
						if (item.outcome === "broken") broken.push(item);
						else if (item.outcome === "ignored") ignoredCount++;
					}
				}

				await putJson(
					bucket,
					runArtifactKey(runId, "pass1-broken.json"),
					broken,
				);
				const recheckBatches = partitionBatches(
					broken.map((b) => ({ url: b.url, sources: b.sources })),
					EXTERNAL_LINK_CHECK_BATCH_SIZE,
				);
				await Promise.all(
					recheckBatches.map((batch, i) =>
						putJson(
							bucket,
							runArtifactKey(runId, `recheck-input-${i}.json`),
							batch,
						),
					),
				);

				return {
					checkedCount,
					ignoredCount,
					pass1BrokenCount: broken.length,
					recheckBatchCount: recheckBatches.length,
				};
			},
		);

		let confirmedKey = runArtifactKey(runId, "pass1-broken.json");

		if (pass1Summary.pass1BrokenCount > 0 && !skipRecheck) {
			await step.sleep("recheck-delay", "24 hours");

			for (let i = 0; i < pass1Summary.recheckBatchCount; i++) {
				await step.do(`recheck-batch-${i}`, STEP_CONFIG, async () => {
					const batch =
						(await getJson<ExternalLinkEntry[]>(
							bucket,
							runArtifactKey(runId, `recheck-input-${i}.json`),
						)) ?? [];
					const results = await checkUrlBatch(batch);
					await putJson(
						bucket,
						runArtifactKey(runId, `recheck-batch-${i}.json`),
						results,
					);
					return {
						checked: results.length,
						broken: results.filter((r) => r.outcome === "broken").length,
					};
				});
			}

			confirmedKey = runArtifactKey(runId, "confirmed-broken.json");
			await step.do("collect-recheck", STEP_CONFIG, async () => {
				const confirmed: LinkCheckResult[] = [];
				for (let i = 0; i < pass1Summary.recheckBatchCount; i++) {
					const batch =
						(await getJson<LinkCheckResult[]>(
							bucket,
							runArtifactKey(runId, `recheck-batch-${i}.json`),
						)) ?? [];
					for (const item of batch) {
						if (item.outcome === "broken") confirmed.push(item);
					}
				}
				await putJson(bucket, confirmedKey, confirmed);
				return { confirmedBrokenCount: confirmed.length };
			});
		}

		const synced = await step.do("sync-issue", STEP_CONFIG, async () => {
			const confirmed =
				(await getJson<LinkCheckResult[]>(bucket, confirmedKey)) ?? [];
			const checkedAt = new Date().toISOString();
			const token = writes
				? await getInstallationToken(this.env as Record<string, string>)
				: null;

			const result = await syncExternalLinkCheckIssue({
				token,
				bucket,
				runId,
				checkedAt,
				commitSha: prepared.commitSha,
				checkedCount: pass1Summary.checkedCount,
				ignoredCount: pass1Summary.ignoredCount,
				broken: confirmed,
				dryRun: !writes,
			});

			const issueArtifactKey = runArtifactKey(runId, "issue.md");
			const summaryArtifactKey = runArtifactKey(runId, "summary.json");
			await bucket.put(issueArtifactKey, result.renderedBody, {
				httpMetadata: { contentType: "text/markdown; charset=utf-8" },
			});
			await putJson(bucket, summaryArtifactKey, {
				runId,
				startedAt,
				finishedAt: checkedAt,
				commitSha: prepared.commitSha,
				action: result.action,
				dryRun: result.dryRun,
				issueNumber: result.issueNumber,
				checkedCount: result.checkedCount,
				ignoredCount: result.ignoredCount,
				pass1BrokenCount: pass1Summary.pass1BrokenCount,
				brokenCount: result.brokenCount,
				truncatedCount: result.truncatedCount,
				broken: confirmed,
			});

			return {
				action: result.action,
				dryRun: result.dryRun,
				issueNumber: result.issueNumber,
				checkedCount: result.checkedCount,
				ignoredCount: result.ignoredCount,
				pass1BrokenCount: pass1Summary.pass1BrokenCount,
				brokenCount: result.brokenCount,
				truncatedCount: result.truncatedCount,
				issueArtifactKey,
				summaryArtifactKey,
			};
		});

		console.log({
			message: `External link check: ${synced.action} (${synced.brokenCount} broken / ${synced.checkedCount} checked)`,
			event: "external_link_check",
			runId,
			replay,
			...synced,
		});

		return {
			runId,
			startedAt,
			finishedAt: new Date().toISOString(),
			replay,
			skipRecheck,
			commitSha: prepared.commitSha,
			...synced,
		};
	}
}
