# Architecture Decision Records — MeowEdit UX

Design decisions for the editor UI/UX. The feature checklist lives in
[`../authoring-use-cases.md`](../authoring-use-cases.md); these ADRs record
*why* the interface is shaped the way it is and what we are deliberately not doing.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-guided-first-team-writers.md) | Guided-first for team writers, Advanced for exact edits | Accepted |
| [0002](0002-simple-visual-system-restrained-motion.md) | Simple visual system, restrained motion, no LLM-agent tropes | Accepted |
| [0003](0003-context-hierarchy-navigation.md) | Context hierarchy as primary navigation | Accepted |
| [0004](0004-visual-editors-creative-surfaces.md) | Visual editors are creative surfaces; inspector is subordinate | Accepted |
| [0005](0005-validation-publish-confidence.md) | Validation and publishing as confidence system | Accepted |
| [0006](0006-adr-driven-incremental-redesign.md) | ADR-driven incremental redesign in confirmed batches | Accepted |
| [0007](0007-locales-secondary-editing.md) | Locales are a secondary editing surface; variants always round-trip | Accepted |
| [0008](0008-one-save-publish-path-merge-on-conflict.md) | One save/publish path with merge-on-conflict | Accepted |
| [0009](0009-diff-based-change-tracking.md) | Diff-based change tracking (dirty means differs) | Accepted |

New ADRs: copy the shape of an existing ADR (Context / Decision /
Consequences / Alternatives), number sequentially, link the matrix rows it
affects. An ADR is `Accepted` only after explicit confirmation; `Proposed`
means "ready for review, not yet implemented by default".
