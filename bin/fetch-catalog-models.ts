/**
 * Imports model data from the Unified Catalog and saves as JSON files.
 *
 * Usage:
 *
 *   Option 1: Import from a local JSON file (exported from dashboard)
 *     npx tsx bin/fetch-catalog-models.ts --file catalog-export.json
 *
 *   Option 2: Fetch from API
 *     CLOUDFLARE_API_TOKEN=xxx CLOUDFLARE_ACCOUNT_ID=yyy npx tsx bin/fetch-catalog-models.ts
 *
 *   The API fetch uses two passes:
 *     1. Paginated list endpoint to get all model IDs
 *     2. Individual detail endpoint for each model (has full examples, schemas, code snippets)
 *   It then writes the provider catalog (names, icons) to
 *   src/content/catalog-providers/providers.json.
 *
 *   Set CF_API_BASE_URL to override the API base (defaults to https://api.cloudflare.com).
 *
 * To export from the dashboard:
 *   1. Open browser devtools Network tab
 *   2. Go to Workers AI > Models in the dashboard
 *   3. Find the request to /ai/catalog/models
 *   4. Copy the response JSON and save to a file
 *   5. Run: npx tsx bin/fetch-catalog-models.ts --file your-export.json
 */

import fs from "node:fs";
import path from "node:path";
import {
	hasMoreCatalogModels,
	mapConcurrentOrdered,
} from "./catalog-import-utils";

interface CatalogModel {
	model_id: string;
	provider_id: string | null;
	name: string;
	description: string;
	task: string;
	tags: string[];
	context_length: number | null;
	max_output_tokens: number | null;
	supports_async: boolean;
	// Zero Data Retention. Optional because older catalog API responses
	// omit the field entirely — declaring it here keeps `JSON.stringify`
	// round-trips type-safe rather than relying on the cast hole at the
	// JSON-write step.
	zdr?: boolean;
	zdr_comment?: string | null;
	// In-page notice surfaced on the model detail page. Same round-trip
	// rationale as `zdr` above — declaring the shape here keeps the
	// JSON-write path type-checked rather than relying on the cast hole.
	banner?: {
		title?: string;
		text: string;
		severity: string;
		dismissible?: boolean;
		link?: { url: string; label: string };
	} | null;
	// Request-format identifiers the model accepts at the API layer.
	request_formats?: string[] | null;
	examples: Array<{
		name: string;
		description?: string;
		input: Record<string, unknown>;
		output: Record<string, unknown>;
	}>;
	default_example?: {
		input?: Record<string, unknown>;
		output?: Record<string, unknown>;
	};
	code_snippets?: Array<{
		label: string;
		code: string;
	}>;
	schema?: {
		input?: Record<string, unknown>;
		output?: Record<string, unknown>;
	};
	metadata: Record<string, unknown>;
	external_info: string | null;
	terms: string | null;
	cover_image_url: string | null;
	schema_version: string | null;
	private?: boolean;
	created_at?: string;
	updated_at?: string;
	pricing?: Record<string, unknown>;
	// Providers that serve the model, in routing order. `provider` is the ID
	// used in `cf-aig-allowed-providers`.
	model_providers?: Array<{
		provider: string;
		pricing: Record<string, unknown> | null;
		rates?: Array<{
			key: string | null;
			label: string | null;
			description: string | null;
			rates: Array<{
				key: string;
				label: string;
				unit: string | null;
				value: number;
			}>;
		}> | null;
	}> | null;
}

/** An entry from `/ai/catalog/providers`: display name, aliases, and icons. */
interface CatalogProvider {
	id: string;
	name: string;
	aliases: string[];
	website_url: string | null;
	description: string | null;
	icons: Record<string, string | null> | null;
}

interface CatalogListResponse {
	success: boolean;
	result: CatalogModel[];
	result_info?: {
		count: number;
		page: number;
		per_page: number;
		total_count: number;
	};
	errors?: Array<{ message: string }>;
}

interface CatalogDetailResponse {
	success: boolean;
	result: CatalogModel;
	errors?: Array<{ message: string }>;
}

const OUTPUT_DIR = path.join(process.cwd(), "src/content/catalog-models");
const PROVIDERS_FILE = path.join(
	process.cwd(),
	"src/content/catalog-providers/providers.json",
);
const API_BASE_URL =
	process.env.CF_API_BASE_URL || "https://api.cloudflare.com";
const PER_PAGE = 100;
const CONCURRENCY = 5;

function getPlannedDeprecationDate(model: CatalogModel): string | undefined {
	const metadata = model.metadata as Record<string, unknown> | undefined;
	const value = metadata?.planned_deprecation_date;
	return typeof value === "string" ? value : undefined;
}

function isDeprecated(model: CatalogModel): boolean {
	const plannedDeprecationDate = getPlannedDeprecationDate(model);
	if (!plannedDeprecationDate) {
		return false;
	}

	const timestamp = new Date(plannedDeprecationDate).getTime();
	return !Number.isNaN(timestamp) && Date.now() > timestamp;
}

function parseArgs(): { file?: string } {
	const args = process.argv.slice(2);
	const fileIndex = args.indexOf("--file");
	if (fileIndex !== -1 && args[fileIndex + 1]) {
		return { file: args[fileIndex + 1] };
	}
	return {};
}

async function loadFromFile(filePath: string): Promise<CatalogModel[]> {
	console.log(`Loading models from file: ${filePath}`);

	if (!fs.existsSync(filePath)) {
		console.error(`Error: File not found: ${filePath}`);
		process.exit(1);
	}

	const content = fs.readFileSync(filePath, "utf-8");
	const data = JSON.parse(content) as CatalogListResponse | CatalogModel[];

	// Handle both array format and API response format
	let models: CatalogModel[];
	if (Array.isArray(data)) {
		models = data;
	} else if (data.result) {
		models = data.result;
	} else {
		console.error(
			"Error: Unrecognized file format. Expected array or API response with 'result' field.",
		);
		process.exit(1);
	}

	const publicModels = models.filter((m) => !m.private);
	const activeModels = publicModels.filter((m) => !isDeprecated(m));
	const skippedPrivate = models.length - publicModels.length;
	const skippedDeprecated = publicModels.length - activeModels.length;
	const skippedNotes = [
		skippedPrivate > 0 ? `${skippedPrivate} private skipped` : null,
		skippedDeprecated > 0 ? `${skippedDeprecated} deprecated skipped` : null,
	]
		.filter(Boolean)
		.join(", ");
	console.log(
		`  Loaded ${models.length} models${skippedNotes ? ` (${skippedNotes})` : ""}`,
	);
	return activeModels;
}

function getApiHeaders(token: string): Record<string, string> {
	return {
		Authorization: `Bearer ${token}`,
		"Content-Type": "application/json",
	};
}

async function fetchModelList(
	accountId: string,
	token: string,
): Promise<string[]> {
	const modelIds: string[] = [];
	let page = 1;
	let hasMore = true;
	let modelsSeen = 0;

	console.log("Fetching model list from Unified Catalog API...");
	console.log(`  Base URL: ${API_BASE_URL}`);

	while (hasMore) {
		const url = `${API_BASE_URL}/client/v4/accounts/${accountId}/ai/catalog/models?page=${page}&per_page=${PER_PAGE}`;

		const response = await fetch(url, {
			headers: getApiHeaders(token),
		});

		if (!response.ok) {
			console.error(
				`API request failed: ${response.status} ${response.statusText}`,
			);
			const text = await response.text();
			console.error(text);
			process.exit(1);
		}

		const data = (await response.json()) as CatalogListResponse;

		if (!data.success) {
			console.error("API returned error:", data.errors);
			process.exit(1);
		}

		let skippedPrivate = 0;
		for (const model of data.result) {
			if (model.private) {
				skippedPrivate++;
				continue;
			}
			modelIds.push(model.model_id);
		}

		const { count, total_count } = data.result_info!;
		modelsSeen += data.result.length;
		const privateNote =
			skippedPrivate > 0 ? ` (${skippedPrivate} private skipped)` : "";
		console.log(
			`  Page ${page}: ${count} models (${modelsSeen}/${total_count})${privateNote}`,
		);

		hasMore = hasMoreCatalogModels(modelsSeen, total_count, data.result.length);
		page++;
	}

	return modelIds;
}

async function fetchModelDetail(
	accountId: string,
	token: string,
	modelId: string,
): Promise<CatalogModel | null> {
	const encoded = encodeURIComponent(modelId);
	const url = `${API_BASE_URL}/client/v4/accounts/${accountId}/ai/catalog/models/${encoded}`;

	const response = await fetch(url, {
		headers: getApiHeaders(token),
	});

	if (!response.ok) {
		console.error(`  Failed to fetch ${modelId}: ${response.status}`);
		return null;
	}

	const data = (await response.json()) as CatalogDetailResponse;

	if (!data.success) {
		console.error(`  Error fetching ${modelId}:`, data.errors);
		return null;
	}

	return data.result;
}

async function fetchFromApi(): Promise<CatalogModel[]> {
	const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
	const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;

	if (!API_TOKEN || !ACCOUNT_ID) {
		console.error(
			"Error: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID environment variables are required",
		);
		console.error(
			"\nAlternatively, use --file to import from a local JSON export:",
		);
		console.error(
			"  npx tsx bin/fetch-catalog-models.ts --file catalog-export.json",
		);
		process.exit(1);
	}

	// Pass 1: get all model IDs from the list endpoint
	const modelIds = await fetchModelList(ACCOUNT_ID, API_TOKEN);
	console.log(
		`\nFetching ${modelIds.length} model details (concurrency: ${CONCURRENCY})...`,
	);

	// Pass 2: fetch full details for each model
	const results = await mapConcurrentOrdered(
		modelIds,
		CONCURRENCY,
		async (modelId) => {
			try {
				return await fetchModelDetail(ACCOUNT_ID, API_TOKEN, modelId);
			} catch (error) {
				console.error(`  Failed to fetch ${modelId}:`, error);
				return null;
			}
		},
		(fetched) =>
			process.stdout.write(`\r  ${fetched}/${modelIds.length} models fetched`),
	);

	const models: CatalogModel[] = [];
	const failed: string[] = [];
	for (let index = 0; index < results.length; index++) {
		const result = results[index];
		if (result) models.push(result);
		else failed.push(modelIds[index]);
	}

	console.log();

	if (failed.length > 0) {
		console.log(`  Failed: ${failed.length} models`);
		for (const id of failed) {
			console.log(`    - ${id}`);
		}
	}

	return models;
}

/**
 * Fetches the provider catalog, which gives the display names and icons for
 * the provider IDs in `model_providers`. Returns `null` on failure so the
 * committed file stays as it is.
 */
async function fetchProviders(): Promise<CatalogProvider[] | null> {
	const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
	const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
	if (!API_TOKEN || !ACCOUNT_ID) return null;

	const url = `${API_BASE_URL}/client/v4/accounts/${ACCOUNT_ID}/ai/catalog/providers`;
	try {
		const response = await fetch(url, { headers: getApiHeaders(API_TOKEN) });
		if (!response.ok) {
			console.error(`  Failed to fetch providers: ${response.status}`);
			return null;
		}
		const data = (await response.json()) as {
			success: boolean;
			result: CatalogProvider[];
		};
		return data.success ? data.result : null;
	} catch (error) {
		console.error("  Failed to fetch providers:", error);
		return null;
	}
}

function writeProviders(providers: CatalogProvider[]): void {
	const sorted = [...providers].sort((a, b) => a.id.localeCompare(b.id));
	fs.mkdirSync(path.dirname(PROVIDERS_FILE), { recursive: true });
	fs.writeFileSync(
		PROVIDERS_FILE,
		stringifyAsciiSafe(sorted, "\t") + "\n",
		"utf-8",
	);
	console.log(`  Written: ${sorted.length} providers to ${PROVIDERS_FILE}`);
}

/**
 * Pre-signed URL query parameters that carry credentials or signatures.
 * Catalog responses sometimes embed pre-signed delivery URLs (e.g. VolcEngine
 * TOS, AWS S3, GCS, Runway CloudFront with `_jwt`) in `raw_response` fields.
 * GitHub push protection blocks any commit containing those credentials, so
 * we strip the entire query string when one of these parameters is present.
 */
const CREDENTIAL_QUERY_PARAMS = [
	"X-Tos-Credential",
	"X-Tos-Signature",
	"X-Amz-Credential",
	"X-Amz-Signature",
	"X-Amz-Security-Token",
	"X-Goog-Credential",
	"X-Goog-Signature",
	"Signature",
	"_jwt",
];

const CREDENTIAL_QUERY_PATTERN = new RegExp(
	`[?&](${CREDENTIAL_QUERY_PARAMS.join("|")})=`,
	"i",
);

function redactCredentialUrls<T>(value: T): T {
	if (typeof value === "string") {
		if (value.startsWith("http") && CREDENTIAL_QUERY_PATTERN.test(value)) {
			const queryIndex = value.indexOf("?");
			return (queryIndex === -1 ? value : value.slice(0, queryIndex)) as T;
		}
		return value;
	}
	if (Array.isArray(value)) {
		return value.map((item) => redactCredentialUrls(item)) as T;
	}
	if (value !== null && typeof value === "object") {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			out[k] = redactCredentialUrls(v);
		}
		return out as T;
	}
	return value;
}

/**
 * Serialize to JSON with all non-ASCII characters escaped as `\uXXXX`.
 *
 * Catalog API responses sometimes return non-ASCII characters as raw UTF-8
 * (`°`, `“`, `—`) and sometimes as already-escaped sequences (`\u00b0`,
 * `\u201c`, `\u2014`), depending on the provider. `JSON.stringify` preserves
 * whatever form is in memory, which means re-running the fetcher rewrites
 * many model files with no real change — just an encoding flip.
 *
 * Forcing ASCII-safe output keeps on-disk content stable across re-runs and
 * matches the form already checked in.
 */
function stringifyAsciiSafe(value: unknown, indent: string): string {
	return JSON.stringify(value, null, indent).replace(
		/[\u0080-\uffff]/g,
		(c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
	);
}

function getModelFileName(modelId: string): string {
	// model_id format: "@cf/author/model-name"
	// Extract the model name (third segment)
	const parts = modelId.split("/");
	if (parts.length >= 3) {
		return parts[2];
	}
	// Fallback: sanitize the full ID
	return modelId.replace(/[@/]/g, "-").replace(/^-+/, "");
}

function writeModels(models: CatalogModel[]): void {
	// Ensure output directory exists
	if (!fs.existsSync(OUTPUT_DIR)) {
		fs.mkdirSync(OUTPUT_DIR, { recursive: true });
	}

	// Existing files are not deleted. A model can disappear from the API
	// without a deprecation, so removing its page is a manual decision.
	const existingFiles = fs
		.readdirSync(OUTPUT_DIR)
		.filter((file) => file.endsWith(".json"));
	const writtenFiles = new Set<string>();

	// Write each model to a JSON file
	let written = 0;
	const skipped: string[] = [];
	const skippedDeprecated: string[] = [];

	for (const model of models) {
		// Skip private models
		if (model.private) {
			skipped.push(model.model_id);
			continue;
		}

		if (isDeprecated(model)) {
			skippedDeprecated.push(model.model_id);
			continue;
		}

		// Trim string fields that may have leading/trailing whitespace
		model.name = model.name.trim();
		model.description = model.description.trim();

		// Strip credentials from any pre-signed URLs in the response.
		const redacted = redactCredentialUrls(model);

		const fileName = getModelFileName(model.model_id);
		const filePath = path.join(OUTPUT_DIR, `${fileName}.json`);

		fs.writeFileSync(
			filePath,
			stringifyAsciiSafe(redacted, "\t") + "\n",
			"utf-8",
		);
		writtenFiles.add(`${fileName}.json`);
		written++;
	}

	const notReturned = existingFiles.filter((file) => !writtenFiles.has(file));

	console.log(`\nDone!`);
	console.log(`  Written: ${written} models`);
	if (skipped.length > 0) {
		console.log(`  Skipped (private): ${skipped.length}`);
	}
	if (skippedDeprecated.length > 0) {
		console.log(`  Skipped (deprecated): ${skippedDeprecated.length}`);
	}
	if (notReturned.length > 0) {
		console.log(
			`  Kept (not returned by the API, delete by hand if retired): ${notReturned.length}`,
		);
		for (const file of notReturned) {
			console.log(`    - ${file}`);
		}
	}
	console.log(`  Output: ${OUTPUT_DIR}`);
}

async function main() {
	const args = parseArgs();

	let models: CatalogModel[];

	if (args.file) {
		models = await loadFromFile(args.file);
	} else {
		models = await fetchFromApi();
	}

	writeModels(models);

	if (!args.file) {
		const providers = await fetchProviders();
		if (providers) writeProviders(providers);
		else console.log("  Providers unchanged (fetch failed)");
	}
}

main().catch((err) => {
	console.error("Unexpected error:", err);
	process.exit(1);
});
