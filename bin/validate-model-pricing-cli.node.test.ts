import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sha256 } from "./pricing-validation-inputs";
import { runPricingValidation } from "./validate-model-pricing";

const cli = path.resolve("bin/validate-model-pricing.ts");
const tsx = createRequire(path.resolve("package.json")).resolve("tsx/cli");
const model = "@cf/test/fixture";
const unit = "per M input tokens";
const legacy = {
	name: model,
	properties: [
		{ property_id: "price", value: [{ unit, price: 0.1, currency: "USD" }] },
	],
};
const catalog = {
	model_id: "test/fixture",
	pricing: { "Input tokens": 0.1 },
	model_providers: [
		{
			provider: "test",
			pricing: { input_tokens: 0.1 },
			rates: [
				{
					key: null,
					label: null,
					description: null,
					rates: [
						{
							key: "input_tokens",
							label: "Input",
							unit: "per_1m_tokens",
							value: 0.1,
						},
					],
				},
			],
		},
	],
};

describe("pricing CLI in an isolated synthetic repository", () => {
	let directory: string;
	const pricing = "src/content/docs/workers-ai/platform/pricing.mdx";
	const write = (file: string, value: string) => {
		const target = path.join(directory, file);
		mkdirSync(path.dirname(target), { recursive: true });
		writeFileSync(target, value);
	};
	const writePrice = (neurons: string) =>
		write(
			pricing,
			[
				"Workers AI is priced at **$0.011 per 1,000 Neurons**.",
				"",
				"| Model | Price in Tokens | Price in Neurons |",
				"| --- | --- | --- |",
				"| " +
					model +
					" | $0.100 " +
					unit +
					" | " +
					neurons +
					" neurons " +
					unit +
					" |",
			].join("\n") + "\n",
		);
	const runWithEnv = (env: NodeJS.ProcessEnv, ...args: string[]) =>
		spawnSync(
			process.execPath,
			[tsx, cli, "--json", "--as-of", "2026-12-06T00:00:00Z", ...args],
			{
				cwd: directory,
				env,
				encoding: "utf8",
				timeout: 15_000,
				maxBuffer: 1024 * 1024,
			},
		);
	const run = (...args: string[]) => runWithEnv(process.env, ...args);
	beforeAll(() => {
		directory = mkdtempSync(path.join(tmpdir(), "pricing-validator-test-"));
		const git = (...args: string[]) =>
			execFileSync("git", args, {
				cwd: directory,
				stdio: "pipe",
				timeout: 10_000,
			});
		// Commit synthetic fixtures only, never the source repository.
		git("init", "--quiet", "--template=");
		write("src/content/workers-ai-models/model.json", JSON.stringify(legacy));
		write("src/content/catalog-models/model.json", JSON.stringify(catalog));
		write(
			"src/util/models/model-promotions.ts",
			"export const modelPromotions = {};\n",
		);
		writePrice("1");
		git("add", "src");
		git(
			"-c",
			"user.name=Pricing Test",
			"-c",
			"user.email=pricing-test@example.invalid",
			"-c",
			"commit.gpgsign=false",
			"-c",
			"core.hooksPath=" + path.join(directory, ".git", "hooks"),
			"commit",
			"--quiet",
			"-m",
			"Synthetic pricing fixture",
		);
	});
	afterAll(() => {
		if (directory) rmSync(directory, { recursive: true, force: true });
	});

	it("preserves an existing error but passes the regression gate", () => {
		writePrice("1");
		const full = run();
		expect(full.stderr).toBe("");
		expect(full.status).toBe(1);
		const fullReport = JSON.parse(full.stdout);
		expect(fullReport.status).toBe("FAIL");
		expect(fullReport.api).toBe("NOT_RUN");

		const regression = run("--base", "HEAD");
		expect(regression.stderr).toBe("");
		expect(regression.status).toBe(0);
		const report = JSON.parse(regression.stdout);
		expect(report.status).toBe("FAIL");
		expect(report.gate).toMatchObject({
			mode: "regression",
			status: "PASS",
			newErrors: 0,
			existingErrors: 1,
		});
		expect(report.baseline.changes).toEqual([]);
		expect(report.source.inputSha256).toBe(report.baseline.source.inputSha256);
	}, 30_000);

	it("fails on a newly introduced contradiction, reporting its changed price", () => {
		writePrice("2");
		const result = run("--base", "HEAD");
		expect(result.stderr).toBe("");
		expect(result.status).toBe(1);
		const report = JSON.parse(result.stdout);
		expect(report.gate).toMatchObject({
			mode: "regression",
			status: "FAIL",
			newErrors: 1,
			existingErrors: 0,
		});
		expect(report.baseline.newIssues[0].code).toBe("neuron-conversion");
		expect(report.baseline.changes).toMatchObject([
			{
				scope: "documentation",
				kind: "changed",
				before: { neurons: "1" },
				after: { neurons: "2" },
			},
		]);
		expect(report.source.inputSha256).not.toBe(
			report.baseline.source.inputSha256,
		);
	}, 20_000);

	it("passes when the pre-existing price conversion has been corrected", () => {
		writePrice("9091");
		const result = run("--base", "HEAD");
		expect(result.stderr).toBe("");
		expect(result.status).toBe(0);
		const report = JSON.parse(result.stdout);
		expect(report.status).toBe("PASS");
		expect(report.gate).toMatchObject({
			status: "PASS",
			newErrors: 0,
			existingErrors: 0,
		});
		expect(report.baseline.changes).toHaveLength(1);
	}, 20_000);

	it("reports a new review without failing unless strict review is requested", () => {
		writePrice("9091");
		write(
			"src/content/workers-ai-models/new.json",
			JSON.stringify({ name: "@cf/test/new", properties: [] }),
		);
		try {
			const normal = run("--base", "HEAD");
			expect(normal.status).toBe(0);
			expect(JSON.parse(normal.stdout).gate).toMatchObject({
				status: "PASS",
				newErrors: 0,
				newReview: 1,
			});
			const strict = run("--base", "HEAD", "--fail-on-review");
			expect(strict.status).toBe(1);
			expect(JSON.parse(strict.stdout).gate).toMatchObject({
				status: "FAIL",
				newErrors: 0,
				newReview: 1,
			});
		} finally {
			rmSync(path.join(directory, "src/content/workers-ai-models/new.json"), {
				force: true,
			});
		}
	}, 30_000);

	it("reports API source integrity and exact file digest in an optional offline snapshot check", () => {
		writePrice("9091");
		const bytes =
			JSON.stringify({
				success: true,
				result: [catalog],
				result_info: { count: 1, total_count: 1, page: 1, per_page: 100 },
				snapshot_at: new Date().toISOString(),
			}) + "\n";
		write("catalog-export.json", bytes);
		const result = run("--catalog-snapshot", "catalog-export.json");
		expect(result.stderr).toBe("");
		expect(result.status).toBe(0);
		const report = JSON.parse(result.stdout);
		expect(report.api).toMatchObject([
			{
				collection: "catalog",
				mode: "file-export",
				payloadSha256: sha256(bytes),
				ratesCompared: 2,
				localRatesWithoutMatch: 0,
				integrity: {
					pagination: "reported-complete",
					freshness: "declared-recent",
				},
			},
		]);
		expect(report.runtime).toBe("NOT_RUN");
		expect(report.source.inputFiles).toBe(4);
	}, 20_000);

	it("rejects a relative Git override instead of executing a PATH-selected program", () => {
		const result = runWithEnv({
			...process.env,
			PRICING_GIT_EXECUTABLE: "git",
		});
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(
			"PRICING_GIT_EXECUTABLE must be an absolute path",
		);
	}, 20_000);

	it("renders help and rejects conflicting or invalid arguments before reading sources", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		try {
			expect(await runPricingValidation(["--help"], directory)).toBe(0);
			expect(log.mock.calls[0][0]).toContain("--base Git revision");
			for (const [args, error] of [
				[["--base", ""], "Expected a nonempty value"],
				[["--as-of", "invalid"], "Invalid --as-of timestamp"],
				[["--legacy-api", "--legacy-snapshot", "x"], "Choose either"],
				[["--base", "HEAD", "--legacy-api"], "offline regression check"],
			] as const)
				await expect(
					runPricingValidation([...args], directory),
				).rejects.toThrow(error);
		} finally {
			log.mockRestore();
		}
	});

	it("prints existing errors and real changes in a text regression report", async () => {
		writePrice("1");
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		try {
			expect(await runPricingValidation(["--base", "HEAD"], directory)).toBe(0);
			expect(log.mock.calls.flat().join("\n")).toContain(
				"[existing error] neuron-conversion",
			);
			log.mockClear();
			writePrice("9091");
			expect(await runPricingValidation(["--base", "HEAD"], directory)).toBe(0);
			expect(log.mock.calls.flat().join("\n")).toContain("[change]");
		} finally {
			log.mockRestore();
		}
	});

	it("uses a bounded public GET and reports verified input bytes without changing prices", async () => {
		writePrice("9091");
		const payload = JSON.stringify({
			models: [legacy],
			result_info: { count: 1, total_count: 1, page: 1, per_page: 100 },
			snapshot_at: new Date().toISOString(),
		});
		const request = vi.fn().mockResolvedValue(new Response(payload));
		vi.stubGlobal("fetch", request);
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		try {
			expect(
				await runPricingValidation(["--json", "--legacy-api"], directory),
			).toBe(0);
			const report = JSON.parse(String(log.mock.calls[0][0]));
			expect(report.api).toMatchObject([
				{
					collection: "legacy",
					mode: "public-get",
					payloadSha256: sha256(payload),
					ratesCompared: 1,
					integrity: { pagination: "reported-complete" },
				},
			]);
			expect(request).toHaveBeenCalledWith(
				"https://ai-cloudflare-com.pages.dev/api/models",
				expect.objectContaining({
					method: "GET",
					redirect: "error",
					headers: { Accept: "application/json" },
				}),
			);
			request.mockResolvedValue(new Response("unavailable", { status: 503 }));
			await expect(
				runPricingValidation(["--legacy-api"], directory),
			).rejects.toThrow("HTTP 503");
		} finally {
			vi.unstubAllGlobals();
			log.mockRestore();
		}
	});

	it("reads a local API export and reviewed usage evidence through the same command", async () => {
		writePrice("9091");
		const payload = JSON.stringify({
			result: [catalog],
			success: true,
			result_info: { count: 1, total_count: 1, page: 1, per_page: 100 },
			snapshot_at: new Date().toISOString(),
		});
		const evidence = JSON.stringify([
			{
				model,
				unit,
				observedAt: "2026-12-06T00:00:00Z",
				neurons: 9090.90909090909,
				quantity: 1,
				scope: "workers-ai-neurons",
				sampleInterval: 1,
				errorCode: 0,
				isolated: true,
				reviewed: true,
			},
		]);
		write("catalog-export.json", payload);
		write("evidence.json", evidence);
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		try {
			expect(
				await runPricingValidation(
					[
						"--json",
						"--catalog-snapshot",
						"catalog-export.json",
						"--runtime-evidence",
						"evidence.json",
					],
					directory,
				),
			).toBe(0);
			const report = JSON.parse(String(log.mock.calls[0][0]));
			expect(report.api[0]).toMatchObject({
				payloadSha256: sha256(payload),
				ratesCompared: 2,
			});
			expect(report.runtime).toMatchObject({
				payloadSha256: sha256(evidence),
				ratesCompared: 1,
				mode: "reviewed-evidence-only",
			});
		} finally {
			log.mockRestore();
		}
	});

	it("rejects a missing baseline and incompatible live API and CI options", () => {
		const missing = run("--base", "nonexistent-pricing-revision");
		expect(missing.status).toBe(1);
		const incompatible = run("--base", "HEAD", "--legacy-api");
		expect(incompatible.status).toBe(1);
		expect(incompatible.stderr).toContain("offline regression check");
	}, 30_000);
});
