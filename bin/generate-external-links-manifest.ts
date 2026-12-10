import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fg from "fast-glob";

export interface ExternalLinkSource {
	file: string;
	line: number;
	product: string;
}

export interface ExternalLinkEntry {
	url: string;
	sources: ExternalLinkSource[];
}

export interface ExternalLinksManifest {
	version: 1;
	commitSha: string | null;
	generatedAt: string;
	filesScanned: number;
	links: ExternalLinkEntry[];
}

/**
 * Domains that are internal, documentation placeholders, or reliably block
 * automated HTTP link checks (auth walls / aggressive bot protection).
 */
const IGNORED_EXACT_HOSTS = new Set([
	"developers.cloudflare.com",
	"dash.cloudflare.com",
	"localhost",
	"127.0.0.1",
	"0.0.0.0",
	"::1",
	"[::1]",
	"example.com",
	"www.example.com",
	"example.org",
	"www.example.org",
	"example.net",
	"www.example.net",
	"mydomain.com",
	"yourdomain.com",
	"domain.com",
	"yoursite.com",
	"acme.com",
	"twitter.com",
	"www.twitter.com",
	"x.com",
	"www.x.com",
	"t.co",
	"linkedin.com",
	"www.linkedin.com",
	"facebook.com",
	"www.facebook.com",
	"instagram.com",
	"www.instagram.com",
]);

const IGNORED_HOST_SUFFIXES = [
	".developers.cloudflare.com",
	".example.com",
	".example.org",
	".example.net",
	".example",
	".test",
	".invalid",
	".localhost",
	".local",
	".internal",
	".yourdomain.com",
	".mydomain.com",
];

const PLACEHOLDER_PATTERN =
	/[{}<>$*]|your_[a-z0-9_]+|\b(?:ACCOUNT_ID|ZONE_ID|API_TOKEN|API_KEY|BUCKET_NAME)\b/i;

function isPrivateOrReservedIp(hostname: string): boolean {
	if (/^10\.\d+\.\d+\.\d+$/.test(hostname)) return true;
	if (/^127\.\d+\.\d+\.\d+$/.test(hostname)) return true;
	if (/^192\.168\.\d+\.\d+$/.test(hostname)) return true;
	const match172 = /^172\.(\d+)\.\d+\.\d+$/.exec(hostname);
	if (match172) {
		const second = Number(match172[1]);
		if (second >= 16 && second <= 31) return true;
	}
	if (/^169\.254\.\d+\.\d+$/.test(hostname)) return true;
	// RFC 5737 documentation IP ranges
	if (/^(?:192\.0\.2|198\.51\.100|203\.0\.113)\.\d+$/.test(hostname))
		return true;
	return false;
}

/**
 * Normalize and validate an external HTTP(S) URL. Returns null if the URL
 * should be skipped (internal, placeholder, invalid, or ignored host).
 */
export function normalizeCheckableExternalUrl(raw: string): string | null {
	const unescaped = raw.trim().replace(/\\([()_&~-])/g, "$1");
	const trimmed = unescaped.replace(/[.,;:]+$/, "");
	if (!trimmed || PLACEHOLDER_PATTERN.test(trimmed)) return null;

	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}

	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
	const host = parsed.hostname.toLowerCase();
	if (!host || !host.includes(".")) return null;
	if (IGNORED_EXACT_HOSTS.has(host)) return null;
	if (IGNORED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix)))
		return null;
	if (isPrivateOrReservedIp(host)) return null;
	// Workers fetch cannot reach Cloudflare's /cdn-cgi/trace endpoint.
	if (parsed.pathname === "/cdn-cgi/trace") return null;

	// Strip fragments — HTTP checks validate the resource, not client-side hashes.
	parsed.hash = "";
	return parsed.toString();
}

/**
 * Derive a product slug from a repo-relative content path.
 * E.g. `src/content/docs/workers/get-started.mdx` -> `workers`.
 */
export function productFromFilePath(filePath: string): string {
	const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
	const match = /^src\/content\/(?:docs|partials|changelog)\/([^/]+)\//.exec(
		normalized,
	);
	return match?.[1] ?? "other";
}

function maskPreservingNewlines(text: string): string {
	return text.replace(/[^\n]/g, " ");
}

/**
 * Replace fenced code blocks, HTML/MDX comments, and inline code spans with
 * spaces while keeping every `\n` in place so line numbers remain exact.
 */
function stripCodeAndComments(content: string): string {
	const lines = content.split("\n");
	let fenceChar: "`" | "~" | null = null;
	let fenceLen = 0;

	const withoutFences = lines
		.map((line) => {
			if (fenceChar === null) {
				const open = /^\s*(`{3,}|~{3,})/.exec(line);
				if (open) {
					fenceChar = open[1][0] as "`" | "~";
					fenceLen = open[1].length;
					return "";
				}
				return line;
			}
			const close = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
			if (close.test(line)) {
				fenceChar = null;
				fenceLen = 0;
			}
			return "";
		})
		.join("\n");

	return withoutFences
		.replace(/<!--[\s\S]*?-->/g, maskPreservingNewlines)
		.replace(/\{\/\*[\s\S]*?\*\/\}/g, maskPreservingNewlines)
		.replace(/`[^`\n]+`/g, maskPreservingNewlines);
}

/**
 * Extract Markdown inline link destinations `](https://...)` from a line,
 * handling balanced parentheses inside URLs (such as Wikipedia links).
 */
function extractMarkdownInlineLinks(line: string): string[] {
	const results: string[] = [];
	const opener = /\]\(\s*(https?:\/\/)/g;
	let match: RegExpExecArray | null;
	while ((match = opener.exec(line)) !== null) {
		const start = match.index + match[0].length - match[1].length;
		let depth = 1;
		let i = start;
		while (i < line.length && depth > 0) {
			const ch = line[i];
			if (ch === "\\" && i + 1 < line.length) {
				i += 2;
				continue;
			}
			if (ch === "(") depth++;
			else if (ch === ")") depth--;
			else if (/\s/.test(ch) || ch === '"' || ch === "'") break;
			if (depth > 0) i++;
		}
		const candidate = line.slice(start, i);
		if (candidate) results.push(candidate);
	}
	return results;
}

/**
 * Extract unique checkable external URLs and their 1-based line numbers from
 * an MDX file.
 */
export function extractExternalLinksFromMdx(
	content: string,
): Array<{ url: string; line: number }> {
	const masked = stripCodeAndComments(content);
	const lines = masked.split("\n");
	const found: Array<{ url: string; line: number }> = [];
	const seenOnLine = new Set<string>();

	const addCandidate = (raw: string, lineNumber: number) => {
		const url = normalizeCheckableExternalUrl(raw);
		if (!url) return;
		const key = `${lineNumber}:${url}`;
		if (seenOnLine.has(key)) return;
		seenOnLine.add(key);
		found.push({ url, line: lineNumber });
	};

	for (let idx = 0; idx < lines.length; idx++) {
		const line = lines[idx];
		if (!line.includes("http://") && !line.includes("https://")) continue;
		const lineNumber = idx + 1;

		for (const raw of extractMarkdownInlineLinks(line)) {
			addCandidate(raw, lineNumber);
		}

		// Markdown reference link definition: [label]: https://...
		const refMatch = /^\s*\[[^\]]+\]:\s*<?(https?:\/\/[^\s>"']+)>?/.exec(line);
		if (refMatch) addCandidate(refMatch[1], lineNumber);

		// HTML/JSX href attributes: href="https://..." or href='https://...'
		const hrefPattern =
			/\bhref\s*=\s*(?:"(https?:\/\/[^"]+)"|'(https?:\/\/[^']+)')/g;
		let hrefMatch: RegExpExecArray | null;
		while ((hrefMatch = hrefPattern.exec(line)) !== null) {
			addCandidate(hrefMatch[1] ?? hrefMatch[2], lineNumber);
		}

		// Frontmatter external_link: https://...
		const fmMatch = /^\s*external_link:\s*["']?(https?:\/\/[^\s"']+)["']?/.exec(
			line,
		);
		if (fmMatch) addCandidate(fmMatch[1], lineNumber);
	}

	return found;
}

export function buildManifestFromFiles(
	files: Array<{ file: string; content: string }>,
	options: { commitSha?: string | null; generatedAt?: string } = {},
): ExternalLinksManifest {
	const byUrl = new Map<string, ExternalLinkSource[]>();

	for (const { file, content } of files) {
		const normalizedFile = file.replace(/\\/g, "/");
		const product = productFromFilePath(normalizedFile);
		const links = extractExternalLinksFromMdx(content);
		for (const { url, line } of links) {
			let list = byUrl.get(url);
			if (!list) {
				list = [];
				byUrl.set(url, list);
			}
			list.push({ file: normalizedFile, line, product });
		}
	}

	const links: ExternalLinkEntry[] = [...byUrl.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([url, sources]) => ({
			url,
			sources: sources.sort(
				(a, b) => a.file.localeCompare(b.file) || a.line - b.line,
			),
		}));

	return {
		version: 1,
		commitSha: options.commitSha ?? null,
		generatedAt: options.generatedAt ?? new Date().toISOString(),
		filesScanned: files.length,
		links,
	};
}

function readArg(flag: string): string | undefined {
	const index = process.argv.indexOf(flag);
	if (index === -1) return undefined;
	return process.argv[index + 1];
}

async function main(): Promise<void> {
	const rootDir = path.resolve(
		path.dirname(fileURLToPath(import.meta.url)),
		"..",
	);
	const outPath =
		readArg("--out") ?? path.join(rootDir, "external-link-check-manifest.json");
	const commitSha = readArg("--commit-sha") ?? process.env.GITHUB_SHA ?? null;

	const paths = await fg(
		["src/content/docs/**/*.mdx", "src/content/partials/**/*.mdx"],
		{ cwd: rootDir, onlyFiles: true },
	);
	paths.sort();

	const files = await Promise.all(
		paths.map(async (file) => ({
			file,
			content: await readFile(path.join(rootDir, file), "utf8"),
		})),
	);

	const manifest = buildManifestFromFiles(files, { commitSha });
	await writeFile(outPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

	const totalRefs = manifest.links.reduce(
		(sum, entry) => sum + entry.sources.length,
		0,
	);
	console.log(
		`Generated external links manifest: ${manifest.links.length} unique URLs (${totalRefs} references) across ${manifest.filesScanned} files -> ${outPath}`,
	);
}

const isEntrypoint =
	process.argv[1] &&
	path.resolve(process.argv[1]) ===
		path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}
