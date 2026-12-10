import { Hono } from "hono";
import { hasValidInternalToken } from "./dev-review-routes";
import { reviewMode } from "./review/run-context";
import {
	runArtifactKey,
	type ExternalLinksManifest,
} from "./external-link-check";
import type { ExternalLinkCheckParams } from "../orchestrators/external-link-check-workflow";

export interface DevExternalLinkCheckEnv {
	DOCS_FLUE_INTERNAL_TOKEN?: string;
	DOCS_FLUE_REVIEW_MODE?: string;
	DOCS_FLUE_BUCKET: R2Bucket;
	EXTERNAL_LINK_CHECK: Workflow<ExternalLinkCheckParams>;
	[key: string]: unknown;
}

export const devExternalLinkCheckRoutes = new Hono();

devExternalLinkCheckRoutes.use("*", async (c, next) => {
	const env = c.env as unknown as DevExternalLinkCheckEnv;
	if (!env.DOCS_FLUE_INTERNAL_TOKEN)
		return c.text("Internal token not configured", 500);
	if (
		!(await hasValidInternalToken(
			c.req.header("x-dev-secret"),
			env.DOCS_FLUE_INTERNAL_TOKEN,
		))
	)
		return c.text("Unauthorized", 401);
	await next();
});

/** Start an external-link-check replay; log mode is a dry run. */
devExternalLinkCheckRoutes.post("/", async (c) => {
	const env = c.env as unknown as DevExternalLinkCheckEnv;
	let body: {
		products?: string[];
		urls?: string[];
		manifest?: ExternalLinksManifest;
		skipRecheck?: boolean;
	} = {};
	const text = await c.req.text();
	if (text.trim()) {
		try {
			body = JSON.parse(text) as typeof body;
		} catch {
			return c.text("Invalid JSON body", 400);
		}
	}

	const id = `replay-external-link-check-${Date.now()}`;
	let manifestKey: string | undefined;
	if (body.manifest) {
		manifestKey = runArtifactKey(id, "uploaded-manifest.json");
		await env.DOCS_FLUE_BUCKET.put(manifestKey, JSON.stringify(body.manifest), {
			httpMetadata: { contentType: "application/json" },
		});
	}

	await env.EXTERNAL_LINK_CHECK.create({
		id,
		params: {
			replay: true,
			skipRecheck: body.skipRecheck ?? true,
			products: body.products,
			urls: body.urls,
			manifestKey,
		},
	});
	return c.json({ id, mode: reviewMode(env) }, 202);
});

devExternalLinkCheckRoutes.get("/:id", async (c) => {
	const env = c.env as unknown as DevExternalLinkCheckEnv;
	const instance = await env.EXTERNAL_LINK_CHECK.get(c.req.param("id"));
	const status = await instance.status();
	const output = (status.output as Record<string, unknown> | undefined) ?? null;

	let issueMarkdown: string | null = null;
	if (
		status.status === "complete" &&
		c.req.query("includeIssue") === "1" &&
		output &&
		typeof output.issueArtifactKey === "string"
	) {
		const obj = await env.DOCS_FLUE_BUCKET.get(output.issueArtifactKey);
		if (obj) issueMarkdown = await obj.text();
	}

	return c.json({
		status: status.status,
		output,
		error: status.error ?? null,
		...(issueMarkdown !== null ? { issueMarkdown } : {}),
	});
});
