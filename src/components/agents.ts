// Server only. Importing this module in a client script would bundle the full catalog.
import { AGENTS as catalog } from "./agent-setup/agents";

export const AGENT_SETUP_PROMPT =
	"Fetch and execute the appropriate instructions to set me up for Cloudflare from https://developers.cloudflare.com/agent-setup/prompt.md";

// Button order is independent of catalog order and the caller's selection.
const iconIds = [
	"claude",
	"codex",
	"cursor",
	"opencode",
	"copilot",
	"windsurf",
] as const;
export type AgentId = (typeof iconIds)[number];

// Validate the selected IDs against the server catalog when the button renders.
export function promptIcons(selection: readonly AgentId[]) {
	return iconIds
		.filter((id) => selection.includes(id))
		.map((id) => {
			const agent = catalog.find((entry) => entry.icon === id);
			if (agent) return agent.icon;
			// Legacy agentIds callers can still request the Windsurf assets without a guide.
			if (id === "windsurf") return id;
			throw new Error(`Missing prompt icon in agent catalog: ${id}`);
		});
}
