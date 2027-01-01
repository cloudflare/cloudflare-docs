import { describe, expect, it } from "vitest";
import {
	clean,
	issueBody,
	parseCommand,
	parseReply,
} from "./waffle-handoff.mjs";

describe("waffle handoff", () => {
	it("takes !waffle only as a comment's opening word, with the rest as a note", () => {
		expect(parseCommand("!waffle")).toEqual({ note: "" });
		expect(parseCommand("  !waffle\nthe table is stale too\n")).toEqual({
			note: "the table is stale too",
		});
		expect(parseCommand("!waffles")).toBeNull();
		expect(parseCommand("> !waffle")).toBeNull();
		expect(parseCommand("could someone !waffle this")).toBeNull();
	});

	it("reads the write-up from a reply with reasoning and prose around it", () => {
		expect(
			parseReply(
				'<think>hm</think>Here:\n{"title": "A  title", "problem": "P", "change": "- C"}',
			),
		).toEqual({ title: "A title", problem: "P", change: "- C" });
	});

	it("refuses a reply that is not three texts, so the next model is asked", () => {
		expect(() => parseReply("no JSON here")).toThrow();
		expect(() =>
			parseReply('{"title": "T", "problem": "", "change": "- C"}'),
		).toThrow();
		expect(() =>
			parseReply('{"title": "T", "problem": "P", "change": ["- a", "- b"]}'),
		).toThrow();
	});

	it("pings nobody from text written outside", () => {
		expect(clean("cc @someone and @cloudflare/team", 100)).not.toMatch(
			/@[\w-]/,
		);
		const body = issueBody({
			pr: { number: 1, title: "T", user: null },
			files: [{ filename: "a`@someone`.mdx", additions: 1, deletions: 0 }],
			written: { title: "T", problem: "P", change: "- C" },
			commenter: "owner",
			note: "",
		});
		expect(body).not.toMatch(/@[\w-]/);
		expect(body).toContain("by a deleted account");
	});
});
