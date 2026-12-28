import pluginAstro from "eslint-plugin-astro";

// Oxlint (oxlint.config.ts) lints all code, but it does not read Astro
// templates. ESLint only runs the template and accessibility rules on them.

/** @type {import('eslint').Linter.Config[]} */
export default [
	...pluginAstro.configs.recommended,
	...pluginAstro.configs["jsx-a11y-recommended"],
	{
		ignores: [".astro/", ".wrangler/", ".flue/", "dist/", ".github/"],
	},
];
