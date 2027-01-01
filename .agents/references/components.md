# Cloudflare Docs — Component Reference

Full usage details for MDX components available in this repository. Add reusable components to the `~/components` barrel export (`src/components.ts`) and import them from `~/components`. Page-specific wrapper components or one-off components may use deep paths instead of adding to the barrel. Imports must appear after the frontmatter block.

---

## Render (partials)

Embeds a reusable MDX partial from `src/content/partials/{product}/{file}.mdx`. The primary content reuse mechanism — prefer this over copy-pasting content.

```mdx
import { Render } from "~/components";

<Render file="partial-name" product="workers" />

<!-- With parameters: -->

<Render file="partial-name" product="workers" params={{ key: "value" }} />
```

If the partial defines `params` in its frontmatter, all required params must be provided. Optional params are suffixed with `?` in the partial frontmatter.

```yaml
# partial frontmatter
params:
  - product
  - deprecated?
```

Inside the partial, params are referenced as JS expressions: `{props.product}`. For optional params with Markdown formatting, use `{props.deprecated && <Markdown text={props.deprecated} />}`.

---

## TypeScriptExample

Renders a TypeScript code block and auto-generates a JavaScript tab using `ts-blank-space`. **Required for all Workers JS/TS examples** — do not use bare `ts`/`js` fences.

Exception: a snippet that only contains types (`type`, `interface`, `declare`) has no JavaScript equivalent, so the JS tab would be empty. Show type definitions in a plain `ts` fence. The build fails if a `TypeScriptExample` produces an empty JS tab.

````mdx
import { TypeScriptExample } from "~/components";

<TypeScriptExample filename="src/index.ts">
```ts
export default {
  async fetch(req, env): Promise<Response> {
    return new Response("Hello World");
  }
} satisfies ExportedHandler<Env>;
````

</TypeScriptExample>
```

Props:

- `filename` — optional, must end in `.ts`. The JS tab shows the `.js` equivalent.
- `playground` — boolean. Adds "Run Worker in Playground" button to the JS tab.
- `omitTabs` — boolean. Renders the JavaScript and TypeScript `TabItem`s without their own `Tabs` wrapper, so you can place them inside a parent `<Tabs syncKey="workersExamples">` next to other languages, such as a Python `TabItem`.
- `code` — object. Astro `Code` component props (e.g. `{ collapse: "1-2" }`). Apply to both tabs.

Note: Code fence options (`collapse={1-2}`, etc.) cannot be set on the fence directly — pass them via the `code` prop instead.

---

## WranglerConfig

Renders Wrangler config with synced TOML and JSON tabs, auto-converting between formats. **Required for all Wrangler configuration examples** — do not use bare `toml`/`jsonc` fences.

````mdx
import { WranglerConfig } from "~/components";

<WranglerConfig>
```toml
name = "my-worker"
main = "src/index.ts"
compatibility_date = "$today"

[[d1_databases]]
binding = "DB"
database_name = "prod-d1-tutorial"
database_id = "<unique-ID-for-your-database>"
````

</WranglerConfig>
```

- Always provide TOML or JSON as input — the other format is auto-generated.
- Use `$today` for `compatibility_date`. It is replaced with the current date at build time and injects a comment telling readers to keep it current.
- Use `removeSchema` prop to omit the `$schema` line from JSON output (useful for config snippets rather than full files).
- Use `cfConfig` to supply a reviewed `cloudflare.config.ts` alternative and surface the shared CLI selector.
- If a feature requires a minimum `compatibility_date`, note it in a `:::note` admonition above or below the config block.

---

## CliVariants / CliVariant

Shows Wrangler and Cloudflare CLI (`cf`) versions of the same passage – a paragraph, a list of steps, or a short procedure – behind the shared CLI selector. Use it when the prose differs between the CLIs. For a single command or config block, use `cfCommand` / `cfConfig` / `cfNamespace` on the existing components instead.

````mdx
import { CliVariant, CliVariants } from "~/components";

<CliVariants>
<CliVariant cli="wrangler">

Sign in with Wrangler:

```sh
npx wrangler login
```

</CliVariant>
<CliVariant cli="cf">

Sign in with `cf`:

```sh
cf auth login
```

</CliVariant>
</CliVariants>
````

- Exactly one `cli="wrangler"` and one `cli="cf"` child, with all content inside them. The build fails otherwise.
- Leave a blank line after each opening `<CliVariant>` tag and before each closing tag so the content is parsed as Markdown.
- Do not nest `CliVariants`, and do not put components with their own CLI selector (`cfCommand`, `cfConfig`, `cfNamespace`) inside a variant – the build fails. Write the cf command directly in the cf variant.
- Keep headings outside the component. If both variants must start with the same heading, pass its ID as `anchorId` on `CliVariants`.
- The page's Markdown version includes both variants, cf first, each labelled, after a sentence telling agents to use `cf` for new projects and the project's existing CLI otherwise. Do not write that guidance yourself.

---

## PackageManagers

Shows a command across npm, yarn, pnpm, and bun in synced tabs. **Required for package install/exec commands** — do not use bare `sh` fences for these.

```mdx
import { PackageManagers } from "~/components";

<!-- Install a package: -->

<PackageManagers pkg="wrangler" />

<!-- Install a global package (omit bun for cf, which does not support Bun): -->

<PackageManagers pkg="cf" global managers={["npm", "yarn", "pnpm"]} />

<!-- Execute a command: -->

<PackageManagers type="exec" pkg="wrangler" args="init my-project" />

<!-- Show reviewed Wrangler and Cloudflare CLI equivalents: -->

<PackageManagers
	type="exec"
	pkg="wrangler"
	args="deploy"
	cfCommand="cf deploy"
/>
```

Use `global` only for packages designed to be installed globally. Use `cfCommand` only for a reviewed, single-line `cf` equivalent of a Wrangler execution command. The value is the complete alternative command and must begin with `cf `; `args` continues to define only the Wrangler invocation. Unlike `WranglerCommand`'s `cfCommand` prop, this prop includes the `cf` prefix. Supplying it surfaces the shared CLI selector. Existing calls without `cfCommand` remain Wrangler-only.

Use `managers` to show only supported package managers when a command or workflow has been validated with a subset. For example, `<PackageManagers type="dlx" pkg="create-foldkit-app@latest" args="--name my-foldkit-app" managers={["npm"]} />` shows only the npm command. Without this prop, the component shows every manager supported by the command type. When installing `cf` (globally or as a dev dependency, including `cf@latest`), always pass `managers={["npm", "yarn", "pnpm"]}` to omit Bun, because `cf` does not support Bun.

---

## Tabs / TabItem

For showing different ways to accomplish the same thing. Use when there are mutually exclusive paths (Dashboard vs. API vs. Terraform, different languages, etc.).

```mdx
import { Tabs, TabItem } from "~/components";

<Tabs syncKey="dashPlusAPI">
	<TabItem label="Dashboard">Dashboard instructions</TabItem>
	<TabItem label="API">API instructions</TabItem>
	<TabItem label="Terraform">Terraform instructions</TabItem>
</Tabs>
```

Standard `syncKey` values (sync tab selection across the page):

- `dashPlusAPI` — Dashboard / API / Terraform
- `workersExamples` — JavaScript / TypeScript / Python / Rust

Do not nest tabs inside tabs — restructure into separate headings instead. The "primary answer" should always be the first tab, visible without interaction.

---

## Steps

Wraps a numbered Markdown list to render as a visual step-by-step procedure. Use for all multi-step procedures in how-to and tutorial pages. Alternatively, use `<Step>` children instead of a numbered list:

```mdx
import { Steps } from "~/components";

<Steps>
1. Log in to the [Cloudflare dashboard](https://dash.cloudflare.com) and select your account.
2. Go to **DNS** > **Records**.
3. Select **Add record**.
</Steps>
```

```mdx
import { Steps, Step } from "~/components";

<Steps>
	<Step title="Install">
		Run <code>npm install</code>.
	</Step>
	<Step title="Configure">
		Edit <code>config.json</code>.
	</Step>
</Steps>
```

---

## Details

Collapsible section. Use for supplementary content that would clutter the main flow — advanced options, long code examples, background context.

```mdx
import { Details } from "~/components";

<Details header="Advanced configuration">Content shown when expanded.</Details>

<!-- Open by default: -->

<Details header="Required reading" open={true}>
	Content visible without interaction.
</Details>
```

Props: `header` (required, string), `open` (optional boolean, defaults to `false`), `id` (optional, adds HTML id to the element).

---

## Plan

Displays plan availability. Use at the top of overview pages or near features with plan restrictions.

```mdx
import { Plan } from "~/components";

<Plan type="all" />         <!-- Available on all plans -->
<Plan type="paid" />        <!-- Paid plans only -->
<Plan type="pro" />         <!-- Pro and above -->
<Plan type="business" />    <!-- Business and above -->
<Plan type="enterprise" />  <!-- Enterprise-only -->
<Plan type="add-on" />      <!-- Available as add-on -->
<Plan type="ent-add-on" />  <!-- Enterprise add-on -->
<Plan type="workers-all" /> <!-- All Workers plans -->
<Plan type="workers-paid" /><!-- Workers paid plans -->
<Plan type="beta" />        <!-- Open beta -->
<Plan type="private-beta" /><!-- Private beta -->
```

---

## GlossaryTooltip

Renders a focusable hover tooltip with a glossary definition. Pulls from `src/content/glossary/`. Defaults to the short definition (text before the first line break in `general_definition`).

```mdx
import { GlossaryTooltip } from "~/components";

<GlossaryTooltip term="active-zone">active zone</GlossaryTooltip>

<!-- With prepended text: -->

<GlossaryTooltip term="active-zone" prepend="An ">
	active zone
</GlossaryTooltip>

<!-- With a link on the inner text: -->

<GlossaryTooltip term="active-zone" link="/dns/glossary/">
	active zone
</GlossaryTooltip>
```

Props: `term` (required, matches a YAML entry key), `prepend` (optional text prepended to the definition), `link` (optional, wraps the inner text in a link).

---

## GlossaryDefinition

Pulls a glossary definition inline into the page body.

```mdx
import { GlossaryDefinition } from "~/components";

<GlossaryDefinition term="active-zone" prepend="An active zone is " />
```

Props: `term` (required), `prepend` (optional).

---

## Glossary

Renders a full product-level glossary table. Used on dedicated `glossary.mdx` pages.

```mdx
---
title: Glossary
pcx_content_type: glossary
---

import { Glossary } from "~/components";

Review the definitions for terms used across Cloudflare's DNS documentation.

<Glossary product="dns" />
```

Glossary data lives in `src/content/glossary/{product}.yaml`. Schema:

```yaml
productName: DNS
entries:
  - term: active zone
    general_definition: |-
      a DNS zone that is active on Cloudflare requires changing its nameservers to Cloudflare's for management.
    associated_products:
      - Cloudflare One
```

Fields: `productName` (required), `entries[].term` (required), `entries[].general_definition` (required, start lowercase unless proper noun), `entries[].associated_products` (optional array).

---

## InlineBadge

Renders a small inline status badge. **Avoid inline badges** — prefer mentioning status (beta, alpha) in prose, or use the `Badge` component in the page heading.

```mdx
import { InlineBadge } from "~/components";

<InlineBadge preset="beta" />         <!-- Orange -->
<InlineBadge preset="alpha" />        <!-- Green -->
<InlineBadge preset="deprecated" />   <!-- Red -->
<InlineBadge preset="early-access" /> <!-- Blue -->
<InlineBadge preset="legacy" />       <!-- Red -->
<InlineBadge text="Custom text" />
```

---

## DashButton

Renders a button linking to a validated Cloudflare dashboard deeplink. Preferred over bare links for in-procedure dashboard navigation steps.

```mdx
import { DashButton } from "~/components";

1. Go to the **WAF** page.

   <DashButton url="/?to=/:account/application-security/waf" />

<!-- Zero Trust dashboard: -->

<DashButton url="/?to=/:account/access/ai-controls" zeroTrust />
```

Props: `url` (required, must exist in `src/content/dash-routes/index.json` — build fails otherwise), `buttonName` (optional, overrides default label), `zeroTrust` (boolean, uses Zero Trust routes).

---

## DirectoryListing

Auto-generates a listing of child pages. Used in `navigation` and `overview` pages.

```mdx
import { DirectoryListing } from "~/components";

<DirectoryListing />
```

---

## Badge

Nimbus component. Displays a coloured status badge. Use in page headings to indicate beta, new, deprecated, etc. Prefer this over `InlineBadge` for heading-level status labels.

```mdx
import { Badge } from "~/components";

<Badge text="Beta" variant="caution" />
<Badge text="New" variant="tip" />
<Badge text="Deprecated" variant="danger" />
```

Variants: `note` (blue), `tip` (purple), `caution` (orange), `danger` (red), `success` (green), `default`, `info`, `warning`, `cyan`, `orange`, `steel`.

Can also be added to the sidebar via frontmatter without importing:

```yaml
sidebar:
  badge:
    text: Beta
    variant: caution
```

---

## Card / LinkTitleCard / ListCard

Nimbus components for styled card containers. Used on overview and navigation pages. Pass `icon` as an Iconify icon name (e.g. `ph:rocket-launch`).

```mdx
import { Card, LinkTitleCard, ListCard } from "~/components";

<!-- Informational card with icon -->

<Card title="Check this out" icon="ph:puzzle-piece">
	Interesting content you want to highlight.
</Card>

<!-- Card that links to another page -->

<LinkTitleCard
	title="Get started"
	icon="ph:rocket-launch"
	href="/workers/get-started/"
>
	Deploy your first Worker in minutes.
</LinkTitleCard>

<!-- Card with a list of links -->

<ListCard title="Resources" icon="ph:book-open">
	- [Docs](/workers/) - [API reference](/api/)
</ListCard>
```

---

## YouTube

Embeds a YouTube video by ID.

```mdx
import { YouTube } from "~/components";

<YouTube id="XHvmX3FhTwU" />
```

---

## Stream

Embeds a Cloudflare Stream video. Use `id` + `title` for a specific video, or `file` to reference an entry in `src/content/stream/`.

```mdx
import { Stream } from "~/components";

<!-- By video ID: -->

<Stream
	id="86f22d1f760b77cdc349f89b25b63c3e"
	title="Video title"
	thumbnail="https://example.com/thumbnail.jpg"
/>

<!-- By stream collection file: -->

<Stream file="warp-1-basics" />
```

Props: `id` (required unless using `file`), `title` (required unless using `file`), `thumbnail` (timestamp or URL), `chapters` (record of label → timestamp), `expandChapters` (boolean), `showMoreVideos` (boolean, default `false`), `file` (collection entry name — mutually exclusive with `id`/`title`/`thumbnail`/`chapters`).

---

## APIRequest

Generates a formatted `curl` command from the Cloudflare OpenAPI schema. Use for Cloudflare API endpoints. Path variables not supplied via `parameters` default to shell variable format (e.g. `$ZONE_ID`).

```mdx
import { APIRequest } from "~/components";

<!-- GET with query parameters: -->

<APIRequest
	path="/zones/{zone_id}/page_shield/scripts"
	method="GET"
	parameters={{ direction: "asc" }}
/>

<!-- PUT with JSON body: -->

<APIRequest
	path="/zones/{zone_id}/api_gateway/settings/schema_validation"
	method="PUT"
	json={{ validation_default_mitigation_action: "block" }}
/>

<!-- POST with form data: -->

<APIRequest
	path="/accounts/{account_id}/images/v2/direct_upload"
	method="POST"
	form={{ requireSignedURLs: true }}
/>
```

Props: `path` (required), `method` (required), `parameters` (URL path + query substitutions), `json` (JSON body), `form` (FormData body), `roles` (API token roles filter — `true` shows all, `false` hides, string filters by substring), `code` (Astro `Code` options).

---

## CURL

Generates a `curl` command for arbitrary (non-Cloudflare-API) URLs. Use when `APIRequest` is not appropriate.

```mdx
import { CURL } from "~/components";

<CURL
	url="https://api.example.com/endpoint"
	method="POST"
	json={{ key: "value" }}
	query={{ foo: "bar" }}
/>
```

Props: `url` (required), `method` (default `GET`), `headers`, `json`, `form`, `query`, `code` (Astro `Code` options).

---

## CfCommand

Renders one Cloudflare CLI command from the installed, version-pinned `cf` package metadata. Use it for native CF command reference pages; do not hand-author descriptions or arguments.

```mdx
import { CfCommand } from "~/components";

<CfCommand command="deploy" />
<CfCommand command="auth whoami" headingLevel={3} />
```

Props: `command` (required, without the `cf` prefix), `headingLevel` (default `2`).

---

## WranglerCommand

Renders the full CLI reference for a Wrangler command, auto-generated from the installed Wrangler version. Used in Wrangler reference documentation.

```mdx
import { WranglerCommand } from "~/components";

<WranglerCommand command="deploy" />
<WranglerCommand command="d1 execute" />

<!-- Add an explicitly reviewed CF equivalent from the pinned metadata: -->

<WranglerCommand command="deploy" cfCommand="deploy" />

<!-- One Wrangler command can correspond to multiple CF commands: -->

<WranglerCommand command="d1 execute" cfCommand={["d1 query", "d1 raw"]} />

<!-- With custom description: -->

<WranglerCommand
	command="deploy"
	description={"Deploy a [Worker](/workers/)"}
/>
```

Props: `command` (required), `headingLevel` (default `2`), `description` (overrides Wrangler default), `cfCommand` (a reviewed CF command or command array; surfaces the shared CLI selector). Explain partial or non-equivalent workflows in the surrounding page content.

---

## Markdown

Renders a Markdown string inside a JSX context. Primarily useful for formatting variables passed into partials via `Render`.

```mdx
import { Markdown } from "~/components";

<Markdown text="**bold** and [a link](/path/)" />

<!-- In a partial, for a formatted variable: -->

<Markdown text={props.instructions} />
```

Limitations: no MDX features, no Astro image optimization, no syntax highlighting in code blocks, no heading IDs or table of contents entries. Use sparingly — prefer standard Markdown prose when not inside a JSX context.

---

## AnchorHeading

Creates a heading with a custom anchor ID — useful when writing headings inside components or non-Markdown files. In regular MDX, headings get anchors automatically via rehype plugins, so this is rarely needed. To override a heading ID in MDX, use an inline comment instead:

```mdx
## My heading {/* custom-anchor */}
```

When you do need the component:

```mdx
import { AnchorHeading } from "~/components";

<AnchorHeading
	title="How to use AnchorHeading"
	slug="use-anchorheading"
	depth={2}
/>
```

Props: `title` (required, heading text), `slug` (optional, custom anchor ID — defaults to slugified `title`), `depth` (heading level, e.g. `2` for H2).

---

## LinkButton

Renders a styled link button. Useful for primary CTAs on overview and get-started pages.

```mdx
import { LinkButton } from "~/components";

<LinkButton href="/workers/get-started/">Get started</LinkButton>
<LinkButton href="/workers/get-started/" variant="secondary" icon>
	More information
</LinkButton>
<LinkButton href="/workers/get-started/" variant="minimal">
	Other stuff
</LinkButton>
```

Variants: `primary` (default), `secondary`, `minimal` (maps to `ghost`). Pass `icon` as a boolean to append a caret-right that nudges on hover.

---

## LinkCard / CardGrid

Nimbus component. Renders a card with a title, description, and link. Use `CardGrid` to display multiple cards in a grid layout. Pass `icon` as an Iconify icon name.

```mdx
import { LinkCard, CardGrid } from "~/components";

<LinkCard
	title="Get started"
	description="Deploy your first Worker in minutes."
	href="/workers/get-started/"
/>

<CardGrid>
	<LinkCard title="Workers" description="..." href="/workers/" />
	<LinkCard title="Pages" description="..." href="/pages/" />
</CardGrid>
```

---

## FileTree

Nimbus component. Displays a file and directory tree. Use bold to highlight the current file.

```mdx
import { FileTree } from "~/components";

<FileTree>- src/ - index.ts - **worker.ts** - wrangler.toml</FileTree>
```

---

## Description

Renders a short description block directly below the page title. Prefer the `summary` frontmatter field for most use cases — use this component only when you need the description to appear conditionally or within a component.

```mdx
import { Description } from "~/components";

<Description>A short description rendered below the page title.</Description>
```

---

## Feature

Renders a feature card with a name and link. Used on product overview pages to list available features.

```mdx
import { Feature } from "~/components";

<Feature header="Durable Objects" href="/durable-objects/">
	Coordinate state and logic across Workers with strongly consistent storage.
</Feature>
```

Props: `header` (required, feature name), `href` (required, link to feature docs), `target` (optional, `"_blank"` to open the link in a new tab). Body text is the feature description.

---

## RelatedProduct

Renders a related product card with an icon, name, and link. Used on overview pages to surface related Cloudflare products.

```mdx
import { RelatedProduct } from "~/components";

<RelatedProduct header="R2" href="/r2/" product="r2">
	Store large amounts of unstructured data without egress fees.
</RelatedProduct>
```

Props: `header` (required, product name), `href` (required), `product` (required, slugified product name for icon lookup). Body text is the product description.

---

## ProductChangelog

Embeds changelog entries for a product inline on a docs page.

```mdx
import { ProductChangelog } from "~/components";

<ProductChangelog product="workers" />
<ProductChangelog area="platform" />
```

Props: `product` and `area` are mutually exclusive. `hideEntry` (string, hides a specific entry by id). `publish_future_dated_entry` (boolean, default `false` — set `true` to show future-dated entries, e.g. for WAF scheduled changelogs). `numberOfEntries` (number, limits the number of entries shown).

---

## ProductAvailabilityText

Renders a product's lifecycle status (Beta, Alpha, etc.) inline. Renders nothing for GA products, so safe to leave in place as a product matures.

```mdx
import { ProductAvailabilityText } from "~/components";

Cloud Connector <ProductAvailabilityText product="cloud-connector" /> lets you route traffic to public cloud providers.
```

Props: `product` (required, slug matching a file in `src/content/directory/`), `parentheses` (string `"true"`/`"false"`, default `"true"` — wraps output in parentheses).

---

## PublicStats

Renders a live public statistic inline in prose. Available IDs are defined in `src/components/PublicStats.astro`.

```mdx
import { PublicStats } from "~/components";

Cloudflare has data centers in <PublicStats id="data_center_cities" />.
Our network handles <PublicStats id="total_bandwidth" />.
```

To add or update stats, edit `src/components/PublicStats.astro`.

---

## ResourcesBySelector

Displays a filterable list of docs pages pulled by `pcx_content_type` and/or `products` frontmatter. Used on example and tutorial index pages.

```mdx
import { ResourcesBySelector } from "~/components";

<ResourcesBySelector
	directory="workers/examples/"
	types={["example"]}
	filterables={["products"]}
/>
```

Props: `directory` (optional, relative to `src/content/docs/`), `types` (array of `pcx_content_type` values), `filterables` (frontmatter properties to show as filter dropdowns), `products` (pre-filter by product), `showDescriptions` (boolean, default `true`), `showLastUpdated` (boolean, default `false`).

---

## ListTutorials

Auto-generates a table of tutorial pages for the current product. Used on tutorial index pages.

```mdx
import { ListTutorials } from "~/components";

<ListTutorials />
```

---

## PagesBuildPreset

Displays build preset details for a Pages framework.

```mdx
import { PagesBuildPreset } from "~/components";

<PagesBuildPreset framework="next-js" />
<PagesBuildPreset framework="gatsby" />
```

Props: `framework` (required, framework slug).

---

## CfNamespace

Renders every visible command under a Cloudflare CLI namespace from the installed, version-pinned `cf` package metadata.

```mdx
import { CfNamespace } from "~/components";

<CfNamespace namespace="hyperdrive" />
```

Props: `namespace` (required, without the `cf` prefix), `headingLevel` (default `2`).

---

## WranglerNamespace

Renders the full command listing for a Wrangler namespace (e.g. `d1`, `hyperdrive`). Used in Wrangler reference docs.

```mdx
import { WranglerNamespace } from "~/components";

<WranglerNamespace namespace="d1" />

<!-- Add an explicitly reviewed CF namespace from the pinned metadata: -->

<WranglerNamespace namespace="hyperdrive" cfNamespace="hyperdrive" />
```

Props: `namespace` (required), `headingLevel` (default `2`), `cfNamespace` (a reviewed CF namespace; surfaces one shared CLI selector for the namespace). Explain differences between the command families in the surrounding page content.

---

## RuleID

Renders a copyable rule ID. Used in WAF and security rules documentation.

```mdx
import { RuleID } from "~/components";

<RuleID id="abcdefghijklmnopqrstuvwxyz" />
```

---

## CopyPrompt

Renders a one-line prompt next to a **Copy prompt** button, for readers to paste into an AI coding agent. The prompt is truncated on screen but copied in full. Keep it short; use a `txt` code block for longer prompts.

```mdx
import { CopyPrompt } from "~/components";

<CopyPrompt text="Build a Cloudflare Worker that returns Hello World, then deploy it with Wrangler." />
```

---

## SubtractIPCalculator

Interactive calculator for subtracting IP ranges from a base CIDR block. Used in Magic Transit and networking docs.

```mdx
import { SubtractIPCalculator } from "~/components";

<SubtractIPCalculator client:load />

<!-- With defaults: -->

<SubtractIPCalculator
	client:load
	defaults={{ base: "10.0.0.0/8", subtract: ["10.0.0.0/24"] }}
/>
```

Note: requires the `client:load` directive for client-side interactivity.

---

## Width

Constrains content width. Useful for images or text that should not span the full container.

```mdx
import { Width } from "~/components";

<Width size="large">75% of container width</Width>
<Width size="medium">50% of container width</Width>
<Width size="small" center>
	25%, centered
</Width>
```

Props: `size` (required, `"large"` | `"medium"` | `"small"`), `center` (boolean).

---

## Image

Shows any image from `src/assets/images/`. `dark` is optional: add it to show a different file in dark mode, following the site's theme toggle. Without it, the same file shows in both themes. Markdown image syntax also works; use it when the image needs a caption.

```mdx
import { Image } from "~/components";

<Image
	src="~/assets/images/dns/dns-records.png"
	dark="~/assets/images/dns/dns-records-dark.png"
	alt="Cloudflare dashboard showing the DNS records page with an A record highlighted"
/>
```

Props: `src` (required, path under `~/assets/images/`), `dark` (optional, path under `~/assets/images/`), `alt` (required). Other `<img>` attributes, such as `class`, pass through.

Import `Image` from `~/components`, not from `astro:assets`.

Make both files the same size. Use two files for an SVG too; do not switch colors inside the SVG with a `prefers-color-scheme` media query.

---

## AvailableNotifications

Lists available notification types for a product, sourced from `src/content/notifications/index.yaml`.

```mdx
import { AvailableNotifications } from "~/components";

<AvailableNotifications product="dns" />
<AvailableNotifications
	product="dns"
	notificationFilter="Secondary DNS all Primaries Failing"
/>
<AvailableNotifications
	product="dns"
	notificationFilter="Secondary DNS all Primaries Failing"
/>
```

Props: `product` (required, product name or slug), `notificationFilter` (optional, filter to a specific notification type by name).

---

## Type / MetaInfo

Inline annotations for documenting parameters, fields, and properties — used heavily on API and reference pages. `Type` renders a pill-shaped data-type badge; `MetaInfo` renders a metadata annotation (constraints, defaults).

```mdx
import { Type, MetaInfo } from "~/components";

- `name` <Type text="string" />
  - The name of your service.
- `local` <Type text="boolean" /> <MetaInfo text="(default: true) optional" />
  - If the service should run locally or not.
```

Props: both take a single `text` string. Use `Type` for data types (`string`, `boolean`, `Promise<T>`); use `MetaInfo` for constraints and defaults (`required`, `optional`, `read-only`, `(default: false)`).

---

## Example

Wraps content in a styled box to set it apart from the surrounding prose — useful for showcasing a sample without it blending into the page.

```mdx
import { Example } from "~/components";

<Example title="Hello world">Hello, world!</Example>
```

Props: `title` (optional string, customizes the box's title).
