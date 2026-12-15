import { expect, test, vi } from "vitest";
import { promptIcons } from "./agents";

vi.mock("./agent-setup/agents", () => ({ AGENTS: [] }));

test("only Windsurf may supply a prompt icon without a catalog entry", () => {
	expect(promptIcons(["windsurf"])).toEqual(["windsurf"]);
	expect(() => promptIcons(["copilot"])).toThrow(
		"Missing prompt icon in agent catalog: copilot",
	);
});
