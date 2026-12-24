/// <reference types="astro/client" />

// WebMCP API — https://webmachinelearning.github.io/webmcp/
// Chrome Early Preview Program implementation

interface ToolAnnotations {
	readOnlyHint?: boolean;
}

interface ModelContextClient {
	requestUserInteraction(callback: () => Promise<unknown>): Promise<unknown>;
}

type ToolExecuteCallback = (
	input: object,
	client: ModelContextClient,
) => Promise<unknown>;

interface ModelContextTool {
	name: string;
	title?: string;
	description: string;
	inputSchema?: object;
	execute: ToolExecuteCallback;
	annotations?: ToolAnnotations;
}

interface ModelContextRegisterToolOptions {
	signal?: AbortSignal;
}

interface ModelContext {
	registerTool(
		tool: ModelContextTool,
		options?: ModelContextRegisterToolOptions,
	): Promise<void> | void;
}

interface Document {
	readonly modelContext?: ModelContext;
}

interface Navigator {
	readonly modelContext?: ModelContext;
}

declare namespace App {
	interface Locals {
		/** Per-page repeat counts for `stableId` (src/util/stable-id.ts). */
		stableIdCounts?: Map<string, number>;
	}
}
