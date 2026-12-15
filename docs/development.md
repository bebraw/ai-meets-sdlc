# Development checks

Use the Node release in `.node-version`, then `npm ci` and
`npm run layout:install-browsers`. Run `npm run quality:gate` for the
complete local check. The [ADR workflow](adrs/README.md) runs in the local
build gate and once in CI alongside the toolkit checks.

When diagnosing a failure, first confirm the Node version, lockfile and
browser versions. Reproduce the failing input and record the expected and
observed behavior. Review changes at the event, staff and public access
boundaries. Cite the relevant code and regression check for each finding.

## External services

Before adding an integration, define the expected result, acceptable failure
rate and user-visible latency target. Set an overall deadline including
validation, retries and response preparation. Bound each attempt, including
body consumption, by the remaining time. State what users see when waiting
ends. A timeout does not prove that a remote write failed. Specify how to
reconcile its outcome before retrying.

Exercise typical and large valid requests and failures early with synthetic
inputs. Use fakes in CI for slow successes, stalled responses, retry exhaustion
and late completion. Evaluate live services separately. Record the workload,
environment, sample size, median, range, failures, timeouts and fallback counts.
Compare the complete interaction with the agreed target.

Measure elapsed time with a monotonic clock per execution context. Separate
browser time from server validation, each external attempt and response
preparation. Log only coarse operation names, durations and outcomes. Omit
request bodies, responses, personal data, tokens, credentials and private URLs.

## Template sync

Source: [bebraw/vibe-template at 61f9c46](https://github.com/bebraw/vibe-template/tree/61f9c46b85f31f3b7fa478e17bb8549860188ea5).
This is a selective baseline, not a shared Git history. Review later packs
against the versions here and the upstream `.template/updates/AGENT_SYNC.md`.

- `2026-11-25-typed-adr-rules`, `2026-12-03-adr-views` and
  `2026-12-08-simplify-adr-drafts`: portable tooling, tests, schemas,
  proposal template and SDLCAI decision log. Preserve historical prose.
- `2026-11-10-external-service-latency`: project guidance above.
- `2026-07-14-scope-prettier-to-owned-files`: exclude generated event outputs
  and Wrangler's generated declarations.
- `2026-11-30-faster-quality-tools`: cached Prettier check only.
- `2026-12-14-dependency-refresh`: Node 24, Node types, Prettier, Playwright
  with matching CI images, Wrangler and its matching Miniflare.
- `2026-12-14-trim-skill-routing`: review and debugging guidance only.

Keep the Gustwind build, Node test runner, browser groups and deployment
workflow. The template's demo, local skill distribution, Local CI and mutation
policies do not apply to this setup.
