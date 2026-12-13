# Testing MeowEdit

## Commands

- `npm test` runs the Vitest suite in jsdom.
- `npm run test:e2e` runs Playwright against the Vite dev server using the harness pages in `tests/e2e/`. It covers real click-target/layout regressions (guided step position, context folding, tab order, discard-dialog toggle) that jsdom cannot catch, axe accessibility checks (`a11y.spec.ts`, serious/critical = 0), and desktop/Windows screenshot baselines (`visual.spec.ts`). The suite runs on desktop and mobile projects. Regenerate the action baseline with `INVENTORY_GENERATE=1 npx playwright test inventory --project=desktop` or `npm run contract:write-hash` for the schema hash.
- `tests/e2e/action-inventory.json` is the generated list of every `data-action` rendered across the eight editor harness variants (four content types × guided/full). `inventory.spec.ts` fails when the rendered set changes without updating the baseline, and `action-smoke.spec.ts` clicks every inventoried action and asserts no runtime error. Regenerate the baseline with `INVENTORY_GENERATE=1 npx playwright test inventory --project=desktop`.
- `npm run test:coverage` runs the same suite and writes an HTML report to `coverage/index.html`.
- `npm run build` type-checks application and test TypeScript, then creates the production bundle.
- `npm run contract:check` verifies the strict JSON Schemas, the shared packer hash vector, hand-authored fixtures, JSON Schema/zod agreement, and that `registries.json` and the generated capability manifest carry the same semantic `contractVersion`. `contract/content/schema.sha256` guards against accidental schema/registry edits; it is deliberately local-only. Compatibility with the game is expressed by `contractVersion` (major: breaking wire change; minor: additive optional field; patch: docs/fixtures only), which the game validates against its supported range.

CI runs `contract:check`, `test:coverage`, `test:e2e` (with `npx playwright install`) and `build` on pushes to `main` and pull requests targeting `main`, then uploads the Pages artifact.

The aggregate gate includes the authenticated `src/bridge-bootstrap.ts` entrypoint, the structured set/cloud editor, the editor modules under `src/editor/`, the per-set native workspace store, and the one-way boundary conversion to the structured cloud format. The aggregate minimums are 82% statements, 71% branches, 85% functions, and 88% lines. Treat the latest test report as the current measurement; this document intentionally does not freeze a changing test count or percentage. The Vitest forks pool is required: a vmThreads experiment (2026-12-13) failed 22 tests through shared module state across files despite `resetModules`, with no duration win.

The editor controller `src/editor/main.ts` is excluded from the aggregate gate because it is native editor UI code; its screens are exercised by `tests/editor.test.ts` (mount, convert round-trip, workspace store) and the Playwright harness in `tests/e2e/`. Aggregate thresholds can be propped up by small pure modules, so read the per-file table alongside the totals. Do not add coverage-ignore comments solely to improve the percentage.

The suite covers the sign-in gate, the set browser, the classic editor screens, the per-set workspace, boundary conversion, strict structured validation, registry vocabularies and the capability manifest shape. Save success, 409 conflict, publish hash and stale-workspace paths are exercised in `tests/content-save-flows.test.ts` and `tests/cloud-refresh.test.ts`; Unity runtime loading and gameplay are tested separately in Meowdieval Kingdom.

Add tests beside the behavior they cover under `tests/`. Keep domain rules in side-effect-free modules so they can be tested without browser startup. When adding a new source module, add tests for its valid and rejected paths; for visible workflows, prefer a jsdom integration test that exercises the real rendered controls and persisted result.
