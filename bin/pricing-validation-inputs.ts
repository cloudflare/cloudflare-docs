import fs from "node:fs/promises";
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import ts from "typescript";
import type { ModelPromotion } from "../src/util/models/model-promotions";
import {
	collectModelPricing,
	isRecord,
	pricingRateIdentity,
	type ModelRecord,
	type PricingIssue,
	type PricingData,
} from "../src/util/models/pricing-validation";
import {
	validatePricingTable,
	type PricingTableResult,
} from "../src/util/models/pricing-table";

const LEGACY = "src/content/workers-ai-models";
const CATALOG = "src/content/catalog-models";
const PAGE = "src/content/docs/workers-ai/platform/pricing.mdx";
const PROMOTIONS = "src/util/models/model-promotions.ts";
const MAX_BYTES = 32 * 1024 * 1024;

export const sha256 = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");

/** Use code-unit ordering for reproducible reports, independent of host locale. */
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Validate and read the same open file, with a bound even if its size changes. */
export async function readPricingFile(
	file: string,
	maxBytes = MAX_BYTES,
): Promise<Buffer> {
	const handle = await fs.open(file, constants.O_RDONLY | constants.O_NONBLOCK);
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.size > maxBytes)
			throw new Error(
				"Expected a regular pricing input no larger than " +
					maxBytes +
					" bytes.",
			);
		const bytes = Buffer.alloc(info.size + 1);
		let offset = 0;
		while (offset < bytes.length) {
			const { bytesRead } = await handle.read(
				bytes,
				offset,
				bytes.length - offset,
				offset,
			);
			if (bytesRead === 0) break;
			offset += bytesRead;
		}
		const after = await handle.stat();
		if (
			offset !== info.size ||
			after.size !== info.size ||
			after.mtimeMs !== info.mtimeMs ||
			after.ctimeMs !== info.ctimeMs
		)
			throw new Error("Pricing input changed during the read.");
		return bytes.subarray(0, offset);
	} finally {
		await handle.close();
	}
}

/** Avoid executing a PATH-selected program. Non-standard installs can be
 * selected explicitly by the invoking developer or CI environment. */
function gitExecutable(): string {
	const configured = process.env.PRICING_GIT_EXECUTABLE;
	if (configured !== undefined && !path.isAbsolute(configured))
		throw new Error("PRICING_GIT_EXECUTABLE must be an absolute path.");
	const candidates =
		configured !== undefined
			? [configured]
			: process.platform === "win32"
				? [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].flatMap(
						(directory) =>
							directory && path.isAbsolute(directory)
								? [path.join(directory, "Git", "cmd", "git.exe")]
								: [],
					)
				: [
						"/usr/bin/git",
						"/usr/local/bin/git",
						"/opt/homebrew/bin/git",
						"/bin/git",
					];
	for (const candidate of candidates) {
		try {
			const executable = realpathSync(candidate);
			if (!statSync(executable).isFile()) continue;
			accessSync(executable, constants.X_OK);
			return executable;
		} catch {
			// Try the next known installation, never a relative PATH entry.
		}
	}
	throw new Error(
		"Git executable not found. Set PRICING_GIT_EXECUTABLE to its trusted absolute path.",
	);
}

// Pass arguments directly, never through a shell. Disable fsmonitor so even
// status cannot invoke a repository-configured fsmonitor hook.
function gitReader(directory: string) {
	const executable = gitExecutable();
	return (...args: string[]) =>
		execFileSync(
			executable,
			[
				"--no-pager",
				"--no-replace-objects",
				"--no-optional-locks",
				"-c",
				"core.fsmonitor=false",
				...args,
			],
			{
				cwd: directory,
				maxBuffer: MAX_BYTES,
				timeout: 15_000,
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
}

/** Read an explicitly selected base commit without checking it out or executing its code. */
export async function readPricingInputs(
	base?: string,
	directory = process.cwd(),
) {
	const gitBytes = gitReader(directory);
	const git = (...args: string[]) => gitBytes(...args).toString("utf8");
	const revision = git(
		"rev-parse",
		"--verify",
		"--end-of-options",
		(base ?? "HEAD") + "^{commit}",
	).trim();
	const files = new Map<string, string>();
	const read = async (file: string) => {
		const bytes = base
			? gitBytes("cat-file", "blob", revision + ":" + file)
			: await readPricingFile(path.resolve(directory, file));
		if (bytes.length > MAX_BYTES)
			throw new Error("Pricing input exceeds size limit: " + file);
		files.set(file, sha256(bytes));
		return bytes.toString("utf8");
	};
	const load = async (dir: string): Promise<ModelRecord[]> => {
		const names = base
			? git("ls-tree", "-r", "--name-only", "-z", revision, "--", dir)
					.split("\0")
					.filter((file) => path.posix.dirname(file) === dir)
			: (await fs.readdir(path.resolve(directory, dir))).map((file) =>
					path.posix.join(dir, file),
				);
		const selected = names
			.filter((file) => file.endsWith(".json"))
			.sort(compareText);
		if (!selected.length) throw new Error("No JSON models in " + dir);
		const records: ModelRecord[] = [];
		for (const source of selected)
			records.push({ source, data: JSON.parse(await read(source)) as unknown });
		return records;
	};
	const legacy = collectModelPricing(await load(LEGACY), "legacy");
	const catalog = collectModelPricing(await load(CATALOG), "catalog");
	const page = await read(PAGE);
	const promotionSource = await read(PROMOTIONS);
	const promotions = readLiteralPromotions(promotionSource);
	return {
		legacy,
		catalog,
		page,
		promotions,
		source: {
			revision,
			kind: base ? "git-tree" : "working-tree",
			modified: base
				? false
				: git("status", "--porcelain", "--untracked-files=normal").length > 0,
			inputFiles: files.size,
			inputSha256: sha256(
				JSON.stringify(
					[...files.entries()].sort(([a], [b]) => compareText(a, b)),
				),
			),
		},
	};
}

/** The upstream promotion configuration is a literal. Do not evaluate Git source. */
export function readLiteralPromotions(
	source: string,
): Record<string, ModelPromotion> {
	const file = ts.createSourceFile(
		"model-promotions.ts",
		source,
		ts.ScriptTarget.Latest,
		true,
	);
	const declaration = file.statements
		.filter(ts.isVariableStatement)
		.flatMap((statement) => [...statement.declarationList.declarations])
		.find(
			(node) =>
				ts.isIdentifier(node.name) && node.name.text === "modelPromotions",
		);
	if (!declaration?.initializer)
		throw new Error("Base model promotion configuration is missing.");
	function literal(node: ts.Expression): unknown {
		if (
			ts.isAsExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isParenthesizedExpression(node)
		)
			return literal(node.expression);
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
			return node.text;
		if (ts.isNumericLiteral(node)) return Number(node.text);
		if (
			ts.isPrefixUnaryExpression(node) &&
			node.operator === ts.SyntaxKind.MinusToken &&
			ts.isNumericLiteral(node.operand)
		)
			return -Number(node.operand.text);
		if (ts.isObjectLiteralExpression(node)) {
			const entries: [string, unknown][] = [];
			for (const property of node.properties) {
				if (
					!ts.isPropertyAssignment(property) ||
					!(ts.isStringLiteral(property.name) || ts.isIdentifier(property.name))
				)
					throw new Error(
						"Base promotion configuration must use literal properties.",
					);
				entries.push([property.name.text, literal(property.initializer)]);
			}
			if (new Set(entries.map(([key]) => key)).size !== entries.length)
				throw new Error(
					"Base promotion configuration has duplicate properties.",
				);
			return Object.fromEntries(entries);
		}
		throw new Error("Base promotion configuration is not a supported literal.");
	}
	const value = literal(declaration.initializer);
	if (!isRecord(value))
		throw new Error("Invalid base promotion configuration.");
	const entries: [string, ModelPromotion][] = [];
	for (const [model, promo] of Object.entries(value)) {
		if (
			!isRecord(promo) ||
			typeof promo.displayName !== "string" ||
			typeof promo.unit !== "string" ||
			typeof promo.endsAt !== "string" ||
			typeof promo.promoPrice !== "number" ||
			typeof promo.standardPrice !== "number"
		)
			throw new Error("Invalid base model promotion shape.");
		entries.push([
			model,
			{
				displayName: promo.displayName,
				unit: promo.unit,
				endsAt: promo.endsAt,
				promoPrice: promo.promoPrice,
				standardPrice: promo.standardPrice,
			},
		]);
	}
	return Object.fromEntries(entries);
}

type Inputs = Awaited<ReturnType<typeof readPricingInputs>>;

export function validateInputs(inputs: Inputs, now: Date) {
	const table = validatePricingTable(
		inputs.page,
		inputs.legacy,
		inputs.promotions,
		now,
	);
	return {
		table,
		issues: [
			...inputs.legacy.issues,
			...inputs.catalog.issues,
			...table.issues,
		],
	};
}

/** A multiset comparison: moved lines do not mask additional occurrences. */
export function newPricingIssues(
	previous: PricingIssue[],
	current: PricingIssue[],
): PricingIssue[] {
	const key = (issue: PricingIssue) =>
		JSON.stringify([
			issue.severity,
			issue.code,
			issue.source.replace(/\.mdx:\d+$/, ".mdx"),
			issue.model ?? null,
			issue.context ?? null,
			issue.detail,
		]);
	const known = new Map<string, number>();
	for (const issue of previous) {
		const id = key(issue);
		known.set(id, (known.get(id) ?? 0) + 1);
	}
	return current.filter((issue) => {
		const id = key(issue);
		const remaining = known.get(id) ?? 0;
		if (!remaining) return true;
		known.set(id, remaining - 1);
		return false;
	});
}

interface PriceEntry {
	scope: string;
	model?: string;
	provider?: string;
	tier?: string | null;
	key: string;
	unit?: string;
	value: unknown;
}

/** Report input changes separately from contradictions. An intentional new price is not itself an error. */
export function pricingChanges(
	before: Pick<Inputs, "legacy" | "catalog" | "promotions">,
	beforeTable: PricingTableResult,
	after: Pick<Inputs, "legacy" | "catalog" | "promotions">,
	afterTable: PricingTableResult,
) {
	const entries = (
		input: Pick<Inputs, "legacy" | "catalog" | "promotions">,
		table: PricingTableResult,
	) => {
		const map = new Map<string, PriceEntry>();
		for (const collection of ["legacy", "catalog"] as const) {
			for (const model of input[collection].models)
				map.set(JSON.stringify(["model", collection, model]), {
					scope: "model",
					model,
					key: collection,
					value: true,
				});
			for (const rate of input[collection].rates)
				map.set(pricingRateIdentity(rate), {
					scope: rate.scope,
					model: rate.model,
					provider: rate.provider,
					tier: rate.tier,
					key: rate.key,
					unit: rate.unit,
					value: rate.value,
				});
			for (const rate of input[collection].thresholds)
				map.set(JSON.stringify(["threshold", pricingRateIdentity(rate)]), {
					scope: "threshold",
					model: rate.model,
					provider: rate.provider,
					tier: rate.tier,
					key: rate.key,
					unit: rate.unit,
					value: rate.value,
				});
		}
		for (const rate of table.rates) {
			const id = JSON.stringify([
				"documentation",
				rate.model,
				rate.unit,
				rate.from ?? null,
				rate.until ?? null,
			]);
			map.set(id, {
				scope: "documentation",
				model: rate.model,
				key: JSON.stringify([rate.from ?? null, rate.until ?? null]),
				unit: rate.unit,
				value: { usd: rate.usd, neurons: rate.neurons },
			});
		}
		for (const [model, promo] of Object.entries(input.promotions))
			map.set(JSON.stringify(["promotion", model]), {
				scope: "promotion",
				model,
				key: "promotion",
				unit: promo.unit,
				value: {
					promoPrice: promo.promoPrice,
					standardPrice: promo.standardPrice,
					endsAt: promo.endsAt,
				},
			});
		map.set("neuron-base", {
			scope: "documentation",
			key: "USD per 1,000 Neurons",
			value: table.neuronUsdPer1000,
		});
		return map;
	};
	const old = entries(before, beforeTable);
	const next = entries(after, afterTable);
	const changes = [];
	for (const id of [...new Set([...old.keys(), ...next.keys()])].sort(
		compareText,
	)) {
		const previous = old.get(id);
		const current = next.get(id);
		if (
			previous &&
			current &&
			JSON.stringify(previous) === JSON.stringify(current)
		)
			continue;
		const { value: _value, ...identity } = (current ?? previous)!;
		changes.push({
			...identity,
			kind: !previous ? "added" : !current ? "removed" : "changed",
			before: previous?.value ?? null,
			after: current?.value ?? null,
		});
	}
	return changes;
}

export function collectionCoverage(data: PricingData) {
	const withPrices = new Set(data.rates.map((rate) => rate.model));
	return {
		models: data.models.length,
		modelsWithUsableRates: withPrices.size,
		modelsWithoutUsableRates: data.models.length - withPrices.size,
		usableRates: data.rates.length,
	};
}
