# ADR-0004: Visual editors are creative surfaces; inspector is subordinate

Status: Accepted (confirmed 2026-12-11; Batch 2 mission surfaces implemented)
Affects matrix rows: D6, D7, A3, A4, C4, C5, C6, C19

## Context

Three visual surfaces carry the creative work: the dialogue moment graph +
preview, the army formation grid, and the mission adventure map. All feature
work is present, but completeness/context rules are not fully confirmed, and
the surfaces compete for space with dense inspectors/forms (mission node
inspector historically truncated dropdowns; event dialog controls overlapped).

## Decision (proposed)

- The canvas/graph/grid is the dominant surface; the inspector is a
  subordinate column that expands only as wide as needed and collapses below
  the canvas on narrow screens. No inspector fields in modals (except the
  mission-event editor, which is a focused object editor, kept tidy).
- One-node/one-moment/one-placement focus: selecting an object makes its
  fields the single editing context; unrelated context dims, never disappears.
- Visual state must be legible at a glance: selected node/moment/placement,
  routes/connections, hover-linked context, locked cells, footprint collisions.
- Every visual surface gets a browser-acceptance checklist (select, create,
  connect/place, drag, keyboard path, narrow viewport) before its matrix row
  may be marked [done].

## Consequences

- Mission map + dialogue graph passes come before micro-polish of forms.
- Existing layout contracts (inspector width, single-column rows) become
  explicit, tested-by-eye rules rather than folklore in code comments.

## Alternatives considered

- Form-first editors with a small map thumbnail: rejected — the visualizations
  are the point of the tool for creative work.
- Free-floating panels everywhere: rejected — spatial stability matters more.
