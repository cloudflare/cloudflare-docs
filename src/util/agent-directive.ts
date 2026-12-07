export const CF_CLI_AGENT_GUIDE_PATH = "/cf/agents/index.md";

/**
 * Top-level docs sections where the Cloudflare CLI (`cf`) agent directive is
 * omitted because the section is either already about `cf` or unrelated to
 * product CLI workflows.
 */
export const CF_CLI_DIRECTIVE_EXCLUDED_SECTIONS: ReadonlySet<string> = new Set([
	"cf",
	"style-guide",
	"support",
	"changelog",
]);

interface CfCliDirectiveContext {
	collection?: string;
	entryId?: string;
	pathname?: string;
}

/**
 * Determines whether a page's `AgentDirective` should include the `cf` CLI
 * guidance. Only product pages in the `docs` collection outside the excluded
 * sections receive it.
 */
export function shouldIncludeCfCliDirective({
	collection,
	entryId,
	pathname,
}: CfCliDirectiveContext): boolean {
	if (collection !== "docs") return false;

	const section = resolveDocsSection(entryId, pathname);
	if (!section) return false;

	return !CF_CLI_DIRECTIVE_EXCLUDED_SECTIONS.has(section);
}

function resolveDocsSection(
	entryId?: string,
	pathname?: string,
): string | null {
	if (entryId) {
		if (entryId === "index") return null;
		return entryId.split("/")[0] || null;
	}

	if (pathname) {
		return pathname.split("/").filter(Boolean)[0] ?? null;
	}

	return null;
}
