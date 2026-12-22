// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
	livePostPubDate,
	liveUpdates,
	postsLandedAt,
	updateDatesInSource,
	updatesLandedAt,
} from "./changelog-git";

const post = (updates: string) =>
	`---\ntitle: Example\ndate: 2026-10-21\n${updates}---\n\nBody.\n`;

const FIRST = "  - date: 2026-10-21T12:34:00Z\n    summary: First.\n";
const SECOND = "  - date: 2026-10-22\n    summary: Second.\n";

describe("updateDatesInSource", () => {
	test("reads update dates from frontmatter", () => {
		expect(updateDatesInSource(post(`updates:\n${FIRST}${SECOND}`))).toEqual([
			new Date("2026-10-21T12:34:00Z"),
			new Date("2026-10-22T00:00:00Z"),
		]);
	});

	test("returns nothing without updates", () => {
		expect(updateDatesInSource(post(""))).toEqual([]);
	});
});

describe("updatesLandedAt", () => {
	const cwd = process.cwd();
	let dir: string;

	const commit = (content: string, when: string) => {
		fs.writeFileSync(path.join(dir, "post.mdx"), content);
		const env = {
			...process.env,
			GIT_AUTHOR_DATE: "2026-10-21T12:00:00Z",
			GIT_COMMITTER_DATE: when,
		};
		execFileSync("git", ["add", "post.mdx"], { cwd: dir });
		execFileSync("git", ["commit", "-q", "-m", when], { cwd: dir, env });
	};

	beforeAll(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "changelog-git-"));
		execFileSync("git", ["init", "-q"], { cwd: dir });
		execFileSync("git", ["config", "user.email", "test@example.com"], {
			cwd: dir,
		});
		execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });

		commit(post(""), "2026-10-21T01:44:00Z");
		commit(post(`updates:\n${FIRST}`), "2026-10-29T09:00:00Z");
		commit(post(`updates:\n${FIRST}${SECOND}`), "2026-10-30T15:30:00Z");
		// A later edit that keeps both updates must not move them.
		commit(
			post(`updates:\n${FIRST}${SECOND}`) + "More.\n",
			"2026-11-02T08:00:00Z",
		);

		process.chdir(dir);
	});

	afterAll(() => {
		process.chdir(cwd);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test("uses the committer date of the first commit with each update", () => {
		const landed = updatesLandedAt("post.mdx");
		expect(landed.get("update-2026-10-21T12-34")).toEqual(
			new Date("2026-10-29T09:00:00Z"),
		);
		expect(landed.get("update-2026-10-22T00-00")).toEqual(
			new Date("2026-10-30T15:30:00Z"),
		);
	});

	test("dates visible updates by when they went live, newest first", () => {
		const updates = [
			{ date: new Date("2026-10-21T12:34:00Z"), summary: "First." },
			{ date: new Date("2026-10-22T00:00:00Z"), summary: "Second." },
		];
		const live = liveUpdates(updates, "post.mdx", new Date("2026-11-05"));
		expect(live.map(({ anchor, liveAt }) => [anchor, liveAt])).toEqual([
			["update-2026-10-22T00-00", new Date("2026-10-30T15:30:00Z")],
			["update-2026-10-21T12-34", new Date("2026-10-29T09:00:00Z")],
		]);
	});

	test("falls back to the author's date without git history", () => {
		const updates = [{ date: new Date("2026-10-21T12:34:00Z"), summary: "x" }];
		expect(
			liveUpdates(updates, undefined, new Date("2026-11-05"))[0].liveAt,
		).toEqual(new Date("2026-10-21T12:34:00Z"));
	});

	test("returns nothing for untracked files", () => {
		expect(updatesLandedAt("missing.mdx").size).toBe(0);
	});
});

describe("postsLandedAt and livePostPubDate", () => {
	const cwd = process.cwd();
	let dir: string;
	const cutoff = new Date("2026-12-16T04:15:00Z");

	const commitFile = (relPath: string, content: string, when: string) => {
		const fullPath = path.join(dir, relPath);
		fs.mkdirSync(path.dirname(fullPath), { recursive: true });
		fs.writeFileSync(fullPath, content);
		const env = {
			...process.env,
			GIT_AUTHOR_DATE: "2026-12-09T00:00:00Z",
			GIT_COMMITTER_DATE: when,
		};
		execFileSync("git", ["add", relPath], { cwd: dir });
		execFileSync("git", ["commit", "-q", "-m", `${relPath} ${when}`], {
			cwd: dir,
			env,
		});
	};

	beforeAll(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "changelog-posts-git-"));
		execFileSync("git", ["init", "-q"], { cwd: dir });
		execFileSync("git", ["config", "user.email", "test@example.com"], {
			cwd: dir,
		});
		execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });

		// Pre-cutoff post.
		commitFile(
			"src/content/changelog/waf/2026-12-09-waf-release.mdx",
			post(""),
			"2026-12-09T10:00:00Z",
		);
		// Two same-day posts landing after the cutoff.
		commitFile(
			"src/content/changelog/waf/2026-12-16-waf-release.mdx",
			post(""),
			"2026-12-16T10:00:00Z",
		);
		commitFile(
			"src/content/changelog/waf/2026-12-16-emergency-waf-release.mdx",
			post(""),
			"2026-12-16T15:45:00Z",
		);
		// Later edit to the first post must not shift its landed timestamp.
		commitFile(
			"src/content/changelog/waf/2026-12-16-waf-release.mdx",
			post("") + "Edited.\n",
			"2026-12-17T08:00:00Z",
		);

		process.chdir(dir);
	});

	afterAll(() => {
		process.chdir(cwd);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test("gives same-day posts distinct merge timestamps and ignores later edits", () => {
		const landed = postsLandedAt(cutoff);
		expect(
			landed.get("src/content/changelog/waf/2026-12-16-waf-release.mdx"),
		).toEqual(new Date("2026-12-16T10:00:00Z"));
		expect(
			landed.get(
				"src/content/changelog/waf/2026-12-16-emergency-waf-release.mdx",
			),
		).toEqual(new Date("2026-12-16T15:45:00Z"));
		expect(
			landed.has("src/content/changelog/waf/2026-12-09-waf-release.mdx"),
		).toBe(false);
	});

	test("resolves pubDate for same-day, backdated, future-dated, pre-cutoff, and missing files", () => {
		// Same-day posts get distinct timestamps.
		expect(
			livePostPubDate(
				new Date("2026-12-16"),
				"src/content/changelog/waf/2026-12-16-waf-release.mdx",
				cutoff,
			),
		).toEqual(new Date("2026-12-16T10:00:00Z"));
		expect(
			livePostPubDate(
				new Date("2026-12-16"),
				"src/content/changelog/waf/2026-12-16-emergency-waf-release.mdx",
				cutoff,
			),
		).toEqual(new Date("2026-12-16T15:45:00Z"));

		// Backdated post uses merge time.
		expect(
			livePostPubDate(
				new Date("2026-12-14"),
				"src/content/changelog/waf/2026-12-16-waf-release.mdx",
				cutoff,
			),
		).toEqual(new Date("2026-12-16T10:00:00Z"));

		// Future-dated post keeps its scheduled date.
		expect(
			livePostPubDate(
				new Date("2026-12-20"),
				"src/content/changelog/waf/2026-12-16-waf-release.mdx",
				cutoff,
			),
		).toEqual(new Date("2026-12-20T00:00:00Z"));

		// Pre-cutoff post keeps its author date.
		expect(
			livePostPubDate(
				new Date("2026-12-09"),
				"src/content/changelog/waf/2026-12-09-waf-release.mdx",
				cutoff,
			),
		).toEqual(new Date("2026-12-09T00:00:00Z"));

		// Missing filePath (e.g. synthesized WARP releases) falls back to author date.
		expect(livePostPubDate(new Date("2026-12-16"), undefined, cutoff)).toEqual(
			new Date("2026-12-16T00:00:00Z"),
		);
	});
});
