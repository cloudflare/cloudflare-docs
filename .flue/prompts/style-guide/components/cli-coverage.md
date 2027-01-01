---
title: CLI coverage (cf and Wrangler)
description: Rules for covering the Cloudflare CLI (cf) wherever docs add or change Wrangler content.
---

## Scope

Apply to added lines in `src/content/docs/` and `src/content/partials/`. Exclude: `src/content/docs/workers/wrangler/`, `src/content/docs/cf/`, `src/content/changelog/`, lines inside `<CliVariant cli="wrangler">` or `<TabItem label="Wrangler">` within `<Tabs syncKey="cli">` (use `read_repo_file` to check the enclosing component), and features with no `cf` equivalent (`wrangler pages`, `pages_build_output_dir`, `pywrangler`, `.py` Workers, `getPlatformProxy`).

## Rules

- `<PackageManagers type="exec" pkg="wrangler">` without `cfCommand` → add `cfCommand` with the `cf` equivalent.
- `<WranglerConfig>` without `cfConfig` (including added lines inside a `<WranglerConfig>` block whose opening tag has no `cfConfig`) → add `cfConfig` with the `cloudflare.config.ts` equivalent. Exception: inside `<TabItem>`, where `<CliVariants>` must show `cf` instead.
- `<WranglerCommand>` without `cfCommand` or `<WranglerNamespace>` without `cfNamespace` → add the `cf` equivalent prop.
- `sh` or `bash` block running `wrangler` with no `cf` equivalent nearby → show `cf` via `<CliVariants>` or `<PackageManagers cfCommand>`.
- `<Tabs syncKey="cli">` whose first `<TabItem>` is not `label="Cloudflare CLI (cf)"` → put the `cf` tab first.
- Prose offering both CLIs with Wrangler named first (not contrast like "Unlike Wrangler, `cf`…") → name the Cloudflare CLI (`cf`) first.
- `cf` run through Bun (`bunx cf`, `bun cf`, `bun x cf`, `bun run cf`) → `cf` requires Node.js; use `cf` or `npx cf`.
