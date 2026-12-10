import { env as workerEnv } from "cloudflare:workers";
import { setProvider } from "@flue/runtime";
import { createAgentRouter } from "@flue/runtime/routing";
import {
	cloudflareBindingProvider,
	type CloudflareAIBinding,
} from "@flue/runtime/cloudflare/workers-ai";
import { Hono } from "hono";
import {
	verifyGitHubSignature,
	getPullRequest,
	getInstallationToken,
} from "./lib/github";
import {
	classifyWebhook,
	isActionable,
	type WebhookClassification,
} from "./lib/webhook-classify";
import { startReviewPipeline, type PipelineEnv } from "./lib/pipeline-entry";
import {
	devReviewRoutes,
	hasValidInternalToken,
} from "./lib/dev-review-routes";
import { devCommentSpamRoutes } from "./lib/dev-comment-spam-routes";
import { devSpamRoutes } from "./lib/dev-spam-routes";
import { devSizeLabelRoutes } from "./lib/dev-size-label-routes";
import { devEffortLabelRoutes } from "./lib/dev-effort-label-routes";
import { devExternalLinkCheckRoutes } from "./lib/dev-external-link-check-routes";
import { clefEvalRoutes } from "./lib/dev-clef-eval-routes";
import {
	processRecommendationEvent,
	type RecommendationEnv,
} from "./lib/run-reviewer-recommendations";
import { parseRecommendationsMode } from "./lib/reviewer-recommendations";
import CodeReviewer from "./agents/code-reviewer";
import StyleGuideReviewer from "./agents/style-guide-reviewer";
import ConventionsReviewer from "./agents/conventions-reviewer";
import ReviewJudge from "./agents/review-judge";

const bindings = workerEnv as unknown as {
	AI: CloudflareAIBinding;
	DOCS_FLUE_AI_GATEWAY_ID?: string;
};

// Configure the model provider at module scope so it is set in every isolate,
// including the per-agent Durable Objects that make model calls. In 2.0 the
// generated entry auto-registers a default `cloudflare` provider; this call
// overrides it to pin the AI Gateway id.
setProvider(
	cloudflareBindingProvider({
		binding: bindings.AI,
		gateway: bindings.DOCS_FLUE_AI_GATEWAY_ID
			? { id: bindings.DOCS_FLUE_AI_GATEWAY_ID }
			: undefined,
	}),
);

type WebhookEnv = PipelineEnv & {
	GITHUB_WEBHOOK_SECRET?: string;
	DOCS_FLUE_INTERNAL_TOKEN?: string;
	DOCS_FLUE_ENABLE_EVAL_ROUTES?: string;
};

const app = new Hono();

app.get("/health", (c) => c.json({ ok: true }));
app.route("/dev/review-run", devReviewRoutes);
app.route("/dev/comment-spam-run", devCommentSpamRoutes);
app.route("/dev/spam-run", devSpamRoutes);
app.route("/dev/size-label-run", devSizeLabelRoutes);
app.route("/dev/effort-label-run", devEffortLabelRoutes);
app.route("/dev/external-link-check-run", devExternalLinkCheckRoutes);

// Trigger a review for a PR by number. Fetches the real PR from GitHub,
// builds the same classification a webhook would, and routes through
// startReviewPipeline — spam gate, Dependabot detection, codeowner checks,
// the full pipeline. Gated behind DOCS_FLUE_INTERNAL_TOKEN.
app.post("/dev/review/:number", async (c) => {
	const env = c.env as unknown as WebhookEnv;
	const secret = env.DOCS_FLUE_INTERNAL_TOKEN;
	if (!secret) return c.text("Internal token not configured", 500);

	const provided = c.req.header("x-dev-secret");
	if (!(await hasValidInternalToken(provided, secret)))
		return c.text("Unauthorized", 401);

	const prNumber = Number(c.req.param("number"));
	if (!Number.isInteger(prNumber) || prNumber <= 0)
		return c.text("Invalid PR number", 400);

	const ghEnv = env as unknown as Record<string, string>;
	const token = await getInstallationToken(ghEnv);
	const pr = await getPullRequest(token, prNumber);

	const classification: WebhookClassification = {
		eventType: "pull_request",
		action: "opened",
		number: prNumber,
		title: pr.title,
		senderLogin: pr.user?.login ?? undefined,
		prAuthorLogin: pr.user?.login ?? undefined,
		isDependabotPr: pr.user?.login === "dependabot[bot]",
		isDependabotReviewEvent: pr.user?.login === "dependabot[bot]",
		isSpamFilterEvent: pr.user?.login !== "dependabot[bot]",
		isCodeReviewEvent: pr.user?.login !== "dependabot[bot]",
		isChangelogDateEvent: pr.user?.login !== "dependabot[bot]",
		isSizeLabelEvent: true,
		isEffortLabelEvent: false,
		isDraft: pr.draft,
		command: null,
		commentId: undefined,
		commentPrAuthorLogin: undefined,
		isCommentSpamEvent: false,
		commentIsOnPullRequest: false,
	};

	if (!isActionable(classification)) {
		return c.json({ acted: false, reason: "No action needed." });
	}

	await startReviewPipeline(env, classification, "");
	return c.json({ acted: true, number: prNumber }, 202);
});

// Dev-only: feed a reviewer-recommendation event into the queue consumer
// pipeline without touching the live queue. Accepts a JSON payload shaped
// exactly like a queue message body (see lib/reviewer-recommendations.ts) and
// runs the same processRecommendationEvent path. Gated behind
// DOCS_FLUE_INTERNAL_TOKEN like /dev/review. Useful for testing the comment
// lifecycle against a real PR before the producer is wired into the queue.
app.post("/dev/recommendations", async (c) => {
	const env = c.env as unknown as RecommendationEnv;
	const secret = (env as unknown as WebhookEnv).DOCS_FLUE_INTERNAL_TOKEN;
	if (!secret) return c.text("Internal token not configured", 500);

	const provided = c.req.header("x-dev-secret");
	if (!(await hasValidInternalToken(provided, secret)))
		return c.text("Unauthorized", 401);

	let payload: unknown;
	try {
		payload = await c.req.json();
	} catch {
		return c.text("Invalid JSON payload", 400);
	}

	let result: Awaited<ReturnType<typeof processRecommendationEvent>>;
	try {
		result = await processRecommendationEvent(payload, env);
	} catch (err) {
		return c.json(
			{
				applied: false,
				error: err instanceof Error ? err.message : String(err),
			},
			502,
		);
	}
	return c.json(
		{
			applied: result.applied,
			reason: result.reason ?? null,
			mode: parseRecommendationsMode(
				env.DOCS_FLUE_RECOMMENDATIONS_MODE ?? env.DOCS_FLUE_REVIEW_MODE,
			),
		},
		result.applied ? 202 : 200,
	);
});

// GitHub webhook ingress. Stateless: verify the HMAC, classify the payload, and
// hand actionable events to the durable review pipeline. There are no internal
// HTTP routes — the orchestrator drives specialist agents via bindings, not
// worker-to-worker HTTP — so no internal-auth middleware is mounted.
app.post("/webhooks/github", async (c) => {
	const env = c.env as unknown as WebhookEnv;

	const secret = env.GITHUB_WEBHOOK_SECRET;
	if (!secret) {
		console.error({
			message: "GITHUB_WEBHOOK_SECRET is not configured; rejecting webhook",
			event: "webhook_misconfigured",
		});
		return c.text("Webhook secret not configured", 500);
	}

	const signature = c.req.header("x-hub-signature-256") ?? "";
	const eventType = c.req.header("x-github-event") ?? "unknown";
	const rawBody = await c.req.text();

	if (!(await verifyGitHubSignature(rawBody, signature, secret))) {
		console.warn({
			message: "GitHub webhook signature verification failed",
			event: "webhook_unauthorized",
			eventType,
		});
		return c.text("Unauthorized", 401);
	}

	let body: Record<string, unknown>;
	try {
		body = JSON.parse(rawBody) as Record<string, unknown>;
	} catch {
		return c.text("Invalid JSON payload", 400);
	}

	const classification = classifyWebhook(eventType, body);
	if (!isActionable(classification)) {
		return c.json({ acted: false, reason: "No action needed." });
	}

	await startReviewPipeline(env, classification, rawBody);
	return c.json({ acted: true }, 202);
});

// ── Eval routes ─────────────────────────────────────────────────────────────
// Mount each reviewable agent behind a shared internal-token gate so
// vitest-evals can drive them over HTTP during CI. Requires both
// DOCS_FLUE_ENABLE_EVAL_ROUTES=1 and DOCS_FLUE_INTERNAL_TOKEN to be set in
// the Worker env. The Vite config only injects these during eval runs
// (DOCS_FLUE_AGENT_EVALS=1), so eval routes are never live in production or
// normal dev.
const EVAL_AGENTS = [
	CodeReviewer,
	StyleGuideReviewer,
	ConventionsReviewer,
	ReviewJudge,
] as const;

const evalGate = async (
	c: Parameters<Parameters<typeof app.use>[1]>[0],
	next: () => Promise<void>,
) => {
	const env = c.env as unknown as WebhookEnv;
	if (env.DOCS_FLUE_ENABLE_EVAL_ROUTES !== "1") return c.text("Not Found", 404);
	const secret = env.DOCS_FLUE_INTERNAL_TOKEN;
	if (!secret) return c.text("Not Found", 404);
	const provided = c.req.header("x-dev-secret");
	if (!(await hasValidInternalToken(provided, secret)))
		return c.text("Unauthorized", 401);
	await next();
};

app.use("/eval/agents/*", evalGate);
app.use("/eval/clef/*", evalGate);
app.route("/eval/clef", clefEvalRoutes);

for (const agent of EVAL_AGENTS) {
	const name = agent.agentName;
	if (!name) continue;
	app.mount(`/eval/agents/${name}`, createAgentRouter(agent).fetch);
}

export default app;
