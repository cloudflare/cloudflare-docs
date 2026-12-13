#!/usr/bin/env node
/**
 * Pack/unpack `dist/` as a zstd-compressed tarball while deduplicating
 * unmodified `dist/_astro/*` images back to their git-tracked `src/assets/*`
 * files (~490 MB of incompressible PNG/WebP/SVG images omitted from the
 * artifact and hardlinked back on unpack).
 *
 * Usage:
 *   node bin/pack-dist-artifact.mjs pack <output.tar.zst>
 *   node bin/pack-dist-artifact.mjs unpack <input.tar.zst>
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MANIFEST_REL = "dist/.cf-image-manifest.json";
const NON_IMAGE_RE =
	/\.(?:js|mjs|cjs|css|woff2?|ttf|eot|otf|html|json|xml|txt|map)$/i;

function sha256File(filePath) {
	return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function walkFiles(dir) {
	if (!fs.existsSync(dir)) return [];
	const out = [];
	const stack = [dir];
	while (stack.length > 0) {
		const cur = stack.pop();
		for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
			const full = path.join(cur, entry.name);
			if (entry.isDirectory()) stack.push(full);
			else if (entry.isFile()) out.push(full);
		}
	}
	out.sort();
	return out;
}

function runShell(cmd, args, label) {
	const res = spawnSync(cmd, args, { stdio: "inherit" });
	if (res.status !== 0) {
		throw new Error(`${label} failed with exit code ${res.status ?? 1}`);
	}
}

function pack(outputPath) {
	const rootDir = process.cwd();
	const distDir = path.join(rootDir, "dist");
	const distAstroDir = path.join(distDir, "_astro");
	const srcAssetsDir = path.join(rootDir, "src/assets");

	if (!fs.existsSync(distDir)) {
		throw new Error("dist/ does not exist");
	}

	const srcByHash = new Map();
	for (const full of walkFiles(srcAssetsDir)) {
		const h = sha256File(full);
		if (!srcByHash.has(h)) {
			srcByHash.set(h, path.relative(rootDir, full).replaceAll("\\", "/"));
		}
	}

	/** @type {Array<[string, string]>} */
	const imageLinks = [];
	/** @type {string[]} */
	const excludes = [];

	if (fs.existsSync(distAstroDir)) {
		for (const name of fs.readdirSync(distAstroDir).sort()) {
			if (NON_IMAGE_RE.test(name)) continue;
			// Only pass plain filenames to tar --exclude-from so glob characters
			// can never match unintended files.
			if (!/^[a-zA-Z0-9._-]+$/.test(name)) continue;
			const full = path.join(distAstroDir, name);
			if (!fs.statSync(full).isFile()) continue;
			const srcRel = srcByHash.get(sha256File(full));
			if (srcRel) {
				imageLinks.push([name, srcRel]);
				excludes.push(`dist/_astro/${name}`);
			}
		}
	}

	const manifestPath = path.join(rootDir, MANIFEST_REL);
	const excludeFile = path.join(
		os.tmpdir(),
		`cf-dist-exclude-${process.pid}.txt`,
	);
	fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });

	try {
		fs.writeFileSync(manifestPath, JSON.stringify(imageLinks));
		fs.writeFileSync(
			excludeFile,
			excludes.join("\n") + (excludes.length ? "\n" : ""),
		);

		runShell(
			"bash",
			[
				"-c",
				'set -o pipefail; tar --exclude-from="$1" -cf - dist | zstd -T0 -1 -q -f -o "$2"',
				"_",
				excludeFile,
				outputPath,
			],
			"pack dist archive",
		);
	} finally {
		fs.rmSync(manifestPath, { force: true });
		fs.rmSync(excludeFile, { force: true });
	}

	const sizeMiB = (fs.statSync(outputPath).size / (1024 * 1024)).toFixed(1);
	console.log(
		`Packed dist -> ${outputPath} (${sizeMiB} MiB, deduplicated ${imageLinks.length} src/assets images)`,
	);
}

function unpack(inputPath) {
	const rootDir = process.cwd();
	if (!fs.existsSync(inputPath)) {
		throw new Error(`Archive not found: ${inputPath}`);
	}

	runShell(
		"bash",
		["-c", 'set -o pipefail; zstd -dc "$1" | tar -xf -', "_", inputPath],
		"unpack dist archive",
	);

	const manifestPath = path.join(rootDir, MANIFEST_REL);
	if (!fs.existsSync(manifestPath)) {
		console.log("Unpacked dist (no image manifest present)");
		return;
	}

	/** @type {Array<[string, string]>} */
	const imageLinks = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
	const distAstroDir = path.join(rootDir, "dist/_astro");
	fs.mkdirSync(distAstroDir, { recursive: true });

	let restored = 0;
	for (const [distName, srcRel] of imageLinks) {
		const src = path.join(rootDir, srcRel);
		const dest = path.join(distAstroDir, distName);
		if (!fs.existsSync(src)) {
			throw new Error(`Missing src asset during unpack: ${srcRel}`);
		}
		if (fs.existsSync(dest)) continue;
		try {
			fs.linkSync(src, dest);
		} catch {
			fs.copyFileSync(src, dest);
		}
		restored++;
	}

	fs.rmSync(manifestPath, { force: true });
	console.log(`Unpacked dist (restored ${restored} images from src/assets)`);
}

const [mode, target] = process.argv.slice(2);
if (mode === "pack" && target) {
	pack(target);
} else if (mode === "unpack" && target) {
	unpack(target);
} else {
	console.error(
		"Usage: node bin/pack-dist-artifact.mjs <pack|unpack> <archive.tar.zst>",
	);
	process.exit(1);
}
