# ADR-0001: Guided-first for team writers, Advanced for exact edits

Status: Accepted (confirmed 2026-12-11)
Affects matrix rows: G13–G18, D1–D14, Q1–Q16, A1–A11, C1–C19

## Context

Team accounts now exist (admin / publisher / editor). The priority persona is
the **team writer/editor**, not the systems author. Historically both modes
exist, but Advanced-only complexity leaks into Guided (event parameters, shop
pools), and Guided still exposes raw-feeling controls for creative tasks.

## Decision

- **Guided is the default authoring path for team writers/editors**: one next
  decision per step, friendly defaults, no manual IDs, contextual fields only.
- **Advanced remains first-class for exact edits**: all fields, stable IDs,
  section jumps, registry parameters. Switching modes never loses selection.
- Publish rights are part of the UX, not just backend rules: editors see
  Team Missions publishing as available, other sets as draft-only, with the
  reason visible near the action.
- New features must declare their Guided home (or explicit Advanced-only
  rationale + Guided summary at Review) before implementation.

## Consequences

- Guided step lists per category are reviewed as contracts (see ui-ux-audit).
- "Advanced-only" is a deliberate, documented choice, not an omission.
- Review steps must summarize Advanced-only values in plain language.

## Alternatives considered

- Advanced-first single form: rejected — hostile to the priority persona.
- Removing Advanced: rejected — systems authors and quick fixes need it.
