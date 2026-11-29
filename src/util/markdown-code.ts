import type { GeneratedMarkdownComponentTransform } from "@cloudflare/nimbus-docs/types";

export const markdownCode: GeneratedMarkdownComponentTransform["render"] = ({
	attrs,
	children,
}) => {
	if (typeof attrs.code !== "string" || !attrs.code.startsWith('"')) {
		return children;
	}

	let code: unknown;
	try {
		code = JSON.parse(attrs.code);
	} catch {
		return children;
	}
	if (typeof code !== "string") return children;

	const lang =
		typeof attrs.lang === "string" && /^[\w+-]+$/.test(attrs.lang)
			? attrs.lang
			: "text";
	const longestRun = Math.max(
		2,
		...(code.match(/`+/g) ?? []).map((run) => run.length),
	);
	const fence = "`".repeat(longestRun + 1);
	return `${fence}${lang}\n${code}\n${fence}`;
};
