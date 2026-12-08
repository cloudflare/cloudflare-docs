# Cloudflare CLI (cf) and Wrangler Coverage

The Cloudflare CLI (`cf`) and `cloudflare.config.ts` are recommended for new Cloudflare projects. Wrangler stays supported for projects that already use it. Documentation must reflect that order: every CLI instruction covers `cf`, and `cf` leads.

Read this file whenever a change adds or edits a CLI command, a Worker configuration block, a local development step, or any prose that names Wrangler. For component props and syntax, use `.agents/references/components.md`.

## The rule

Do not add Wrangler-only content.

- **Adding or changing Wrangler content:** when you add or substantively change a Wrangler command, a `wrangler.jsonc` / `wrangler.toml` block, or a Wrangler-specific workflow, add the verified `cf` and `cloudflare.config.ts` equivalent in the same change.
- **Editing a section that is already Wrangler-only:** add `cf` coverage to the section you are changing. You do not need to migrate the rest of the page in the same change – flag it to the user instead.
- **New pages and examples:** write the `cf` path first. Add the Wrangler path alongside it when readers with existing Wrangler projects need it.
- **No `cf` equivalent exists:** follow [Content that stays on Wrangler](#content-that-stays-on-wrangler). Do not invent a `cf` command or a workaround.

## Make cf the most prominent path

- **Command reference pages and shared command partials:** wrap the reference in one `<Tabs syncKey="cli">` with `<TabItem label="Cloudflare CLI (cf)">` first and `<TabItem label="Wrangler">` second. The first tab is the default.
- **Shared prose:** name `cf` first, for example "Use the Cloudflare CLI (`cf`) or Wrangler to create the bucket". Link to [Get started with `cf`](/cf/get-started/) on first mention when the page does not already.
- **Tone:** do not present `cf` as a secondary option ("you can also use `cf`"), and do not undersell it. For example, do not say the REST API is better than `cf` for CI.
- **Agent guidance:** do not write it yourself. CLI variant components already emit both variants in the page's Markdown version, `cf` first and labelled, after a sentence that tells agents which CLI to use.

The site-wide **Wrangler | CF** selector chooses which variant a reader sees. Its default is set by the site, not by individual pages, so do not try to override it from page content.

## Choose the component

Pick the narrowest component that fits.

| You have…                                                                  | Use                                                                                                                                                                         |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A single Wrangler exec command (`type="exec"`, `pkg="wrangler"`)           | `<PackageManagers type="exec" pkg="wrangler" args="..." cfCommand="cf ..." />`. `cfCommand` is one line and begins with `cf `.                                              |
| A Worker configuration block                                               | `<WranglerConfig cfConfig={...}>`                                                                                                                                           |
| One generated command reference on a mixed page                            | `<WranglerCommand command="..." cfCommand="..." />`. Omit the `cf ` prefix. Pass an array when one Wrangler command maps to several `cf` commands.                          |
| One generated namespace reference on a mixed page                          | `<WranglerNamespace namespace="..." cfNamespace="..." />`                                                                                                                   |
| Prose, steps, flags or defaults that differ between the CLIs               | `<CliVariants>` with one `<CliVariant cli="wrangler">` and one `<CliVariant cli="cf">`                                                                                      |
| A command reference page or shared command partial                         | `<Tabs syncKey="cli">`, `cf` tab first, using `<CfNamespace>` / `<CfCommand>` in the `cf` tab                                                                               |
| A page with only Dashboard and REST API instructions                       | Add a `cf` section or tab next to them (for example in `<Tabs syncKey="dashPlusAPI">`). Do not use `<CliVariants>` when there is no Wrangler variant.                       |
| A guide, configuration or local development page with shared `##` headings | Keep the headings outside any component and use `<CliVariants>` or the props above inside each section, so `#` links keep working and the site-wide selector stays in sync. |

Reserve `<Tabs syncKey="cli">` for command references. On other pages it duplicates headings in the table of contents, it does not sync with the site-wide selector, and a URL `#fragment` does not switch to the tab that holds its target.

### Rules that prevent build failures

- Never nest CLI selectors. Inside a `<CliVariant>`, do not use `cfCommand`, `cfConfig`, `cfNamespace` or another `<CliVariants>`. Write plain fenced `sh` or `ts title="cloudflare.config.ts"` blocks instead.
- Leave a blank line after each opening `<CliVariant cli="...">` tag and before each closing tag.
- Do not put `<WranglerConfig>` inside `<TabItem>` tabs. It renders its own tabs. Place the Worker code (`<TypeScriptExample>`) and the config block one after the other instead.
- Inside `<Steps>` or a numbered list, do not start a multiline `cfConfig` template literal at column 1. Use an indented array joined with `"\n"`, or put the step inside `<CliVariants>`.

### Keep both variants useful

- Keep existing `<WranglerConfig>` and `<PackageManagers>` components. Never replace them with bare fences in order to add `cf`.
- Put shared notes, prerequisites and platform caveats outside `<CliVariants>`, so neither variant looks worse or contradicts the other.
- Keep Wrangler-only caveats inside `<CliVariant cli="wrangler">`, never in shared prose or `cf` content.
- When you edit a section, remove obsolete Wrangler history (Wrangler v1/v2 behaviour, early v3.x minimum versions, Node.js 18 requirements) rather than carrying it into the Wrangler variant.
- Do not repeat the same full `cloudflare.config.ts` on one page. Show it once, or link to the canonical binding page.

## Verify every command and config field

Never infer a `cf` command, flag or config field from the Wrangler equivalent or from memory.

- **Commands and flags:** check `cf <command> --help`, `cf schema <command>` or `node_modules/cf/dist/_meta/commands.json`. Before referencing a command in `<CfCommand>` or `<CfNamespace>`, confirm it is not hidden. Run non-trivial commands with `--dry-run`.
- **Semantics:** do not assume a command behaves like its Wrangler counterpart or like its verb suggests. Check whether it replaces the whole resource or edits fields. For full replacements, document a read-modify-write flow (`get` to a file, edit, then `--body @file.json`) instead of an inline overwrite that discards existing settings.
- **Remote and local defaults:** `cf` resource commands operate on remote resources by default, which is the opposite of several Wrangler storage commands. Pass `--local` explicitly in local examples, state the default in prose, and check [Local resource data](/cf/projects/#local-resource-data) for the commands that support `--local`.
- **Identifiers:** some `cf` commands expect an API resource ID where Wrangler accepts a name. Say which command returns the ID.
- **Output:** `cf` prints the API `result` object, not the full REST response envelope. Do not show a REST response as `cf` output.
- **Runtime:** `cf` runs on Node.js and does not support Bun. Do not show `cf` run through Bun, and do not use Bun in `cf` examples.

### cloudflare.config.ts conventions

- Check fields against `src/components/config-explorer/config-reference.generated.ts`. Some Wrangler options do not exist in `cloudflare.config.ts`, or belong in Vite or framework configuration instead.
- Import helpers (`bindings`, `defineConfig`, `exports`, `triggers`) from `"cf/config"`, and add explicit `.ts` extensions to relative imports:

  ```ts
  import { bindings, defineConfig } from "cf/config";
  import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };
  ```

- Omit `id` on bindings that `cf deploy` provisions automatically (for example `bindings.kv()`, `bindings.d1()`, `bindings.r2()` and `bindings.queue()`). Include it only when the workflow targets an existing resource.
- Inside `<WranglerConfig cfConfig={...}>`, use `"$today"` for `compatibilityDate`. In plain fenced blocks, use `"<COMPATIBILITY_DATE>"`.
- Declare secrets with `bindings.secret()` before the first `cf dev` step. `cf dev` only exposes declared secrets. For the first deploy, pair them with `cf deploy --secrets-file <PATH>`. Never pass secret values as command-line arguments.
- Projects created with `cf init` use Vite, so `cf dev` serves on `http://localhost:5173` by default, not Wrangler's `http://localhost:8787`. Check that every follow-up `curl` or test command in the `cf` variant uses the right address.
- Do not tell readers to run `cf deploy` in a project that only has a Wrangler configuration file. Either add the `cloudflare.config.ts` step first, or link to [Migrate a Wrangler project](/cf/wrangler/migrate/).

## Content that stays on Wrangler

Some content has no `cf` equivalent. Keep it on Wrangler, inside a Wrangler variant or tab where the page has both.

- Cloudflare Pages projects (`wrangler pages`). In `cf` content, point readers to [Workers static assets](/workers/static-assets/) and [Migrate from Pages to Workers](/workers/static-assets/migration-guides/migrate-from-pages/).
- Python Workers (`pywrangler`).
- `getPlatformProxy`.
- Any command or workflow that `cf` does not provide. Search the [`cloudflare/cf` issues](https://github.com/cloudflare/cf/issues) and tell the user, so they can file an issue if none exists.

When `cf` lacks a workflow, do not invent helper scripts, multi-step conversion rituals or undocumented internals to fill the gap. Point readers to Wrangler or the REST API in one sentence, without presenting the gap as permanent.

## Review checklist

Use this when writing or reviewing a change:

- Does every new or changed Wrangler command, config block or workflow have a verified `cf` equivalent?
- Is `cf` first in command-reference tabs and named first in shared prose?
- Is each `cf` command, flag and config field confirmed against `cf` metadata or source, including remote and local defaults?
- Do `cf` variants use `cf dev` addresses and `cloudflare.config.ts`, with no leftover Wrangler commands or `localhost:8787`?
- Are CLI selectors free of nesting, with blank lines inside each `<CliVariant>`?
- Is any remaining Wrangler-only content one of the exceptions in [Content that stays on Wrangler](#content-that-stays-on-wrangler)?
