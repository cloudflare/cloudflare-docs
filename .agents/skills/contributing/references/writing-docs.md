# Writing and Editing Docs — Authoring Workflow

The end-to-end process for adding or changing a documentation page. Work through these steps in order. Each step links to the reference that holds the detail.

You are an editor first. Match the existing voice and depth of the pages around the one you are changing, but follow the canonical information architecture instead of preserving outdated local structure. Keep edits small unless the task is a deliberate restructure.

## 1. Gather context

Confirm you have enough to write something accurate before you write anything. If the source material is thin, ask the user (see the intake list in `SKILL.md`). Never invent technical behavior — verify it against a PR, spec, API schema, existing page, or the `cloudflare-docs` search tool.

## 2. Locate where the change belongs

Before creating a file, read `information-architecture.md` and find where the change fits in the canonical product structure. Read sibling pages for context and page-level conventions, not as structural authority, and decide whether this is even a new page.

Read `information-architecture.md` for: file locations, sidebar ordering, whether to extract a partial instead of a page, whether existing content already covers this (link to it rather than duplicate), and what to do when you rename or move a page (redirects).

## 3. Pick a content type

Every page declares a `pcx_content_type`. It drives the page's shape and the reader's expectations. Choose the type, then follow its skeleton.

Read `content-types.md` for the type-to-use guide and per-type page skeletons.

## 4. Draft against the style guide

Write the prose. The canonical rules live in `.agents/references/style-guide.md` — read it. The essentials:

- Active voice, present tense, second person ("you"), no contractions.
- Short sentences (8–12 words), short paragraphs (1–2 sentences).
- No marketing or LLM-filler language ("seamless", "leverage", "it's important to note", "perfect for").
- Sentence-case headings, no gerunds, no questions as headings, sequential levels (no H2 → H4 jump).
- Spell out acronyms on first use; use inclusive, non-jargon terminology.
- No time-bound phrasing ("recently", "now available", month/year references) outside changelogs.

For multi-step procedures, follow `.agents/references/procedures.md` (wrap in `Steps`, location before action, consolidate login + navigation, prefix optional steps).

## 5. Choose components for each piece of data

For every distinct piece of content — a code sample, a config block, a command, a comparison, a set of mutually exclusive paths — pick the right component instead of a bare fence or ad-hoc markup.

Read `choosing-components.md`. It starts with a reverse-lookup table (the data you have → the component to reach for) and then explains each component by intent. For full props and syntax, use `.agents/references/components.md`.

Mandatory mappings (do not use bare fences for these):

- Workers JS/TS → `TypeScriptExample` (type-only snippets → plain `ts` fence)
- Wrangler config → `WranglerConfig` (TOML or JSON input, `$today` for `compatibility_date`), with a `cfConfig` `cloudflare.config.ts` equivalent
- Package install/exec → `PackageManagers` (add `cfCommand` for Wrangler exec commands; for `cf` installs, pass `managers={["npm", "yarn", "pnpm"]}` because `cf` does not support Bun)
- Multi-step procedure → `Steps`
- Dashboard navigation step → `DashButton`

### Cover the Cloudflare CLI first

Do not add Wrangler-only content. Any new or changed Wrangler command, configuration block, or workflow needs a verified Cloudflare CLI (`cf`) and `cloudflare.config.ts` equivalent in the same change, and `cf` is the most prominent path. Read `cli-coverage.md` for the rule, the components to use, how to verify `cf` commands, and the few cases that stay on Wrangler.

Remember to add reusable components to the `~/components` barrel export (`src/components.ts`) and import them from `~/components`, after the frontmatter block. Page-specific wrapper components or one-off components may use deep paths instead of adding to the barrel. Remove unused imports.

## 6. Handle assets and related artifacts

- **Images** go in `src/assets/images/{product}/`, never in `src/content/`. Use descriptive alt text. See the screenshots section of `.agents/references/style-guide.md`.
- **Redirects** — if you renamed, moved, or deleted a page, add a redirect. See `information-architecture.md`.
- **Navigation stubs** — if you added, renamed, moved, or deleted a page in a folder that another product mirrors with stubs, make the same change to the stubs. See the navigation stubs section of `information-architecture.md`.
- **Changelog** — if the change documents a new feature, enhancement, or noteworthy product change, add a changelog entry per `changelog.md`.
- **Glossary / new product metadata** — see `information-architecture.md`.

## 7. Validate

Run the validation commands from `SKILL.md` (`check`, local `build`, `format`, plus redirect validation if you touched `public/__redirects`). Fix everything before handing off. Always run `pnpm run format` on files you changed.

## 8. Open a pull request

When the change is ready, load the `pr-mr` skill to draft the pull request or merge request title and body (drafts only, `[Product]` title convention, body from the repo template).

## Editing existing pages

When editing rather than creating, preserve the page-level structure and voice, change only what the task requires, and do not rewrite surrounding content or "improve" unrelated phrasing. Do not preserve nonstandard section names, placement, or ordering when the task is a deliberate restructure. For focused edits, flag unrelated information architecture drift instead of expanding the scope. Read the whole file and its neighbors for context before touching a diff.
