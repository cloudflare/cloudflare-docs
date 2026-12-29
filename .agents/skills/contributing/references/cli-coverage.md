# Cloudflare CLI (cf) and Wrangler Coverage

Do not add Wrangler-only content. Every new or changed Wrangler command, config block, or workflow must include a verified Cloudflare CLI (`cf`) and `cloudflare.config.ts` equivalent in the same change, with `cf` leading. When editing a Wrangler-only section, add `cf` coverage to that section and flag the rest of the page to the user rather than migrating it in the same change.

## Leading with cf and choosing components

- **Command reference pages and partials:** use `<Tabs syncKey="cli">` with `<TabItem label="Cloudflare CLI (cf)">` first (`<CfNamespace>` / `<CfCommand>`) and `<TabItem label="Wrangler">` second. Reserve `<Tabs syncKey="cli">` for command references.
- **Other pages:** use the narrowest component from `.agents/references/components.md` (`PackageManagers cfCommand`, `WranglerConfig cfConfig`, `WranglerCommand cfCommand`, `WranglerNamespace cfNamespace`, or `CliVariants`). Keep existing `WranglerConfig` / `PackageManagers` components rather than replacing them with bare fences.
- **Shared prose:** name `cf` first (for example "Use the Cloudflare CLI (`cf`) or Wrangler…") and link to [Get started with `cf`](/cf/get-started/) on first mention. Keep shared notes outside `<CliVariants>` and Wrangler-only caveats inside `<CliVariant cli="wrangler">`.

## Build-safety rules

- Leave a blank line after `<CliVariant cli="...">` and before `</CliVariant>`. Never nest CLI selectors (`cfCommand`, `cfConfig`, `cfNamespace`, `CliVariants`) inside `<CliVariant>`.
- Never put `<WranglerConfig>` inside `<TabItem>`.
- Inside `<Steps>` or numbered lists, do not start a multiline `cfConfig` template literal at column 1; use an indented array joined with `"\n"` or put the step in `<CliVariants>`.

## Verification and cf / cloudflare.config.ts gotchas

Never guess a `cf` command, flag, or config field. Check `cf <command> --help` / `cf schema <command>` (or `node_modules/cf/dist/_meta/commands.json`) and `src/components/config-explorer/config-reference.generated.ts`.

- **Remote default:** `cf` resource commands operate on remote resources by default. Pass `--local` explicitly in local examples and state the default in prose.
- **Runtime:** `cf` runs on Node.js and does not support Bun. Never show `cf` run through Bun.
- **Config syntax:** import helpers from `"cf/config"`, add `.ts` extensions to relative imports, and use `with { type: "cf-worker" }` for Worker entrypoints:

  ```ts
  import { bindings, defineConfig } from "cf/config";
  import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };
  ```

- **Bindings and dates:** omit `id` on auto-provisioned bindings (`bindings.kv()`, `bindings.d1()`, `bindings.r2()`, `bindings.queue()`) unless targeting an existing resource. Use `"$today"` for `compatibilityDate` inside `WranglerConfig cfConfig`, and `"<COMPATIBILITY_DATE>"` in plain fences.
- **Secrets:** declare secrets with `bindings.secret()` before `cf dev`. For deployment examples, show `cf deploy --secrets-file .env`. Tell readers to keep `.env` in `.gitignore`, omit `CLOUDFLARE_API_TOKEN` and other `cf` credentials from it (unless the Worker itself reads them as secrets), and escape literal `$` characters as `\$`. Do not introduce `.secrets.json`.
- **Dev port:** `cf dev` serves on `http://localhost:5173`, not `8787`.

## Exceptions (stay on Wrangler)

Do not invent `cf` commands or workarounds for workflows `cf` does not support: Cloudflare Pages (`wrangler pages` – in `cf` content, link to [Workers static assets](/workers/static-assets/) and [Migrate from Pages to Workers](/workers/static-assets/migration-guides/migrate-from-pages/)), Python Workers (`pywrangler`), `getPlatformProxy`, or missing commands (point to Wrangler or the REST API in one sentence).
