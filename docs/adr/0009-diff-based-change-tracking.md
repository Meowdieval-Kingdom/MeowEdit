# ADR-0009: Diff-based change tracking (dirty means differs)

Status: Accepted (confirmed 2026-12-15; implemented)
Affects matrix rows: G21–G24

## Context

Dirty state was event-based: persisting the workspace flagged it dirty,
any draft sync set `dirty = true`, and any field event (even re-selecting
the same value) created a session "pending edit". Opening a record could
therefore present as unsaved local changes, and dashboard Discard only
removed the session entry while the edits stayed in the workspace.
Round-trip conversion also materializes defaults and regenerates
NamedRef labels, so naive equality flags phantom edits.

## Decision

- **One source of truth:** `diffDraftRecords` (ID-based, canonicalized)
  comparing the current draft against the last cloud-synced baseline
  (`syncedDraft`, persisted per set). `state.dirty`, the set-view
  "Local changes" list, dashboard Continue-editing rows, and changed
  counts all derive from it. Canonicalization makes missing-vs-default
  and regenerated labels equal, while real content changes always diff.
- **Workspace unsynced** = content snapshot (navigation + workspace-only
  graph placement excluded) differs from the last synced snapshot.
  Persisting on navigation never marks dirty; legacy flag is fallback.
- **No-op field events are not edits:** field binding compares the
  workspace before/after and skips pending/sync when identical.
- **Discard really reverts:** per-record discard restores the synced
  record into the stored draft and clears the workspace cache;
  set-level discard continues to reload the authoritative draft.

## Consequences

- Opening or navigating a record never creates local changes; toggling
  a value back to its synced state clears dirty again.
- The change list doubles as navigation: each entry jumps to its record.
- Baselines are captured in canonical form, so editor round-trips are
  invisible to the diff by construction.
