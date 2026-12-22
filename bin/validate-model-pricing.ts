/**
 * Read-only validation of model pricing, including optional API snapshots
 * and reviewed usage evidence. No model files or billing resources are changed.
 */
import { parseArgs } from "node:util";
import path from "node:path";
import {
	collectModelPricing,
	comparePricingSnapshots,
	isRecord,
	type ModelRecord,
	type PricingCollection,
	type PricingIssue,
} from "../src/util/models/pricing-validation";
import { validateMeteringEvidence } from "../src/util/models/pricing-table";
import {
	collectionCoverage,
	newPricingIssues,
	pricingChanges,
	readPricingFile,
	readPricingInputs,
	sha256,
	validateInputs,
} from "./pricing-validation-inputs";

// The existing fetch-ai-models.js uses the same public endpoint. Unlike that
// updater, this command only reads data and does not write model JSON files.
const LEGACY_API = "https://ai-cloudflare-com.pages.dev/api/models";
const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;

const options = {
	json: { type: "boolean" },
	base: { type: "string" },
	"as-of": { type: "string" },
	"legacy-api": { type: "boolean" },
	"legacy-snapshot": { type: "string" },
	"catalog-snapshot": { type: "string" },
	"runtime-evidence": { type: "string" },
	"fail-on-review": { type: "boolean" },
	help: { type: "boolean", short: "h" },
} as const;

function decodeSnapshot(bytes: Buffer) {
	if (bytes.length > MAX_SNAPSHOT_BYTES)
		throw new Error("JSON snapshot exceeds 32 MiB.");
	return {
		payload: JSON.parse(bytes.toString("utf8")) as unknown,
		sha256: sha256(bytes),
		retrievedAt: new Date().toISOString(),
	};
}

async function readJson(file: string) {
	return decodeSnapshot(await readPricingFile(file, MAX_SNAPSHOT_BYTES));
}

function snapshotItems(
	payload: unknown,
	collection: PricingCollection,
): unknown[] {
	const items = Array.isArray(payload)
		? payload
		: isRecord(payload)
			? payload[collection === "legacy" ? "models" : "result"]
			: undefined;
	if (!Array.isArray(items) || items.length === 0)
		throw new Error("Expected a nonempty " + collection + " API model export.");
	if (
		isRecord(payload) &&
		((payload.success !== undefined && payload.success !== true) ||
			(payload.errors !== undefined &&
				(!Array.isArray(payload.errors) || payload.errors.length > 0)))
	)
		throw new Error("API export reports failure or contains errors.");
	return items;
}

/** The formats already supported by the model fetchers. Exclude private and
 * explicitly deprecated entries, without including their contents in reports. */
export function snapshotRecords(
	payload: unknown,
	collection: PricingCollection,
	now: Date,
): ModelRecord[] {
	const items = snapshotItems(payload, collection);
	const records: ModelRecord[] = [];
	for (const [index, item] of items.entries()) {
		if (isRecord(item) && item.private === true) continue;
		if (isRecord(item)) {
			const legacyDate = Array.isArray(item.properties)
				? item.properties.find(
						(prop) =>
							isRecord(prop) && prop.property_id === "planned_deprecation_date",
					)?.value
				: undefined;
			const end =
				collection === "legacy"
					? legacyDate
					: isRecord(item.metadata)
						? item.metadata.planned_deprecation_date
						: undefined;
			if (typeof end === "string" && Date.parse(end) < now.getTime()) continue;
		}
		records.push({
			source: collection + "-api-snapshot:" + (index + 1),
			data: item,
		});
	}
	if (!records.length)
		throw new Error("API export contains no eligible public models.");
	return records;
}

/** Metadata is advisory unless internally inconsistent. Retrieval time is not source freshness. */
export function snapshotIntegrity(
	payload: unknown,
	collection: PricingCollection,
	retrievedAt: Date,
) {
	const envelope = isRecord(payload) ? payload : undefined;
	const items = snapshotItems(payload, collection);
	const issues: PricingIssue[] = [];
	const review = (code: string, detail: string) =>
		issues.push({
			severity: "review",
			code,
			source: collection + "-api-snapshot",
			detail,
		});
	const received = items.length;
	let pagination: "reported-complete" | "partial" | "unknown" = "unknown";
	let expected: number | null = null;
	const info = envelope?.result_info;
	if (info !== undefined && info !== null) {
		if (!isRecord(info)) throw new Error("Invalid API pagination metadata.");
		for (const key of ["count", "total_count", "page", "per_page"] as const) {
			const value = info[key];
			if (
				value !== undefined &&
				(typeof value !== "number" ||
					!Number.isSafeInteger(value) ||
					value < (key === "page" || key === "per_page" ? 1 : 0))
			)
				throw new Error("Invalid API pagination metadata: " + key + ".");
		}
		if (
			(info.count !== undefined && info.count !== received) ||
			(typeof info.total_count === "number" && info.total_count < received) ||
			(typeof info.per_page === "number" && info.per_page < received)
		)
			throw new Error("API pagination counts contradict the model array.");
		expected = typeof info.total_count === "number" ? info.total_count : null;
		if (
			(expected !== null && expected > received) ||
			(typeof info.page === "number" && info.page > 1)
		)
			pagination = "partial";
		else if (expected === received && info.page === 1)
			pagination = "reported-complete";
	}
	if (pagination === "partial")
		review(
			"partial-snapshot",
			"API pagination indicates a partial export; compare available rates only.",
		);
	if (pagination === "unknown")
		review(
			"snapshot-completeness-unknown",
			"API export does not establish completeness.",
		);
	let capturedAt: string | null = null;
	let freshness: "declared-recent" | "stale" | "unknown" = "unknown";
	const stamp = envelope?.snapshot_at;
	if (stamp === undefined)
		review(
			"snapshot-freshness-unknown",
			"No declared snapshot_at timestamp; source freshness is unverified.",
		);
	else {
		if (
			typeof stamp !== "string" ||
			!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(
				stamp,
			) ||
			!Number.isFinite(Date.parse(stamp))
		)
			throw new Error("Invalid API snapshot timestamp.");
		const age = retrievedAt.getTime() - Date.parse(stamp);
		if (age < 0) throw new Error("API snapshot timestamp is in the future.");
		capturedAt = new Date(stamp).toISOString();
		freshness = age > 24 * 60 * 60 * 1000 ? "stale" : "declared-recent";
		if (freshness === "stale")
			review("stale-snapshot", "Declared snapshot is more than 24 hours old.");
	}
	return { received, expected, pagination, capturedAt, freshness, issues };
}

async function fetchLegacySnapshot() {
	const response = await fetch(LEGACY_API, {
		method: "GET",
		signal: AbortSignal.timeout(30_000),
		headers: { Accept: "application/json" },
		redirect: "error",
	});
	if (!response.ok || !response.body)
		throw new Error("Public model API returned HTTP " + response.status + ".");
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_SNAPSHOT_BYTES)
				throw new Error("API snapshot exceeds 32 MiB.");
			chunks.push(value);
		}
	} finally {
		await reader.cancel();
	}
	return decodeSnapshot(Buffer.concat(chunks));
}

function parseOptions(args: string[]) {
	return parseArgs({
		args,
		options,
		strict: true,
		allowPositionals: false,
	}).values;
}

type ValidationOptions = ReturnType<typeof parseOptions>;
type PricingInputs = Awaited<ReturnType<typeof readPricingInputs>>;
type Validation = ReturnType<typeof validateInputs>;

function validationDate(values: ValidationOptions): Date | null {
	if (values.help) {
		console.log(
			"Usage: pnpm run validate:pricing [--json] [--as-of ISO timestamp] [--base Git revision]\n" +
				"  [--legacy-api | --legacy-snapshot file] [--catalog-snapshot file]\n" +
				"  [--runtime-evidence file] [--fail-on-review]\n\n" +
				"For machine-readable output, run pnpm exec tsx bin/validate-model-pricing.ts --json.\n" +
				"Default: offline validation of local model JSON and Workers AI pricing.\n" +
				"API: optional public GET or exported model snapshots, read-only.\n" +
				"CI: --base compares with a Git revision, offline; only new issues affect the gate.\n" +
				"Runtime: optional reviewed usage evidence; never runs inference.\n" +
				"Exit 1 for contradictions/invalid input; review items are advisory unless\n" +
				"--fail-on-review is supplied.",
		);
		return null;
	}
	if (values["legacy-api"] && values["legacy-snapshot"])
		throw new Error("Choose either --legacy-api or --legacy-snapshot.");
	for (const name of [
		"base",
		"as-of",
		"legacy-snapshot",
		"catalog-snapshot",
		"runtime-evidence",
	] as const) {
		if (values[name] !== undefined && !values[name].trim())
			throw new Error("Expected a nonempty value for --" + name + ".");
	}
	if (
		values.base &&
		(values["legacy-api"] ||
			values["legacy-snapshot"] ||
			values["catalog-snapshot"] ||
			values["runtime-evidence"])
	)
		throw new Error(
			"--base is an offline regression check; run API or evidence comparisons separately.",
		);
	const now = values["as-of"] ? new Date(values["as-of"]) : new Date();
	if (!Number.isFinite(now.getTime()))
		throw new Error("Invalid --as-of timestamp.");

	return now;
}

async function checkApiSnapshots(
	values: ValidationOptions,
	{ legacy, catalog }: PricingInputs,
	now: Date,
	directory: string,
) {
	const checks: {
		collection: PricingCollection;
		mode: "file-export" | "public-get";
		retrievedAt: string;
		payloadSha256: string;
		models: number;
		ratesCompared: number;
		localRatesWithoutMatch: number;
		integrity: Omit<ReturnType<typeof snapshotIntegrity>, "issues">;
	}[] = [];
	const issues: PricingIssue[] = [];
	for (const collection of ["legacy", "catalog"] as const) {
		const file =
			collection === "legacy"
				? values["legacy-snapshot"]
				: values["catalog-snapshot"];
		if (!file && !(collection === "legacy" && values["legacy-api"])) continue;
		const input = file
			? await readJson(path.resolve(directory, file))
			: await fetchLegacySnapshot();
		const { payload } = input;
		const { issues: integrityIssues, ...integrity } = snapshotIntegrity(
			payload,
			collection,
			new Date(input.retrievedAt),
		);
		issues.push(...integrityIssues);
		const snapshot = collectModelPricing(
			snapshotRecords(payload, collection, now),
			collection,
		);
		const comparison = comparePricingSnapshots(
			collection === "legacy" ? legacy : catalog,
			snapshot,
		);
		issues.push(...snapshot.issues, ...comparison.issues);
		checks.push({
			collection,
			mode: file ? "file-export" : "public-get",
			retrievedAt: input.retrievedAt,
			payloadSha256: input.sha256,
			models: snapshot.models.length,
			ratesCompared: comparison.compared,
			localRatesWithoutMatch:
				(collection === "legacy" ? legacy : catalog).rates.length -
				comparison.compared,
			integrity,
		});
	}
	return { checks, issues };
}

async function checkUsageEvidence(
	values: ValidationOptions,
	table: Validation["table"],
	directory: string,
) {
	const file = values["runtime-evidence"];
	if (!file)
		return { runtime: "NOT_RUN" as const, issues: [] as PricingIssue[] };
	const evidence = await readJson(path.resolve(directory, file));
	const check = validateMeteringEvidence(
		evidence.payload,
		table.rates,
		table.neuronUsdPer1000,
	);
	return {
		runtime: {
			ratesCompared: check.compared,
			mode: "reviewed-evidence-only" as const,
			payloadSha256: evidence.sha256,
		},
		issues: check.issues,
	};
}

function createReport(
	values: ValidationOptions,
	checkedAt: string,
	now: Date,
	inputs: PricingInputs,
	validation: Validation,
	baseline: PricingInputs | null,
	api: Awaited<ReturnType<typeof checkApiSnapshots>>,
	evidence: Awaited<ReturnType<typeof checkUsageEvidence>>,
) {
	const { legacy, catalog } = inputs;
	const { table } = validation;
	const issues = [...validation.issues, ...api.issues, ...evidence.issues];
	const previous = baseline ? validateInputs(baseline, now) : null;
	const apiChecks = api.checks;
	const runtime = evidence.runtime;
	const errors = issues.filter((issue) => issue.severity === "error").length;
	const review = issues.length - errors;
	const introduced = previous
		? newPricingIssues(previous.issues, issues)
		: issues;
	const newErrors = introduced.filter(
		(issue) => issue.severity === "error",
	).length;
	const newReview = introduced.length - newErrors;
	const failed =
		newErrors > 0 || (values["fail-on-review"] === true && newReview > 0);
	const changes =
		baseline && previous
			? pricingChanges(baseline, previous.table, inputs, table)
			: [];
	return {
		reportVersion: 2,
		checkedAt,
		source: inputs.source,
		gate: {
			mode: baseline ? "regression" : "all",
			status: failed ? "FAIL" : "PASS",
			blockingErrors: newErrors,
			blockingReviews: values["fail-on-review"] ? newReview : 0,
			newErrors: baseline ? newErrors : null,
			existingErrors: baseline ? errors - newErrors : null,
			newReview: baseline ? newReview : null,
			existingReview: baseline ? review - newReview : null,
		},
		baseline: baseline
			? { source: baseline.source, changes, newIssues: introduced }
			: null,
		asOf: now.toISOString(),
		neuronUsdPer1000: table.neuronUsdPer1000,
		status: errors ? "FAIL" : review ? "REVIEW" : "PASS",
		counts: {
			legacyModels: legacy.models.length,
			catalogModels: catalog.models.length,
			legacyRates: legacy.rates.length,
			catalogDisplayRates: catalog.rates.filter(
				(rate) => rate.scope === "catalog",
			).length,
			providerRates: catalog.rates.filter((rate) => rate.scope === "provider")
				.length,
			providerRatesCompared: catalog.providerRatesCompared,
			documentedRows: table.rows,
			neuronConversionsCompared: table.compared,
			metadataRatesCompared: table.metadataCompared,
			errors,
			review,
		},
		coverage: {
			legacy: collectionCoverage(legacy),
			catalog: collectionCoverage(catalog),
			documentation: {
				rows: table.rows,
				rowsWithRates: table.rowsWithRates,
				rowsWithoutRates: table.rows - table.rowsWithRates,
				parsedRates: table.rates.length,
				conversionsCompared: table.compared,
				activeRates: table.activeDocumentedRates,
				metadataCompared: table.metadataCompared,
				activeRatesWithoutMetadataMatch:
					table.activeDocumentedRates - table.metadataCompared,
				legacyRatesWithoutDocumentedMatch:
					table.legacyRatesWithoutDocumentedMatch,
			},
			providers: {
				structuredRatesSeen: catalog.providerRatesSeen,
				rawComparisons: catalog.providerRatesCompared,
				structuredRatesWithoutRawComparison:
					catalog.providerRatesSeen - catalog.providerRatesCompared,
				thresholds: catalog.thresholds.length,
			},
		},
		api: apiChecks.length ? apiChecks : "NOT_RUN",
		runtime,
		issues,
	};
}

function printReport(
	report: ReturnType<typeof createReport>,
	json: boolean | undefined,
) {
	if (json) console.log(JSON.stringify(report, null, 2));
	else {
		console.log(
			"Model pricing validation: " +
				report.status +
				" (gate: " +
				report.gate.status +
				")",
		);
		console.log("Source: " + JSON.stringify(report.source));
		console.log(
			"Checked at: " + report.checkedAt + " (as of " + report.asOf + ")",
		);
		console.log("Gate: " + JSON.stringify(report.gate));
		console.log("Coverage: " + JSON.stringify(report.coverage));
		if (report.baseline) {
			console.log("Base: " + report.baseline.source.revision);
			for (const change of report.baseline.changes)
				console.log("[change] " + JSON.stringify(change));
		}
		for (const [key, count] of Object.entries(report.counts))
			console.log("  " + key + ": " + count);
		console.log("API: " + JSON.stringify(report.api));
		console.log("Runtime: " + JSON.stringify(report.runtime));
		const newSet = new Set(report.baseline?.newIssues ?? report.issues);
		for (const issue of report.issues) {
			const line =
				"[" +
				(report.baseline && !newSet.has(issue) ? "existing " : "") +
				issue.severity +
				"] " +
				issue.code +
				" " +
				issue.source +
				(issue.model ? " (" + issue.model + ")" : "") +
				": " +
				issue.detail +
				(issue.suggestion ? " " + issue.suggestion : "");
			console.log(line.replace(/[\r\n]+/g, " "));
		}
	}
}

/** Run the same command against an explicit checkout, without changing global cwd. */
export async function runPricingValidation(
	args: string[],
	directory = process.cwd(),
): Promise<number> {
	const values = parseOptions(args);
	const now = validationDate(values);
	if (!now) return 0;
	const checkedAt = new Date().toISOString();
	const inputs = await readPricingInputs(undefined, directory);
	const validation = validateInputs(inputs, now);
	const baseline = values.base
		? await readPricingInputs(values.base, directory)
		: null;
	const api = await checkApiSnapshots(values, inputs, now, directory);
	const evidence = await checkUsageEvidence(
		values,
		validation.table,
		directory,
	);
	const report = createReport(
		values,
		checkedAt,
		now,
		inputs,
		validation,
		baseline,
		api,
		evidence,
	);
	printReport(report, values.json);
	return report.gate.status === "FAIL" ? 1 : 0;
}

if (import.meta.main) {
	runPricingValidation(process.argv.slice(2))
		.then((code) => {
			process.exitCode = code;
		})
		.catch((error: unknown) => {
			// Avoid echoing raw JSON/API response bodies, which may contain secrets.
			console.error(
				"Pricing validation could not complete: " +
					(error instanceof SyntaxError
						? "Invalid JSON or command syntax."
						: error instanceof Error
							? error.message
							: "Unknown error."),
			);
			process.exitCode = 1;
		});
}
