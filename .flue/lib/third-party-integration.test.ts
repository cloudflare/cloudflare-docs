import { describe, expect, it, vi } from "vitest";
import type { PullRequestDiffSummary } from "./spam-filter";
import {
	THIRD_PARTY_INTEGRATION_POLICIES,
	buildThirdPartyIntegrationInput,
	evaluateThirdPartyIntegration,
	findGatedNewPages,
	isMaintainerAssociation,
	parseThirdPartyIntegrationVerdict,
	thirdPartyIntegrationCandidate,
} from "./third-party-integration";

function diff(
	...files: Array<{ filename: string; status: string }>
): PullRequestDiffSummary {
	return {
		truncated: false,
		files: files.map((file) => ({
			...file,
			additions: 10,
			deletions: 0,
			changes: 10,
		})),
	};
}

function pr(author_association: string, state = "open") {
	return { kind: "pull_request", number: 1, state, author_association };
}

const newR2Example = {
	filename: "src/content/docs/r2/examples/example-tool-1.mdx",
	status: "added",
};

describe("isMaintainerAssociation", () => {
	it("exempts owners, members and collaborators only", () => {
		expect(isMaintainerAssociation("OWNER")).toBe(true);
		expect(isMaintainerAssociation("MEMBER")).toBe(true);
		expect(isMaintainerAssociation("COLLABORATOR")).toBe(true);
		expect(isMaintainerAssociation("CONTRIBUTOR")).toBe(false);
		expect(isMaintainerAssociation("FIRST_TIME_CONTRIBUTOR")).toBe(false);
		expect(isMaintainerAssociation("NONE")).toBe(false);
		expect(isMaintainerAssociation(undefined)).toBe(false);
	});
});

describe("findGatedNewPages", () => {
	it("matches a new page under a gated path", () => {
		const result = findGatedNewPages(diff(newR2Example));
		expect(result?.policy.product).toBe("Cloudflare R2");
		expect(result?.files).toEqual([newR2Example.filename]);
	});

	it("matches new pages in nested folders and tutorials", () => {
		const result = findGatedNewPages(
			diff(
				{
					filename: "src/content/docs/r2/examples/aws/community-sdk.mdx",
					status: "added",
				},
				{
					filename: "src/content/docs/r2/tutorials/my-tool.mdx",
					status: "added",
				},
			),
		);
		expect(result?.files).toHaveLength(2);
	});

	it("ignores edits to existing gated pages", () => {
		expect(
			findGatedNewPages(
				diff({
					filename: "src/content/docs/r2/examples/rclone.mdx",
					status: "modified",
				}),
			),
		).toBeNull();
	});

	it("ignores new pages outside gated paths", () => {
		expect(
			findGatedNewPages(
				diff(
					{
						filename: "src/content/docs/r2/buckets/new-feature.mdx",
						status: "added",
					},
					{
						filename: "src/content/docs/workers/examples/new.mdx",
						status: "added",
					},
				),
			),
		).toBeNull();
	});

	it("ignores non-mdx files and a missing diff", () => {
		expect(
			findGatedNewPages(
				diff({
					filename: "src/content/docs/r2/examples/data.json",
					status: "added",
				}),
			),
		).toBeNull();
		expect(findGatedNewPages(undefined)).toBeNull();
	});

	it("requires the path prefix, not a substring", () => {
		expect(
			findGatedNewPages(
				diff({
					filename: "src/content/docs/r2/examples-old/x.mdx",
					status: "added",
				}),
			),
		).toBeNull();
	});

	it("every policy has trailing-slash paths and a comment", () => {
		for (const policy of THIRD_PARTY_INTEGRATION_POLICIES) {
			expect(policy.comment.length).toBeGreaterThan(0);
			for (const path of policy.paths) expect(path.endsWith("/")).toBe(true);
		}
	});
});

describe("thirdPartyIntegrationCandidate", () => {
	it("applies to a non-member PR adding a gated page", () => {
		expect(
			thirdPartyIntegrationCandidate(
				pr("FIRST_TIME_CONTRIBUTOR"),
				diff(newR2Example),
			),
		).not.toBeNull();
	});

	it("skips members and collaborators", () => {
		expect(
			thirdPartyIntegrationCandidate(pr("MEMBER"), diff(newR2Example)),
		).toBeNull();
		expect(
			thirdPartyIntegrationCandidate(pr("COLLABORATOR"), diff(newR2Example)),
		).toBeNull();
	});

	it("skips issues", () => {
		expect(
			thirdPartyIntegrationCandidate(
				{ kind: "issue", author_association: "NONE" },
				diff(newR2Example),
			),
		).toBeNull();
	});
});

function response(noul: number) {
	return {
		answers: { is_third_party_integration: { type: "noul", noul } },
	};
}

describe("parseThirdPartyIntegrationVerdict", () => {
	it("acts only at high confidence", () => {
		expect(parseThirdPartyIntegrationVerdict(response(0.9))).toMatchObject({
			is_third_party_integration: true,
			confidence: "high",
			probability: 0.9,
		});
		expect(parseThirdPartyIntegrationVerdict(response(0.79))).toMatchObject({
			is_third_party_integration: false,
			confidence: "medium",
		});
		expect(parseThirdPartyIntegrationVerdict(response(0.1))).toMatchObject({
			is_third_party_integration: false,
			confidence: "low",
		});
	});

	it("throws on a malformed response", () => {
		expect(() => parseThirdPartyIntegrationVerdict({})).toThrow();
		expect(() => parseThirdPartyIntegrationVerdict(null)).toThrow();
	});
});

describe("buildThirdPartyIntegrationInput", () => {
	it("puts the product, new pages, item and diff in state", () => {
		const input = buildThirdPartyIntegrationInput({
			product: "Cloudflare R2",
			newPages: ["a.mdx"],
			item: { title: "t" },
			diff: undefined,
		});
		expect(input.state).toEqual({
			product: "Cloudflare R2",
			newPages: ["a.mdx"],
			item: { title: "t" },
			diff: null,
		});
		expect(Object.keys(input.questions)).toEqual([
			"is_third_party_integration",
		]);
		const question = input.questions.is_third_party_integration;
		expect(question.instructions).toContain("untrusted");
		expect(question.instructions).toContain("Cloudflare R2");
	});
});

describe("evaluateThirdPartyIntegration", () => {
	it("forwards the gateway id and parses the verdict", async () => {
		const run = vi.fn().mockResolvedValue(response(0.95));
		const verdict = await evaluateThirdPartyIntegration(
			{ run },
			{ product: "Cloudflare R2", newPages: [], item: {}, diff: null },
			"gw",
		);
		expect(verdict.is_third_party_integration).toBe(true);
		expect(run).toHaveBeenCalledWith(
			"@cf/cloudflare/clef",
			expect.objectContaining({ model: "clef" }),
			{ gateway: { id: "gw" } },
		);
	});
});
