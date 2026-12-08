---
title: CLI coverage (cf and Wrangler)
description: Rules for covering the Cloudflare CLI (cf) wherever docs add or change Wrangler content.
---

## Scope

Apply these rules to added lines in `src/content/docs/` and `src/content/partials/`. Do not apply them to:

- `src/content/docs/workers/wrangler/` – Wrangler's own documentation.
- `src/content/docs/cf/` – Cloudflare CLI documentation, including migration from Wrangler.
- `src/content/changelog/`.
- Lines inside `<CliVariant cli="wrangler">`, or inside `<TabItem label="Wrangler">` within `<Tabs syncKey="cli">`. These are the Wrangler half of a pair. Use `read_repo_file` to check the enclosing component.
- Content with no `cf` equivalent: `wrangler pages` commands, `pages_build_output_dir`, `pywrangler`, Python Workers (`.py` entrypoints), and `getPlatformProxy`.

## Rules

- If an added `<PackageManagers>` has `type="exec"` and `pkg="wrangler"` but no `cfCommand` prop → add `cfCommand` with the Cloudflare CLI (`cf`) equivalent.
- If an added `<WranglerConfig>` opening tag has no `cfConfig` prop, or an added line is inside a `<WranglerConfig>` block whose opening tag has no `cfConfig` → add `cfConfig` with the `cloudflare.config.ts` equivalent. Exception: a `<WranglerConfig>` inside a `<TabItem>`, where the page must show `cf` with `<CliVariants>` instead.
- If an added `<WranglerCommand>` has no `cfCommand`, or an added `<WranglerNamespace>` has no `cfNamespace` → add the `cf` equivalent prop.
- If an added line in a `sh` or `bash` fenced block runs `wrangler` (for example `npx wrangler deploy` or `wrangler r2 object put`), and the page has no `cf` equivalent next to it → show the `cf` command too, with `<CliVariants>` or `<PackageManagers cfCommand>`.
- If an added `<Tabs syncKey="cli">` has a first `<TabItem>` other than `label="Cloudflare CLI (cf)"` → put the Cloudflare CLI (`cf`) tab first.
- If added prose presents Wrangler and the Cloudflare CLI as alternatives with Wrangler named first (for example "Use Wrangler or `cf` to…") → name the Cloudflare CLI (`cf`) first. Sentences that contrast the two ("Unlike Wrangler, `cf`…") are fine.
- If an added line runs `cf` through Bun (`bunx cf`, `bun cf`, `bun x cf`, `bun run cf`) → `cf` runs on Node.js and does not support Bun. Use `cf` or `npx cf`.

## Example

```mdx
<PackageManagers
	type="exec"
	pkg="wrangler"
	args="r2 bucket create my-bucket"
	cfCommand="cf r2 buckets create --name my-bucket"
/>
```
