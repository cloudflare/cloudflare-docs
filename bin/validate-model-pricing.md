# Model pricing validation

Run from the repository root with the pinned Node.js and pnpm versions:

```sh
pnpm run validate:pricing
pnpm exec tsx bin/validate-model-pricing.ts --json
```

The default command is offline and read-only. It checks the existing Workers AI pricing tables, legacy model JSON, unified catalog display prices, provider rate groups and model promotions. It compares the USD and Neuron columns at their authored decimal precision, using the documented price per 1,000 Neurons. It compares metadata only for equivalent model IDs and units, and preserves provider, tier, cache, modality and transport distinctions. It does not equate gateway display prices with provider prices.

An `error` is a contradictory conversion or invalid input. A `review` is an unmatched or ambiguous rate, an unsupported price format, or a difference that needs confirmation. Missing or unsupported data is not a successful comparison. The validator reports missing equivalent rates in both directions. For a contradictory Neuron conversion, the JSON report includes arithmetic alternatives based on each column, without choosing the intended billing price or editing the source. Provider-rate validation reuses the catalog content schema and raw token-unit conventions. The exit code is 1 for errors, or for reviews when `--fail-on-review` is explicitly supplied. Use `--as-of` with a UTC timestamp to reproduce promotion checks.

## Optional API validation

```sh
pnpm run validate:pricing --legacy-api
pnpm run validate:pricing --legacy-snapshot /path/to/legacy-export.json
pnpm run validate:pricing --catalog-snapshot /path/to/catalog-export.json
```

The public API option makes a bounded GET to the model endpoint used by `fetch-ai-models.js`. The snapshot options accept the existing API export shapes (`models`, `result`, or an array). They reject unsuccessful responses and contradictory pagination counts, report partial exports, and distinguish missing metadata from a declared complete export. An optional top-level `snapshot_at` ISO timestamp with timezone records the exporter's declared capture time. A timestamp older than 24 hours is advisory; the absence of a timestamp is unknown freshness, not proof of stale data. Retrieval time and a SHA-256 digest of the input bytes are recorded independently. These declarations are not independent proof of completeness or freshness. These options compare available equivalent rates to the matching local collection; they do not call the existing file-writing update scripts or require billing credentials. Catalog exports should contain complete public model detail records. A partial response may produce missing-model or missing-rate review items. Private and explicitly deprecated models are excluded from API exports. Keep account exports outside the repository.

## Optional runtime evidence

```sh
pnpm run validate:pricing --runtime-evidence /path/to/reviewed-evidence.json
```

The optional evidence adapter compares already collected, human-reviewed, isolated and unsampled successful usage to a matching Workers AI pricing unit. It does not run inference, access billing resources, submit jobs, or verify an invoice. `quantity` is the consumed quantity in the documented unit (for example 0.001 for 1,000 tokens when the unit is per million tokens). The following is a synthetic example of the input shape, not an actual metering result:

```json
[
  {
    "model": "@cf/example/model",
    "unit": "per M input tokens",
    "observedAt": "2026-01-01T00:00:00Z",
    "neurons": 9.09090909,
    "quantity": 0.001,
    "scope": "workers-ai-neurons",
    "sampleInterval": 1,
    "errorCode": 0,
    "isolated": true,
    "reviewed": true
  }
]
```

The `reviewed` field is an attestation from the person supplying evidence, not an authentication mechanism. Review the measurement basis, date, and billing scope before setting it to true. Evidence with ambiguous units, failed or sampled requests, or without review is reported rather than used as proof. Any future live-inference adapter should provide a dry-run plan, enforce a budget and require explicit human approval before making paid requests. There is deliberately no live-inference executor in this command.

## Optional Git regression check (CI)

```sh
# Local edits against the current commit
pnpm run validate:pricing --base HEAD

# CI: use the actual base commit of the changes under test
pnpm exec tsx bin/validate-model-pricing.ts --base HEAD^1 --json
```

The second example applies when HEAD is a PR merge commit and its first parent is the target revision. Use the actual target revision in other checkout layouts; the selected commit must be present in the checkout (for a shallow merge checkout, fetch enough history to obtain it). The validator reads the two sets of pricing inputs without checking out or executing the historical source. Run it from a trusted checkout. The command uses an absolute Git executable from a standard system installation; for other installations, set `PRICING_GIT_EXECUTABLE` to the trusted absolute executable path. It does not search the caller’s PATH for Git. The validator uses direct Git argument arrays, disables paging, replace objects and fsmonitor, and avoids optional Git locks. Both are evaluated with the same rules and `--as-of` time. Changes to model identities, comparable prices, thresholds and promotions are reported separately from contradictions. The gate fails for new errors (or new reviews with `--fail-on-review`); existing issues stay visible. A price change is not automatically an error. Missing or invalid baseline inputs fail the command. Regression mode is offline and is run separately from API and evidence modes.

No existing GitHub Actions workflow is modified. Maintainers can run this command in their existing pre-build job, with a fetched base commit, if they choose to enable it.

## Report provenance

Every completed validation includes its check time, effective pricing date, Git revision, working-tree status, number of pricing input files and a deterministic SHA-256 digest of their paths and exact content bytes, in locale-independent order. Local files are checked and read through a single file handle with a bounded read. API and evidence inputs include a SHA-256 digest of the input bytes. Coverage includes usable rates, unmatched rates and structured-provider comparisons; a missing comparison is not a pass. JSON reports can be redirected into an existing CI log/artifact without a database or persistent service. In regression mode `status` describes the source findings and `gate.status` describes the exit policy; `status: FAIL` with `gate.status: PASS` means only pre-existing errors remain. A fatal read, parse or argument failure exits nonzero and prints an error instead of producing a complete report.

## Tests and integration

The pure validation utilities live under `src/util/models/`, and regression tests follow the existing `*.node.test.ts` convention. Run `pnpm exec vitest run --project Node src/util/models/pricing-validation.node.test.ts` for focused checks. No extra dependencies or CI workflow changes are required. The validation command reports existing source contradictions rather than modifying prices. Run the tests and review the baseline before enabling the regression gate.
