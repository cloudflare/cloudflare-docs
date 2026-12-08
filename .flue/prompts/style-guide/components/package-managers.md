---
title: PackageManagers
description: Rules for the PackageManagers component used for install/exec commands.
---

## Rules

- If a code block contains only `npm install`, `yarn add`, `pnpm add`, `bun add`, or `npx` commands → use `<PackageManagers>` instead of a bare code fence.
- When installing `cf` (for example `pkg="cf"` or `pkg="cf@latest"`), pass `managers={["npm", "yarn", "pnpm"]}` to omit Bun, because `cf` does not support Bun.

## Example

```mdx
import { PackageManagers } from "~/components";

<!-- Install a package: -->

<PackageManagers pkg="wrangler" />

<!-- Execute a command: -->

<PackageManagers type="exec" pkg="wrangler" args="init my-project" />
```
