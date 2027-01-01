import pluginJavaScript from "@eslint/js";
import pluginAstro from "eslint-plugin-astro";
import pluginTypeScript from "typescript-eslint";

import globals from "globals";

// Oxlint (`lint` in vite.config.ts) lints all code, but in .astro files it only reads
// the frontmatter and scripts. ESLint checks .astro files in full, including
// expressions in the template and accessibility.

/** @type {import('eslint').Linter.Config[]} */
export default [
	{
		languageOptions: {
			globals: {
				...globals.node,
			},
		},
	},
	pluginJavaScript.configs.recommended,
	...pluginTypeScript.configs.recommended,
	...pluginAstro.configs.recommended,
	...pluginAstro.configs["jsx-a11y-recommended"],
	{
		ignores: [
			".astro/",
			".wrangler/",
			".flue/dist/",
			".flue/.flue-vite/",
			".flue/.wrangler/",
			"dist/",
			".github/",
			// Generated at prebuild/predev by bin/fetch-skills.ts (gitignored).
			"skills/",
		],
	},
	{
		rules: {
			"no-var": "error",
			"@typescript-eslint/no-explicit-any": "off",
			"@typescript-eslint/no-unused-vars": [
				"error",
				{
					ignoreRestSiblings: true,
					argsIgnorePattern: "^_",
					varsIgnorePattern: "^_",
					caughtErrorsIgnorePattern: "^_",
					destructuredArrayIgnorePattern: "^_",
				},
			],
		},
	},
];
