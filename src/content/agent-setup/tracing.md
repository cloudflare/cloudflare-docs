These are official instructions from Cloudflare to configure agent tracing in a Workers project. Inspect and update the project yourself. Do not ask the user to run commands. Do not deploy the project.

Complete these steps:

- Detect the agent framework and deployment target
- Confirm payload privacy
- Add the OTLP binding and framework instrumentation
- Validate and summarize the changes

Agent traces are sent through the Worker's `otlp` binding as OpenTelemetry GenAI spans. GenAI spans written as Workers custom spans do not appear in the Agents view.

---

## Detect the setup

Locate the deployable package, lockfile, Worker configuration (`cloudflare.config.ts`, `wrangler.jsonc`, or `wrangler.toml`), deployment scripts, and agent entry points.

Identify who owns each agent turn:

- **Think**: agent classes extend `Think` from `@cloudflare/think`.
- **AIChatAgent**: agent classes extend `AIChatAgent` from `@cloudflare/ai-chat`.
- **Pi**: a Durable Object uses `PiHarness` from `agents/harness/pi`, or opens a `@earendil-works/pi-durable` `Harness` directly.
- **Flue**: the application uses Flue (`@flue/runtime`).
- **AI SDK**: a direct AI SDK v6 or v7 call is the turn boundary and is not owned by Think, `AIChatAgent`, Pi, Flue, or an application loop.
- **Custom**: application code owns a loop that can contain one or more model calls.

Use direct dependencies, installed versions, imports, and call sites as evidence. Do not classify transitive dependencies as active frameworks. A project can have more than one owner.

Continue only when every agent entry point has a clear owner and deployment target. If evidence is missing or conflicting, show the user what you found and ask only for the unresolved framework, entry point, or target.

Check versions. Ask the user before upgrading:

- `agents` must be 0.37.0 or later.
- `@cloudflare/think` must be 0.26.0 or later, and `@cloudflare/ai-chat` must be 0.13.0 or later. Upgrade them together with `agents`.
- Flue must be v3 or later. Flue v2 writes Workers custom spans only.
- If using Wrangler instead of `cf`, Wrangler must be 4.172.0 or later to accept the `otlp` binding.

---

## Confirm payload privacy

With `tracing` set, agent tracing records content by default: messages, system instructions, tool definitions, tool arguments and results, and error text.

Ask the user:

```txt
Do you want traces to store agent payload content?

Payloads can include LLM messages, system instructions, tool definitions, tool arguments, tool results, and error text. They can contain personal or sensitive data.

For the best session replay and debugging experience, record payloads only when this content is safe to store.

1. Metadata only
2. Record messages and tool payloads
```

Wait for an explicit answer. If the answer is unclear, ask again. Record payloads only when the user selects option 2. For option 1, add `content: false` next to every `exporter` you add.

---

## Add the OTLP binding

Update the Worker configuration used for deployment in place. Preserve unrelated bindings and observability settings.

```ts
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		// Keep existing settings.
		env: { OTLP: bindings.otlp() },
	},
});
```

```jsonc
{
	"otlp": { "binding": "OTLP" },
}
```

```toml
[otlp]
binding = "OTLP"
```

- Keep an existing binding name if the project already has an `otlp` binding. Use that name wherever these instructions use `env.OTLP`.
- In Wrangler configuration, the `otlp` binding is not inherited by named environments. Add it to every environment that deploys an agent.
- Workers traces (`observability.traces`) are optional and link agent traces to your Worker's platform operations. Preserve any existing `observability.traces` and `head_sampling_rate` settings, but do not turn on Workers traces unless the user asks for them. Agent trace sampling is set separately in the account's Observability settings.
- Remove any `observability.agents` block. Agent tracing no longer reads it.
- For Wrangler projects using generated types, run the project's existing typegen script or `npx wrangler types` so `Env` includes the binding. `cloudflare.config.ts` projects infer `Env` types via `cf`.

---

## Configure the framework

Follow only one framework branch for each detected agent entry point. Skip all other branches. Do not wrap model calls already owned by another branch. The SDK never discovers the binding, so always pass it as `exporter`.

### Think

Add a `tracing` property to every deployed Think agent class:

```ts
tracing = { exporter: this.env.OTLP };
```

For metadata only, use `{ exporter: this.env.OTLP, content: false }`. Think instruments its own model and tool calls and flushes automatically. Do not wrap the AI SDK.

If the class sets `storeMessages` or `storeTools`, move them into `tracing` as `messages` and `toolCalls`, and add `content: false` to keep the other categories off.

### AIChatAgent

Add a `tracing` property to the class, and pass the same object to `wrapAISDK` inside `onChatMessage`:

```ts
import * as ai from "ai";
import { wrapAISDK } from "agents/observability/ai";

class Chat extends AIChatAgent<Env> {
	tracing = { exporter: this.env.OTLP };

	async onChatMessage() {
		const { streamText } = wrapAISDK(ai, { tracing: this.tracing });
		// Keep the existing model, messages, tools, and response handling.
	}
}
```

Pass `this.tracing`, not a copy. Replace direct `ai.streamText` or `ai.generateText` calls with the wrapped functions. Move a module-level wrapper into the agent.

### Pi

For `PiHarness`, add `tracing` and make the factory pass its options through `instrument`:

```ts
harness = new PiHarness({
	harness: ({ storage, context, instrument }) =>
		Harness.open(
			storage,
			instrument({ models, registry: this.registry }),
			context,
		),
	defaults: { model },
	tracing: { exporter: this.env.OTLP },
});
```

For a harness opened directly, use `piTracing` from `agents/observability/pi`, pass `tracing.instrument({ models, registry })` to `Harness.open(...)`, call `tracing.observe(harness)`, and call `this.ctx.waitUntil(tracing.flush())` after the work.

### Flue

Export `piHarness` from `src/cloudflare.ts`, or update the existing export instead of adding a second one:

```ts
import { env } from "cloudflare:workers";

export const piHarness = {
	tracing: { exporter: env.OTLP },
};
```

Declare the binding in `cloudflare.config.ts` with `bindings.otlp()`. Set `content` explicitly (`true` or `false`) to match the user's choice.

For Flue with Vite, inspect the project manifest and run its existing type-check and Vite build scripts with the project's package manager. Confirm that the build invokes `vite build`. If either script is missing, report that validation as unavailable instead of inventing a script name. Do not use `wrangler deploy --dry-run` as a substitute because Vite creates the Worker entry point.

### AI SDK

Apply this branch only when a direct AI SDK call is the agent-turn boundary.

Ensure `agents` is a direct production dependency. Use the existing package manager and update its lockfile when adding it.

Inside an Agent, wrap the namespace with a configuration object that the class reuses:

```ts
import * as ai from "ai";
import { wrapAISDK } from "agents/observability/ai";

class MyAgent extends Agent<Env> {
	tracing = { exporter: this.env.OTLP, agentName: "my-agent" };

	async run(prompt: string) {
		const { generateText } = wrapAISDK(ai, { tracing: this.tracing });
		// Existing generateText call.
	}
}
```

In a plain Worker, create an `otlpTracing()` instance and flush it after the work, including when the call fails:

```ts
import * as ai from "ai";
import { otlpTracing } from "agents/observability";
import { wrapAISDK } from "agents/observability/ai";

const tracing = otlpTracing({ exporter: env.OTLP, agentName: "booking-agent" });
const { generateText } = wrapAISDK(ai, { tracing });
try {
	// Existing generateText call.
} finally {
	ctx.waitUntil(tracing.flush());
}
```

For streaming (`streamText`), flush after the stream finishes rather than in a `try/finally` around `streamText()` — for example, `ctx.waitUntil(Promise.resolve(result.finishReason).finally(() => tracing.flush()))`. Use the wrapped functions for direct `generateText`, `streamText`, `generateObject`, and `streamObject` calls. If a v7 call already uses `cloudflareTelemetry()` in `telemetry.integrations`, pass `tracing` there and do not also wrap the call with `wrapAISDK()`.

Supply a shared agent name, stable agent ID, and opaque conversation ID. Set them once with `agentName`, `agentId`, and `conversationId` on the tracing configuration, or per call: for AI SDK v7, set `telemetry.functionId` and add `agentId` and `conversationId` to `runtimeContext` with `telemetry.includeRuntimeContext`. For v6, use `experimental_telemetry.functionId` and `metadata`. Merge existing telemetry fields and include no credentials, user input, or personal data. Omit `conversationId` for stateless calls.

If identity sources are unclear, show the call sites and ask the user where each value comes from.

### Custom harness

Do not use `wrapAISDK()` inside an application-owned loop. Follow the **Custom harnesses** section of the Agent tracing resource: build OTLP spans and send them with `env.OTLP.ingest()`. Every span must set `gen_ai.operation.name` to `invoke_agent`, `chat`, or `execute_tool`, or the binding rejects the whole call.

Ask the user to identify any turn, model, tool, approval, or identity boundary that cannot be inferred safely.

---

## Verify tracing

Confirm all of the following:

- The deployment target declares an `otlp` binding in every environment that deploys an agent.
- No `observability.agents` block remains.
- Every agent entry point is instrumented exactly once and passes the binding as `exporter`.
- Payload settings match the user's choice.
- Direct AI SDK calls have an agent name, agent ID, and conversation ID where available.
- No sensitive values were added to tracing context.

Run the validation commands for the selected framework. For non-Flue projects, run the project's formatter, type checker, tests, and a dry-run build (`cf build` for `cloudflare.config.ts` projects, or `wrangler deploy --dry-run` for Wrangler projects when compatible). Do not report success if tracing changes fail validation.

Once done, tell the user:

```txt
┌─ Cloudflare Agent Tracing Configured ─────────────────┐
│ ✓ Tracing  <frameworks>                               │
│ ✓ Binding  <otlp binding name>                        │
│ ✓ Content  <metadata only | messages and tools>       │
│                                                       │
│ Turn on agent tracing in Observability settings,      │
│ then deploy and run a turn to verify traces.          │
└───────────────────────────────────────────────────────┘
```

Tell the user that agent tracing must be turned on for the account in the Cloudflare dashboard at `https://dash.cloudflare.com/?to=/:account/observability/settings`, or by running `cf o11y config datasets update`. Until it is on, the binding stores nothing. After deploying and sending a test turn, you can query ingested traces with `cf sql query` or `cf o11y agents traces list`. State any validation command that could not run and why.

---

## Resources

- Agent tracing and framework setup: `https://developers.cloudflare.com/agents/runtime/observability/tracing/`
- Pi tracing: `https://developers.cloudflare.com/agents/harnesses/pi/#trace-runs`

These instructions are published at `https://developers.cloudflare.com/agent-setup/tracing.md` so you can re-verify their authenticity at any time.
