import { createHash } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";

import type { Loader, LoaderContext } from "astro/loaders";

import {
	downloadToDotTempIfNotPresent,
	extractTarGz,
	getDotTmpPath,
} from "../../util/custom-loaders";

// Published daily by the `cloudflare_ai_model_catalog` pipeline in
// middlecache-housekeeping, from the AI Gateway Models API.
const MANIFEST_PATH = "v1/ai-model-catalog/manifest.json";
const MODELS_ARCHIVE_PATH = "v1/ai-model-catalog/models.tar.gz";
const PROVIDERS_PATH = "v1/ai-model-catalog/providers.json";
const DEFAULT_MIDDLECACHE_BASE_URL = "https://middlecache.ced.cloudflare.com/";

type CatalogModel = {
	model_id: string;
	private?: boolean;
	metadata?: Record<string, unknown>;
};

type CatalogProvider = {
	id: string;
	[key: string]: unknown;
};

type ManifestFileEntry = {
	size_bytes: number;
	sha256: string;
};

export type CatalogManifest = {
	generated_at: string;
	model_count: number;
	provider_count: number;
	content_sha256: string;
	models_sha256: string;
	providers_sha256: string;
	files: {
		"models.json": ManifestFileEntry;
		"models.tar.gz": ManifestFileEntry;
		"providers.json": ManifestFileEntry;
	};
	model_hashes: Record<string, string>;
};

function getMiddlecacheBaseUrl(override?: string): string {
	const base =
		override ??
		process.env.MIDDLECACHE_BASE_URL ??
		DEFAULT_MIDDLECACHE_BASE_URL;
	return `${base.replace(/\/+$/, "")}/`;
}

function sha256File(filePath: string): string {
	return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function verifySha256(expectedSha256: string, label: string) {
	return async (filePath: string): Promise<void> => {
		const actual = sha256File(filePath);
		if (actual !== expectedSha256) {
			throw new Error(
				`${label}: sha256 mismatch (expected ${expectedSha256}, got ${actual})`,
			);
		}
	};
}

/**
 * Entry IDs match the file names the models had when they were committed to
 * this repo: `openai/gpt-5` → `openai-gpt-5`, `@cf/meta/llama` → `llama`.
 */
function catalogModelId(modelId: string): string {
	const parts = modelId.split("/");
	if (parts.length >= 3) return parts[2];
	return modelId.replace(/[@/]/g, "-").replace(/^-+/, "");
}

function isPastDeprecation(model: CatalogModel): boolean {
	const date = model.metadata?.planned_deprecation_date;
	if (typeof date !== "string") return false;
	const timestamp = new Date(date).getTime();
	return !Number.isNaN(timestamp) && Date.now() > timestamp;
}

export function parseCatalogModels(
	fileContent: string,
): Record<string, CatalogModel> {
	const { models } = JSON.parse(fileContent) as { models: CatalogModel[] };
	const lookup: Record<string, CatalogModel> = {};
	for (const model of models) {
		if (model.private || isPastDeprecation(model)) continue;
		const id = catalogModelId(model.model_id);
		if (id in lookup) {
			throw new Error(
				`catalog-models: "${model.model_id}" and "${lookup[id].model_id}" both map to the entry ID "${id}".`,
			);
		}
		lookup[id] = model;
	}
	return lookup;
}

async function loadManifest(
	baseUrl: string,
	cacheSubdir: string,
): Promise<CatalogManifest> {
	const dotTmpPath = `${cacheSubdir}/manifest.json`;
	await downloadToDotTempIfNotPresent(`${baseUrl}${MANIFEST_PATH}`, dotTmpPath);
	const manifestPath = join(getDotTmpPath(), ...dotTmpPath.split("/"));
	const manifest = JSON.parse(
		fs.readFileSync(manifestPath, "utf8"),
	) as CatalogManifest;
	if (
		!manifest.models_sha256 ||
		!manifest.providers_sha256 ||
		!manifest.files?.["models.tar.gz"]?.sha256 ||
		!manifest.files?.["providers.json"]?.sha256
	) {
		throw new Error(
			`catalog manifest at ${MANIFEST_PATH} is missing required sha256 fields`,
		);
	}
	return manifest;
}

const DEFAULT_CACHE_SUBDIR = "middlecache/v1/ai-model-catalog";

export function createCatalogModelsLoader(
	options: { url?: string; cacheSubdir?: string } = {},
): Loader {
	return {
		name: "catalog-models-loader",
		load: async (context: LoaderContext): Promise<void> => {
			const baseUrl = getMiddlecacheBaseUrl(options.url);
			const cacheSubdir = options.cacheSubdir ?? DEFAULT_CACHE_SUBDIR;
			const manifest = await loadManifest(baseUrl, cacheSubdir);

			// Fast path: if models_sha256 matches the cached store, skip downloading
			// models.tar.gz and re-validating every model. Still prune any cached
			// models whose planned_deprecation_date has passed since the last build.
			if (
				context.meta.get("models_sha256") === manifest.models_sha256 &&
				context.store.keys().length > 0
			) {
				let pruned = 0;
				for (const [id, entry] of context.store.entries()) {
					if (isPastDeprecation(entry.data as CatalogModel)) {
						context.store.delete(id);
						pruned++;
					}
				}
				context.logger.info(
					`catalog-models unchanged (models_sha256=${manifest.models_sha256.slice(0, 12)}, ${context.store.keys().length} cached${pruned > 0 ? `, pruned ${pruned} deprecated` : ""})`,
				);
				return;
			}

			const archiveDotTmpPath = `${cacheSubdir}/models.tar.gz`;
			const archiveSha256 = manifest.files["models.tar.gz"].sha256;
			await downloadToDotTempIfNotPresent(
				// The manifest is not edge-cached, but the files it lists are cached
				// for up to four hours. Key the URL on the expected hash so a new
				// manifest never pairs with a stale cached archive.
				`${baseUrl}${MODELS_ARCHIVE_PATH}?sha256=${archiveSha256}`,
				archiveDotTmpPath,
				{
					validate: verifySha256(archiveSha256, MODELS_ARCHIVE_PATH),
				},
			);

			const archivePath = join(
				getDotTmpPath(),
				...archiveDotTmpPath.split("/"),
			);
			const extractDir = join(
				getDotTmpPath(),
				...cacheSubdir.split("/"),
				"extracted",
			);
			await extractTarGz(archivePath, extractDir);

			const modelsJsonPath = join(extractDir, "models.json");
			const parsed = parseCatalogModels(
				fs.readFileSync(modelsJsonPath, "utf8"),
			);

			const nextIds = new Set(Object.keys(parsed));
			for (const existingId of context.store.keys()) {
				if (!nextIds.has(existingId)) {
					context.store.delete(existingId);
				}
			}

			let updated = 0;
			let reused = 0;
			for (const [id, model] of Object.entries(parsed)) {
				const digest =
					manifest.model_hashes?.[model.model_id] ??
					context.generateDigest(model);
				if (context.store.get(id)?.digest === digest) {
					reused++;
					continue;
				}
				const data = await context.parseData({ id, data: model });
				context.store.set({ id, data, digest });
				updated++;
			}

			context.meta.set("models_sha256", manifest.models_sha256);
			context.logger.info(
				`Loaded catalog-models (${updated} updated, ${reused} unchanged)`,
			);
		},
	};
}

export function createCatalogProvidersLoader(
	options: { url?: string; cacheSubdir?: string } = {},
): Loader {
	return {
		name: "catalog-providers-loader",
		load: async (context: LoaderContext): Promise<void> => {
			const baseUrl = getMiddlecacheBaseUrl(options.url);
			const cacheSubdir = options.cacheSubdir ?? DEFAULT_CACHE_SUBDIR;
			const manifest = await loadManifest(baseUrl, cacheSubdir);

			if (
				context.meta.get("providers_sha256") === manifest.providers_sha256 &&
				context.store.keys().length > 0
			) {
				context.logger.info(
					`catalog-providers unchanged (providers_sha256=${manifest.providers_sha256.slice(0, 12)}, ${context.store.keys().length} cached)`,
				);
				return;
			}

			const providersDotTmpPath = `${cacheSubdir}/providers.json`;
			const providersSha256 = manifest.files["providers.json"].sha256;
			await downloadToDotTempIfNotPresent(
				// Keyed on the hash for the same reason as models.tar.gz.
				`${baseUrl}${PROVIDERS_PATH}?sha256=${providersSha256}`,
				providersDotTmpPath,
				{ validate: verifySha256(providersSha256, PROVIDERS_PATH) },
			);

			const providersPath = join(
				getDotTmpPath(),
				...providersDotTmpPath.split("/"),
			);
			const { providers } = JSON.parse(
				fs.readFileSync(providersPath, "utf8"),
			) as { providers: CatalogProvider[] };

			const nextIds = new Set(providers.map((p) => p.id));
			for (const existingId of context.store.keys()) {
				if (!nextIds.has(existingId)) {
					context.store.delete(existingId);
				}
			}

			for (const provider of providers) {
				const digest = context.generateDigest(provider);
				if (context.store.get(provider.id)?.digest === digest) {
					continue;
				}
				const data = await context.parseData({
					id: provider.id,
					data: provider,
				});
				context.store.set({ id: provider.id, data, digest });
			}

			context.meta.set("providers_sha256", manifest.providers_sha256);
		},
	};
}

export const catalogModelsLoader = createCatalogModelsLoader();
export const catalogProvidersLoader = createCatalogProvidersLoader();
