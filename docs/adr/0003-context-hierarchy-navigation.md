# ADR-0003: Context hierarchy as primary navigation

Status: Accepted (confirmed 2026-12-11; Batch 1 implemented)
Affects matrix rows: G19, G20, C7, Q9 (partial rows to resolve)

## Context

The left context sidebar is meant to show ownership: Mission → Quest →
Dialogue, plus linked Armies. In practice it is often not polished and
sometimes does not behave as intended (quests created on a map node, hover
linking between map and sidebar, which entry is "current"). For team writers
this sidebar is effectively the map of the whole set — if it feels unreliable,
authors fall back to hunting through lists.

## Decision

- The context hierarchy is the primary navigation model for connected content:
  ownership nesting first, flat category lists second ("Other content").
- Rules to enforce and test in browser:
  - Anything placed under a mission/quest/army branch appears exactly once,
    under that owner; nothing is duplicated in Other content.
  - Group headers (mission/quest) both fold/unfold **and** open the record.
  - Creating related content from a node/target attaches it to that owner
    immediately (pool, assignment, label) before the author switches screens.
  - The active record is visually unambiguous; hover from a map node gives a
    subtle linked highlight (icon/underline, not a loud flash) in the sidebar.
  - Sidebar is pinned while scrolling (below the topbar) with its own scroll.
- Collapse state, open groups, and active entry survive reload (per set).

## Consequences

- Needs a dedicated correctness pass with visual/browser verification, not
  just CSS: nested rendering in `view.ts` + navigation in `main.ts`.
- Matrix G19/G20 moved from [partial] to [done] after the Batch 1 pass
  (active-branch expansion, persisted folds, owner nesting for quest armies
  and mission event dialogues, hover-link robustness) with unit tests and a
  browser E2E hover test both directions (reverse sidebar → map link added
  in the ADR-0004 Batch 2 mission pass).

## Alternatives considered

- Flat lists only in the sidebar: simpler, but loses the ownership story that
  makes linked authoring understandable.
- Breadcrumbs instead of a tree: useful inside a record, insufficient as the
  set-wide navigation.
