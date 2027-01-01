import fs from "node:fs";
import path from "node:path";
import { syncZdrFields } from "./catalog-import-utils";

const COMMITTED_DIR = path.resolve("src/content/catalog-models");

interface ZdrChange {
	file: string;
	modelId: string;
	prevZdr: boolean;
	nextZdr: boolean;
	commentChanged: boolean;
}

function main(): void {
	const [fetchedDirArg, outDirArg, summaryPathArg] = process.argv.slice(2);
	if (!fetchedDirArg || !outDirArg) {
		console.error(
			"Usage: tsx bin/sync-catalog-zdr.ts <fetched-dir> <out-dir> [summary-md]",
		);
		process.exit(1);
	}

	const fetchedDir = path.resolve(fetchedDirArg);
	const outDir = path.resolve(outDirArg);
	fs.mkdirSync(outDir, { recursive: true });

	if (!fs.existsSync(fetchedDir)) {
		console.log("0");
		return;
	}

	const files = fs
		.readdirSync(fetchedDir)
		.filter((name) => name.endsWith(".json"))
		.sort();

	const changes: ZdrChange[] = [];

	for (const name of files) {
		const committedPath = path.join(COMMITTED_DIR, name);
		if (!fs.existsSync(committedPath)) continue;

		const current = fs.readFileSync(committedPath, "utf-8");
		const fetched = fs.readFileSync(path.join(fetchedDir, name), "utf-8");
		const updated = syncZdrFields(current, fetched);
		if (updated === null) continue;

		fs.writeFileSync(path.join(outDir, name), updated, "utf-8");

		const prev = JSON.parse(current) as Record<string, unknown>;
		const next = JSON.parse(updated) as Record<string, unknown>;
		changes.push({
			file: name,
			modelId: String(prev.model_id ?? name.replace(/\.json$/, "")),
			prevZdr: prev.zdr === true,
			nextZdr: next.zdr === true,
			commentChanged: prev.zdr_comment !== next.zdr_comment,
		});
	}

	if (summaryPathArg) {
		const turnedOn = changes
			.filter((c) => !c.prevZdr && c.nextZdr)
			.map((c) => `- \`${c.modelId}\``);
		const turnedOff = changes
			.filter((c) => c.prevZdr && !c.nextZdr)
			.map((c) => `- \`${c.modelId}\``);
		const commentOnly = changes
			.filter((c) => c.prevZdr === c.nextZdr && c.commentChanged)
			.map((c) => `- \`${c.modelId}\``);

		const sections: string[] = [
			"### Summary",
			"",
			"Syncs `zdr` and `zdr_comment` fields in `src/content/catalog-models/` with the live model catalog. Only ZDR fields are modified; all other fields and formatting remain unchanged.",
			"",
			"### Changes",
			"",
		];
		if (turnedOn.length > 0) {
			sections.push(`**ZDR on (${turnedOn.length})**`, ...turnedOn, "");
		}
		if (turnedOff.length > 0) {
			sections.push(`**ZDR off (${turnedOff.length})**`, ...turnedOff, "");
		}
		if (commentOnly.length > 0) {
			sections.push(
				`**ZDR comment updated (${commentOnly.length})**`,
				...commentOnly,
				"",
			);
		}
		fs.writeFileSync(
			path.resolve(summaryPathArg),
			sections.join("\n"),
			"utf-8",
		);
	}

	console.log(String(changes.length));
}

main();
