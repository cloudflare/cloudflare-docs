// @ts-check
// Oxfmt (`fmt` in vite.config.ts) formats everything else. Prettier is only used for MDX
// in editors. CI and the pre-commit hook do not format MDX.
/** @type {import("prettier").Config} */
export default {
	plugins: ["./plugins/prettier-plugin-cloudflare-docs/index.mjs"],
	useTabs: true,
	overrides: [
		// Custom plugin that prevents prettier from reformatting specific
		// MDX components. Listed elements are preserved verbatim.
		// May become unnecessary once prettier adds MDX v3 support:
		// https://github.com/prettier/prettier/issues/12209
		{
			files: "*.mdx",
			options: {
				parser: "mdx-cloudflare-docs",
				mdxPreserveElements:
					"code,GlossaryTooltip,Steps,Tabs,TabItem,FileTree,WranglerConfig",
			},
		},
	],
};
