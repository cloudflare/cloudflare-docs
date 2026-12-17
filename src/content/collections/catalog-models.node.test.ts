// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import type { LoaderContext } from "astro/loaders";
import { afterEach, describe, expect, test } from "vitest";

import { getDotTmpPath } from "../../util/custom-loaders";
import {
	createCatalogModelsLoader,
	createCatalogProvidersLoader,
	parseCatalogModels,
} from "./catalog-models";

const catalog = (models: object[]) => JSON.stringify({ models });

function sha256(data: Buffer | string): string {
	return createHash("sha256").update(data).digest("hex");
}

function makeModelsTarGz(modelsJson: string): Buffer {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-models-test-"));
	try {
		const jsonPath = path.join(tmpDir, "models.json");
		const tarPath = path.join(tmpDir, "models.tar.gz");
		fs.writeFileSync(jsonPath, modelsJson, "utf8");
		execFileSync("tar", ["-czf", tarPath, "-C", tmpDir, "models.json"]);
		return fs.readFileSync(tarPath);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}

function createFakeContext() {
	const entries = new Map<string, { id: string; data: any; digest?: string }>();
	const metaMap = new Map<string, string>();
	let parseCalls = 0;

	const context = {
		store: {
			get: (id: string) => entries.get(id),
			set: (entry: { id: string; data: any; digest?: string }) => {
				entries.set(entry.id, entry);
				return true;
			},
			delete: (id: string) => entries.delete(id),
			keys: () => [...entries.keys()],
			entries: () => [...entries.entries()],
		},
		meta: {
			get: (key: string) => metaMap.get(key),
			set: (key: string, value: string) => metaMap.set(key, value),
		},
		logger: {
			info: () => {},
			debug: () => {},
			warn: () => {},
			error: () => {},
		},
		generateDigest: (data: unknown) => sha256(JSON.stringify(data)),
		parseData: async ({ data }: { id: string; data: any }) => {
			parseCalls++;
			return data;
		},
	} as unknown as LoaderContext;

	return {
		context,
		entries,
		metaMap,
		getParseCalls: () => parseCalls,
		resetParseCalls: () => {
			parseCalls = 0;
		},
	};
}

describe("parseCatalogModels", () => {
	test("keys models by the IDs their committed files used", () => {
		const parsed = parseCatalogModels(
			catalog([
				{ model_id: "openai/gpt-5" },
				{ model_id: "@cf/meta/llama-3.1-8b-instruct" },
			]),
		);
		expect(Object.keys(parsed)).toEqual([
			"openai-gpt-5",
			"llama-3.1-8b-instruct",
		]);
	});

	test("leaves out private models and models past their deprecation date", () => {
		const parsed = parseCatalogModels(
			catalog([
				{ model_id: "openai/current" },
				{ model_id: "openai/hidden", private: true },
				{
					model_id: "openai/retired",
					metadata: { planned_deprecation_date: "2000-01-01" },
				},
				{
					model_id: "openai/retiring",
					metadata: { planned_deprecation_date: "2999-01-01" },
				},
			]),
		);
		expect(Object.keys(parsed)).toEqual(["openai-current", "openai-retiring"]);
	});

	test("fails when two models map to the same ID", () => {
		expect(() =>
			parseCatalogModels(
				catalog([{ model_id: "a/b-c" }, { model_id: "a-b/c" }]),
			),
		).toThrow(/both map to the entry ID "a-b-c"/);
	});
});

describe("catalog loaders (tarball + manifest)", () => {
	const cacheSubdir = `test-catalog-models-${randomUUID()}`;
	const cacheDir = path.join(getDotTmpPath(), cacheSubdir);
	let server: http.Server | undefined;

	afterEach(async () => {
		if (server) {
			await new Promise<void>((resolve) => server!.close(() => resolve()));
			server = undefined;
		}
		fs.rmSync(cacheDir, { recursive: true, force: true });
	});

	async function startServer(routes: Record<string, Buffer | string>) {
		const hits: string[] = [];
		server = http.createServer((req, res) => {
			const urlPath = req.url ?? "/";
			hits.push(urlPath);
			const body = routes[new URL(urlPath, "http://localhost").pathname];
			if (!body) {
				res.statusCode = 404;
				res.end("not found");
				return;
			}
			const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, "utf8");
			res.statusCode = 200;
			res.setHeader("Content-Length", String(buf.length));
			res.end(buf);
		});
		await new Promise<void>((resolve) =>
			server!.listen(0, "127.0.0.1", () => resolve()),
		);
		const addr = server.address();
		if (!addr || typeof addr === "string") {
			throw new Error("unexpected server address");
		}
		return { url: `http://127.0.0.1:${addr.port}/`, hits };
	}

	test("loads models from models.tar.gz, skips re-download when manifest hash matches, and incrementally updates changed models", async () => {
		const modelA = { model_id: "openai/gpt-5", name: "GPT-5" };
		const modelB = { model_id: "anthropic/claude-4", name: "Claude 4" };
		const modelsJson1 = JSON.stringify({
			generated_at: "2026-12-10T00:00:00Z",
			model_count: 2,
			models: [modelA, modelB],
		});
		const tar1 = makeModelsTarGz(modelsJson1);
		const providersJson = JSON.stringify({
			generated_at: "2026-12-10T00:00:00Z",
			provider_count: 1,
			providers: [{ id: "openai", name: "OpenAI" }],
		});
		const manifest1 = JSON.stringify({
			generated_at: "2026-12-10T00:00:00Z",
			model_count: 2,
			provider_count: 1,
			content_sha256: "a".repeat(64),
			models_sha256: "1".repeat(64),
			providers_sha256: "2".repeat(64),
			files: {
				"models.json": {
					size_bytes: Buffer.byteLength(modelsJson1),
					sha256: sha256(modelsJson1),
				},
				"models.tar.gz": { size_bytes: tar1.length, sha256: sha256(tar1) },
				"providers.json": {
					size_bytes: Buffer.byteLength(providersJson),
					sha256: sha256(providersJson),
				},
			},
			model_hashes: {
				"openai/gpt-5": "b".repeat(64),
				"anthropic/claude-4": "c".repeat(64),
			},
		});

		const routes: Record<string, Buffer | string> = {
			"/v1/ai-model-catalog/manifest.json": manifest1,
			"/v1/ai-model-catalog/models.tar.gz": tar1,
			"/v1/ai-model-catalog/providers.json": providersJson,
		};
		const { url, hits } = await startServer(routes);

		const modelsCtx = createFakeContext();
		const providersCtx = createFakeContext();
		const modelsLoader = createCatalogModelsLoader({ url, cacheSubdir });
		const providersLoader = createCatalogProvidersLoader({ url, cacheSubdir });

		// First load: downloads manifest + models.tar.gz + providers.json
		await modelsLoader.load(modelsCtx.context);
		await providersLoader.load(providersCtx.context);
		expect(modelsCtx.entries.size).toBe(2);
		expect(modelsCtx.getParseCalls()).toBe(2);
		expect(providersCtx.entries.size).toBe(1);
		expect(hits).toEqual([
			"/v1/ai-model-catalog/manifest.json",
			`/v1/ai-model-catalog/models.tar.gz?sha256=${sha256(tar1)}`,
			`/v1/ai-model-catalog/providers.json?sha256=${sha256(providersJson)}`,
		]);

		// Second load with empty .tmp/ (simulating CI with Astro cache hit):
		// only fetches manifest.json; skips models.tar.gz and providers.json.
		fs.rmSync(cacheDir, { recursive: true, force: true });
		hits.length = 0;
		modelsCtx.resetParseCalls();
		await modelsLoader.load(modelsCtx.context);
		await providersLoader.load(providersCtx.context);
		expect(hits).toEqual(["/v1/ai-model-catalog/manifest.json"]);
		expect(modelsCtx.getParseCalls()).toBe(0);

		// Third load where only modelB changed: only modelB is re-parsed.
		const modelBUpdated = {
			model_id: "anthropic/claude-4",
			name: "Claude 4.1",
		};
		const modelsJson2 = JSON.stringify({
			generated_at: "2026-12-11T00:00:00Z",
			model_count: 2,
			models: [modelA, modelBUpdated],
		});
		const tar2 = makeModelsTarGz(modelsJson2);
		routes["/v1/ai-model-catalog/manifest.json"] = JSON.stringify({
			...JSON.parse(manifest1),
			models_sha256: "3".repeat(64),
			files: {
				...JSON.parse(manifest1).files,
				"models.json": {
					size_bytes: Buffer.byteLength(modelsJson2),
					sha256: sha256(modelsJson2),
				},
				"models.tar.gz": { size_bytes: tar2.length, sha256: sha256(tar2) },
			},
			model_hashes: {
				"openai/gpt-5": "b".repeat(64),
				"anthropic/claude-4": "d".repeat(64),
			},
		});
		routes["/v1/ai-model-catalog/models.tar.gz"] = tar2;

		fs.rmSync(cacheDir, { recursive: true, force: true });
		hits.length = 0;
		modelsCtx.resetParseCalls();
		await modelsLoader.load(modelsCtx.context);
		expect(hits).toEqual([
			"/v1/ai-model-catalog/manifest.json",
			`/v1/ai-model-catalog/models.tar.gz?sha256=${sha256(tar2)}`,
		]);
		expect(modelsCtx.getParseCalls()).toBe(1);
		expect(modelsCtx.entries.get("anthropic-claude-4")?.data.name).toBe(
			"Claude 4.1",
		);
	});
});
