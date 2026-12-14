# ADR-0008: One save/publish path with merge-on-conflict

Status: Accepted (confirmed 2026-12-14; implemented)
Affects matrix rows: G5, G21–G24, G28
Supersedes: the "no concurrent-merge fiction" line in ADR-0005

## Context

Publishing could dead-end: when the cloud draft was newer than the local
base and unsynced local edits existed, Save/Publish hit a version conflict
whose only offered escape was "Refresh from cloud" — which discarded the
local work the user wanted to publish. Reopening the set preserved local
edits by design, so the conflict looped. Around that trap, the surrounding
UI duplicated actions across three surfaces (dashboard lists, set view
button row, editor topbar with Exit & save / Exit & discard / ← Set /
Save to cloud all meaning slightly different things).

Established CMS tools (Sanity, Strapi, Contentful) converge on one model:
a single status vocabulary (draft saved / modified / published), Publish
as the one primary action that saves first, low-frequency and destructive
actions behind a "More" menu, and conflicts resolved by compare/merge —
never by forcing a destructive refresh.

## Decision

- **One status model everywhere.** Set view leads with a release bar: a
  status pill (Validation blocked / Cloud draft is newer / Unsaved local
  changes / Saved — not published / Published / New draft) plus one
  sentence saying what happens next. The dashboard tabs are task-named
  (Continue editing / Ready to publish / Local drafts / Sets) and set
  rows carry the same state badges.
- **One primary action: Publish, at set level only.** Publish auto-saves
  the cloud draft first (including unsynced workspace edits, flushed
  synchronously) and then publishes, behind an explicit impact warning.
  The record editor deliberately has no Publish button — its only cloud
  action is "Save to cloud" — so publishing stays a mindful, whole-set
  decision made on the set page (or dashboard). Disabled Publish always
  shows its reason inline (validation issues, or publisher/admin role
  required).
- **Conflicts merge, never discard.** On a version conflict the saver
  fetches the newer cloud draft and opens a per-record merge dialog.
  Records are classified three-way against the last synced baseline:
  changed only locally defaults to Mine, only in the cloud defaults to
  Cloud, changed in both defaults to Mine but is flagged. Cancelling
  keeps the local copy untouched and says so. "Reopen the set to
  refresh" is gone.
- **Destructive/low-frequency actions move to More menus.** Editor
  topbar keeps Context, Browse, back, Save draft, Publish and ⋯ More
  (Import/export, Discard & exit with confirmation, Help, Sign out);
  Exit & save is removed (Save draft + back covers it). The set view's
  "Replace local copy with cloud version…", "Discard all local
  changes…", visibility toggle and Copy diagnostics live in its More
  menu. Refresh-from-cloud remains available but is explicitly the
  throw-away path.

## Consequences

- The publish trap is gone for the solo and sequential-team cases;
  true same-record concurrent edits resolve by explicit per-record
  choice at merge time.
- Action inventory and visual baselines changed intentionally (topbar
  actions consolidated; transfer entry moved to the More menu).
- ADR-0005's confidence framing (what changed / is it valid / who may
  publish) is preserved and now answered by the release bar.

## Alternatives considered

- "Overwrite cloud with mine" on conflict: rejected — silently clobbers
  teammates' newer work in shared sets such as Team Missions.
- Full three-way field-level merge UI: rejected for now — record-level
  choice covers the observed conflicts; field-level diffing can follow
  if same-record collisions become common.
- Keeping Refresh-from-cloud as a primary button: rejected — it was the
  trap's exit door and taught users to fear publishing.
