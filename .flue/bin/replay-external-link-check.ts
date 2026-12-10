import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvValue } from "./dotenv";

// Replays the external-link-check workflow against the local dev server.
// DOCS_FLUE_REVIEW_MODE=log is a dry run; `comment` writes to GitHub.
const base = loadEnvValue("FLUE_BASE_URL") ?? "http://localhost:5173";
const token = loadEnvValue("DOCS_FLUE_INTERNAL_TOKEN");
if (!token) {
	throw new Error(
		"DOCS_FLUE_INTERNAL_TOKEN not found in the environment or .flue/.env(.local)",
	);
}
const headers = {
	"x-dev-secret": token,
	"content-type": "application/json",
};

function readFlag(flag: string): string | undefined {
	const idx = process.argv.indexOf(flag);
	if (idx === -1) return undefined;
	return process.argv[idx + 1];
}

function readCsvFlag(flag: string): string[] | undefined {
	const raw = readFlag(flag);
	if (!raw) return undefined;
	const items = raw
		.split(",")
		.map((v) => v.trim())
		.filter(Boolean);
	return items.length > 0 ? items : undefined;
}

const products = readCsvFlag("--product");
const urls = readCsvFlag("--url");
const manifestPath = readFlag("--manifest");
const skipRecheck = !process.argv.includes("--recheck");

let manifest: unknown = undefined;
if (manifestPath) {
	manifest = JSON.parse(await readFile(manifestPath, "utf8"));
}

const startRes = await fetch(`${base}/dev/external-link-check-run`, {
	method: "POST",
	headers,
	body: JSON.stringify({
		...(products ? { products } : {}),
		...(urls ? { urls } : {}),
		...(manifest ? { manifest } : {}),
		skipRecheck,
	}),
});
if (!startRes.ok) {
	throw new Error(`${startRes.status} ${await startRes.text()}`);
}

const { id, mode } = (await startRes.json()) as { id: string; mode: string };
console.log(
	`Started external-link-check replay ${id} (mode=${mode}, skipRecheck=${skipRecheck})`,
);

type Output = {
	skipped?: string;
	manifestKey?: string;
	action?: string;
	dryRun?: boolean;
	issueNumber?: number | null;
	checkedCount?: number;
	ignoredCount?: number;
	pass1BrokenCount?: number;
	brokenCount?: number;
	truncatedCount?: number;
	issueArtifactKey?: string;
};

let finalOutput: Output | null = null;
let issueMarkdown: string | null = null;

// Poll up to 30 minutes (full-site checks across ~5,600 URLs take several minutes).
for (let i = 0; i < 900; i++) {
	await new Promise((r) => setTimeout(r, 2_000));
	const res = await fetch(
		`${base}/dev/external-link-check-run/${id}?includeIssue=1`,
		{ headers: { "x-dev-secret": token } },
	);
	if (!res.ok) {
		throw new Error(`Poll failed: ${res.status} ${await res.text()}`);
	}
	const body = (await res.json()) as {
		status: string;
		output: Output | null;
		error: unknown;
		issueMarkdown?: string;
	};
	if (body.status === "complete") {
		finalOutput = body.output ?? {};
		issueMarkdown = body.issueMarkdown ?? null;
		break;
	}
	if (body.status === "errored" || body.status === "terminated") {
		throw new Error(`Workflow ${body.status}: ${JSON.stringify(body.error)}`);
	}
}

if (!finalOutput) {
	throw new Error("Timed out waiting for external-link-check replay");
}

console.table([
	{
		runId: id,
		mode: finalOutput.skipped
			? `skipped (${finalOutput.skipped})`
			: finalOutput.dryRun
				? "dry run"
				: "applied",
		action: finalOutput.action ?? "-",
		issue: finalOutput.issueNumber ? `#${finalOutput.issueNumber}` : "-",
		checked: finalOutput.checkedCount ?? 0,
		broken: finalOutput.brokenCount ?? 0,
		ignored: finalOutput.ignoredCount ?? 0,
		truncated: finalOutput.truncatedCount ?? 0,
	},
]);

if (issueMarkdown !== null) {
	const resultsDir = path.resolve(
		path.dirname(fileURLToPath(import.meta.url)),
		"..",
		"replay-results",
	);
	await mkdir(resultsDir, { recursive: true });
	const outFile = path.join(resultsDir, `${id}.md`);
	await writeFile(outFile, issueMarkdown, "utf8");
	console.log(`Rendered issue markdown written to ${outFile}`);
}
