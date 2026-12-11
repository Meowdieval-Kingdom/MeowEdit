# ADR-0005: Validation and publishing as a confidence system

Status: Accepted (confirmed 2026-12-11; Batch 5 implemented)
Affects matrix rows: G5–G7, G14, G16, G17, G21–G24

## Context

Publishing is the moment of irreversibility (new public revision, tester
progress reset). The editor already gates Publish on validity + role rights,
explains issues in plain language with fix navigation, and shows audit info.
Remaining gaps: set-level issues block publish with no field highlight, there
are no one-click fixes, and team writers may not yet have a clear mental model
of drafts vs published vs who-can-publish (Team Missions exception).

## Decision

- Publish confidence is a designed surface, not a button state: the dashboard
  and editor always answer three questions — *what is changed, is it valid,
  who may publish it* — before the click.
- Every validation issue gets the best available landing spot: field focus +
  flash when a field owns it; a grouped, expandable explanation anchored to
  the owning section/record when it does not (set-level issues).
- One-click fixes only where the fix is unambiguous and lossless; otherwise
  navigate + suggest, never silently rewrite author intent.
- Cloud-draft situations (adopt vs refresh-prompt) keep local edits safe and
  say so plainly; audit lines (created/edited/published by) stay visible on
  the set dashboard.
- No concurrent-merge fiction: sequential teamwork with version-guarded
  drafts is the supported model until a future ADR says otherwise.

## Consequences

- G22's set-level issues now anchor to the set heading (Fix flashes it instead
  of doing nothing) and the dashboard lists every issue in a scrollable panel
  instead of truncating at eight.
- Publish-gating tests (validity × role) remain the executable contract.

## Alternatives considered

- Auto-fix everything: rejected — silent rewrites break author trust.
- Warning-only publish: rejected — invalid packages must not go live.
