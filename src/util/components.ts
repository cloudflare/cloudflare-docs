import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { mdxjs } from "micromark-extension-mdxjs";
import { fromMarkdown } from "mdast-util-from-markdown";
import {
	mdxFromMarkdown,
	type MdxJsxFlowElement,
	type MdxJsxTextElement,
} from "mdast-util-mdx";
import type { Code } from "mdast";
import { visit } from "unist-util-visit";

type Usage = { count: number; pages: Set<string> };

interface FileUsageCacheEntry {
	hash: string;
	counts: Record<string, number>;
}

interface ComponentsUsageDiskCache {
	version: 1;
	files: Record<string, FileUsageCacheEntry>;
}

const CACHE_FILE = "node_modules/.astro/components-usage-cache.json";
const SCAN_CONCURRENCY = 64;

let usagesPromise: Promise<Record<string, Usage>> | undefined;

function extractFileComponentCounts(content: string): Record<string, number> {
	const counts: Record<string, number> = {};
	if (!content.includes("import")) return counts;

	const tree = fromMarkdown(content, {
		extensions: [mdxjs()],
		mdastExtensions: [mdxFromMarkdown()],
	});

	visit(tree, ["mdxJsxFlowElement", "mdxJsxTextElement"], function (node) {
		const typed = node as MdxJsxFlowElement | MdxJsxTextElement;

		if (!typed.name || typed.name[0] === typed.name[0].toLowerCase()) return;

		counts[typed.name] = (counts[typed.name] ?? 0) + 1;
	});

	visit(tree, "code", function (node: Code) {
		if (node.lang === "mermaid") {
			counts["Mermaid"] = (counts["Mermaid"] ?? 0) + 1;
		}
	});

	return counts;
}

async function readDiskCache(): Promise<Record<string, FileUsageCacheEntry>> {
	try {
		const raw = JSON.parse(
			await readFile(CACHE_FILE, "utf8"),
		) as Partial<ComponentsUsageDiskCache>;
		if (raw.version === 1 && raw.files && typeof raw.files === "object") {
			return raw.files;
		}
	} catch {
		// Cache missing or unreadable — rebuild from scratch.
	}
	return {};
}

async function writeDiskCache(
	files: Record<string, FileUsageCacheEntry>,
): Promise<void> {
	try {
		await mkdir(path.dirname(CACHE_FILE), { recursive: true });
		const tmp = `${CACHE_FILE}.${process.pid}.${Date.now()}.tmp`;
		const payload: ComponentsUsageDiskCache = { version: 1, files };
		await writeFile(tmp, JSON.stringify(payload));
		await rename(tmp, CACHE_FILE);
	} catch {
		// Best-effort cache write; never fail the build if unwritable.
	}
}

async function scanComponentsUsage(): Promise<Record<string, Usage>> {
	const [entities, cachedFiles] = await Promise.all([
		readdir("./src/content/", {
			recursive: true,
			withFileTypes: true,
		}),
		readDiskCache(),
	]);

	const fileNames = entities
		.filter((entity) => entity.isFile() && entity.name.endsWith(".mdx"))
		.map((file) => {
			const parentPath =
				process.platform === "win32"
					? file.parentPath.replaceAll("\\", "/")
					: file.parentPath;
			return parentPath + "/" + file.name;
		});

	const nextCache: Record<string, FileUsageCacheEntry> = {};
	let cacheDirty = Object.keys(cachedFiles).length !== fileNames.length;

	for (let i = 0; i < fileNames.length; i += SCAN_CONCURRENCY) {
		const batch = fileNames.slice(i, i + SCAN_CONCURRENCY);
		const results = await Promise.all(
			batch.map(async (fullName) => {
				const content = await readFile(fullName, "utf8");
				const hash = createHash("sha256").update(content).digest("hex");
				const cached = cachedFiles[fullName];
				if (cached?.hash === hash) {
					return [fullName, cached, false] as const;
				}
				return [
					fullName,
					{ hash, counts: extractFileComponentCounts(content) },
					true,
				] as const;
			}),
		);
		for (const [fullName, entry, changed] of results) {
			nextCache[fullName] = entry;
			if (changed) cacheDirty = true;
		}
	}

	if (cacheDirty) {
		await writeDiskCache(nextCache);
	}

	const usages: Record<string, Usage> = {};
	for (const fullName of fileNames) {
		const { counts } = nextCache[fullName];
		for (const [name, count] of Object.entries(counts)) {
			usages[name] ||= { count: 0, pages: new Set() };
			usages[name].count += count;
			usages[name].pages.add(fullName);
		}
	}

	return usages;
}

export function getComponentsUsage(): Promise<Record<string, Usage>>;
export function getComponentsUsage(component: string): Promise<Usage>;
export async function getComponentsUsage(
	component?: string,
): Promise<Usage | Record<string, Usage>> {
	usagesPromise ??= scanComponentsUsage().catch((error) => {
		usagesPromise = undefined;
		throw error;
	});
	const usages = await usagesPromise;

	if (component) {
		return usages[component] || { count: 0, pages: new Set() };
	}

	return usages;
}
