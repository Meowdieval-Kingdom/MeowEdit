# ADR-0006: ADR-driven incremental redesign in confirmed batches

Status: Accepted (confirmed 2026-12-11)
Affects matrix rows: all (process)

## Context

"The editor is finished" is not a near-term state: features exist, but each
surface (guided flows, dialogue graph, mission map, army grid, context
hierarchy) needs its own design maturity pass. Big-bang redesigns in a
string-template codebase (`view.ts`/`main.ts`) are risky and hard to review.

## Decision

- Design work proceeds as **ADR + confirmed batch**: propose the decision,
  confirm scope/order with the product owner, implement one surface at a time,
  update the matrix rows, keep all gates green (unit, build, contract, E2E).
- The use-case matrix (`docs/authoring-use-cases.md`) is the acceptance
  checklist: a row is [done] only when its Guided **and** Advanced paths were
  exercised in the browser; otherwise [partial] with a named follow-up.
- Visual polish follows ADR-0002 (tokens first, restrained motion); no
  LLM-agent tropes. Priority persona is the team writer/editor (ADR-0001).
- Docs, ADRs, and code land together per batch; stale docs are treated as bugs.

## Consequences

- Expect many small ADRs over time; each is cheap, reviewed, and reversible.
- Suggested batch order (to confirm): context hierarchy → mission surfaces →
  dialogue surface → army grid → guided/validation confidence pass.

## Alternatives considered

- One big UX rewrite: rejected — unreviewable, high regression risk.
- Opportunistic polish only: rejected — leaves structural issues (navigation,
  surfaces, publish confidence) permanently half-done.
