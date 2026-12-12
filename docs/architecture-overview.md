# MeowEdit / Kingdom Content Architecture Overview

Companion to `authoring-use-cases.md`, `content-format.md`, and `game-integration-handoff.md`. Read-only analysis snapshot; no code changes are implied by this document.

## 1. Condensed overview

- **MeowEdit** is the web authoring tool. It edits a native per-set workspace (`schemaVersion 1`) and, at the cloud boundary, converts it to the strict runtime contract (`schemaVersion 2`) and publishes it as an immutable, signed package.
- **Neon backend** stores drafts (`content_sets`, JSONB), validates, packs, signs, and publishes immutable revisions (`published_revisions`). Public, unauthenticated endpoints serve the index and package files.
- **Kingdom game** downloads published packages over HTTPS, verifies a canonical hash, caches them under `persistentDataPath/AdventureContent`, validates runtime references, and plays missions/dialogues from the cached package.
- **Contract** is the shared wire format: `ContentSetDocument` (set, quests, armies, missions, dialogues, `extensions/meowedit-v1`). Hashing is canonical (sorted file paths, `path\ncontent\n`, SHA-256) in both repos.
- **Compatibility signal** is now a semantic `contractVersion` (`1.2.0`) in `registries.json` / the capability manifest; the game validates a supported range instead of copying a hash between repos.
- **Runtime data model** (`DialogueSequenceDefinition`) uses `schemaVersion: 1` even though authored documents use `2`; the adapter maps 2 -> 1 at the boundary.

Primary data flow:

```mermaid
flowchart LR
  A[MeowEdit editor] -->|save draft| B[Neon: content_sets]
  B -->|publish<|channel|> C[packContentSet + sign]
  C --> D[Neon: published_revisions]
  D -->|GET /v1/content/missions| E[Kingdom AdventureContentClient]
  E -->|hash verify + cache| F[AdventureContentPackageCatalog]
  F --> G[Mission / dialogue runtime]
```

## 2. Component architecture

### 2.1 MeowEdit

- `src/content/types.ts` — runtime contract types (`ContentSetDocument`, `DialogueDocument`, …), `schemaVersion: 2`.
- `src/content/zod.ts` — strict zod schemas mirroring the JSON schemas.
- `src/content/packer.ts` — closed runtime file set, manifest, canonical hash.
- `src/editor/model.ts` — editor/workspace model (`schemaVersion: 1`), workspace-only fields.
- `src/editor/convert.ts` — the only cloud-boundary conversion (`draftToWorkspace` / `workspaceToDraft`).
- `src/editor/main.ts` — editor controller: state, render loop, action dispatch, guided/full flows, tabs, context sidebar.
- `src/editor/view.ts` — string-template rendering for all content types, dialogue graph, preview, context sidebar, guided navigation.
- `src/editor/validation.ts` — centralized validation rules.
- `src/editor/workspace-store.ts` — per-set native workspace + dirty metadata in localStorage.
- `src/content/session.ts` — content session (tabs, pending/unpublished, recent).
- `src/content/app.ts` — set browser, set dashboard, save/publish/discard, routing, editor mount.

### 2.2 Neon backend

- `functions/identity.ts` — auth, ownership, endpoints, publish flow, public retrieval.
- `functions/content.ts` — `validateContentSet`, `packContentSet`, `canonicalContentHash`, `signEnvelope`.
- DB tables: `content_sets`, `published_revisions`, `publish_events`, `build_capability_manifests`, `meowedit_users` (roles), `internal_diagnostic_reports`.
- Ed25519 signing from `MEOWEDIT_SIGNING_KEY`/`MEOWEDIT_SIGNING_KEY_ID`.

### 2.3 Kingdom game

- `AdventureContentClient` — index fetch, package download, hash verify, cache index.
- `AdventureContentGate` — refresh, offline fallback, manifest support, save invalidation.
- `AdventureContentPackageCatalog` — bundled discovery, downloaded admission, runtime validation.
- `AdventureContentRuntimeAdapter` — v2 JSON → runtime DTO conversion.
- `AdventureModeCoordinator` — refresh flow, mission sets, new/continue mission, pinned packages.
- `RemoteContentStore` — data-only sets (quest pool, tutorial dialogues).
- `AdventureRunFactory` / `AdventureRunCoordinator` — mission creation, events, dialogue overlays, battle restart.
- `DialogueSequencePlayer` / `DialogueTextComposer` — moment reveal, speed, emphasis, face/idle/anim, tags.

## 3. Contract and hashing

### 3.1 File set (packer.ts / backend content.ts)

```
set.json
quests/Definitions.json
armies/ArmyConfigurations.json
missions/Missions.json
extensions/meowedit-v1.json   (extensionIndex: schemaVersion, quests.meowEdit, armies, dialogueDecisions)
manifest.json                  (format, packageVersion, setId, minAppVersion, requiredCapabilities, files)
dialogues/{sequenceId}.json
```

### 3.2 Canonical hash

Sorted file paths; each entry `path\ncontent\n`; SHA-256. Identical in both repos (`packer.ts:75-78`, backend `content.ts:175-179`).

### 3.3 Compatibility

- `schemaVersion: 2` on all authored documents.
- `contractVersion: "1.2.0"` in `registries.json` and the generated capability manifest.
- `minAppVersion` and `requiredCapabilities` on the set; the game checks both in `AdventureContentGate.IsSupported`.

## 4. Storage and state

### 4.1 MeowEdit

| Key | Purpose |
|---|---|
| `meowedit.content.session.{userId}` | Help, savedAt, setId, lastEdited, recent, pending, unpublished, tabs |
| `meowedit.workspace.v1.{userId}.{setId}` | Native workspace (Drawflow positions, editor labels, etc.) |
| `meowedit.workspace.v1.{userId}.{setId}.meta` | `{ dirty, syncedDraftVersion }` |
| `meowedit.v2.sets.{userId}` | Local drafts `{ draft, draftVersion, publishedPackageId }` |
| `meowedit.published-snapshot.v1.{userId}.{setId}` | Last published draft for revert |
| `meowedit.editor-session.v1.{userId}` (+ per-set) | Mode, step, related-record return stack |

### 4.2 Kingdom game

- Cache root: `Application.persistentDataPath/AdventureContent`.
- `ContentCacheIndex.json`: `schemaVersion`, `sets[{ setId, packageId, contentHash, folder }]`.
- Downloaded revisions: `RemotePackages/{setId}-{hash12}/`.
- Bundled revisions: `Assets/Meowdieval/Resources/AdventureContent/{packageId}/` (offline fallback).

## 5. Endpoints

### MeowEdit → backend (authenticated, via Bridge fetch)

- `GET /v1/editor/access` — role-aware access (admin/publisher/editor + flags).
- `GET /v1/editor/capabilities` — capability manifest (fallback `./game-capabilities.json`).
- `GET/POST /v1/editor/mission-sets` — list/create.
- `GET/POST/DELETE /v1/editor/mission-sets/{setId}` — load/save/delete (delete is admin-gated).
- `POST .../{setId}/publish` — publish the stored draft (role-gated per set).
- `GET /v1/content/missions/{packageId}` — published package (used by Refresh from cloud / API revert).

### Game → backend (public, no auth, HTTPS)

- `GET /v1/content/missions` — index.
- `GET /v1/content/missions/{packageId}` — package files.

## 6. Runtime loading flow (Kingdom)

```mermaid
sequenceDiagram
  participant Menu as AdventureModeCoordinator
  participant Gate as AdventureContentGate
  participant Client as AdventureContentClient
  participant Cache as persistentDataPath/AdventureContent
  participant Catalog as AdventureContentPackageCatalog

  Menu->>Gate: RunAsync()
  Gate->>Client: PublishedSets (from _lastIndex or registry)
  Gate->>Client: RefreshAsync(registered)
  Client->>Backend: GET /v1/content/missions
  alt index available
    Client->>Backend: GET package (if hash differs)
    Client->>Cache: write RemotePackages/{set}-{hash12} + ContentCacheIndex.json
    Gate->>Gate: LoadInstalledSets (manifest support + kind filter)
    Gate->>Gate: InvalidateStaleSave (delete save if pinned revision gone)
    Menu->>Catalog: AddDownloadedPackage (mark prior same-set revisions non-latest)
    Menu->>Catalog: ValidateRuntimeReferences
  else offline / failure
    Gate-->>Menu: Offline=true, bundled/cached sets
  end
  Menu->>Menu: ShowAdventureOptions
```

### 6.1 Mission start

1. `OnNewMissionRequested` uses `MissionSets` (gate result) or falls back to `BuildLocalSetSnapshots()` from bundled packages.
2. `StartNewMission(packageId, contentHash, missionId)` calls `TryGetPlayablePackage` then `CreateMission` (factory) then `StartAdventureRun`.
3. `CreateMission` pins `ContentPackageId`/`ContentPackageHash` on the run state.

### 6.2 Battle and mission events

- `OnCombatResolved` runs `ExecuteMissionEvents(_state, "after-battle", nodeId, outcome)` and typed triggers (`BattleWon/Lost/Draw`, `BossDefeated`, `LivesLost`, `FloorCompleted`).
- `ExecuteMissionEvents` filters by trigger/floor/node, evaluates conditions, applies one-shot gate policy, dispatches actions (`replace-player-army`, `grant-blessings`, `dialogue`, `restart-battle`).
- In-battle dialogue + restart: `PresentMissionDialogueThenRestart` plays dialogue, applies deferred blessings, then `RestartBattleInPlace`.
- `RetireCompletedEncounterRestart` acknowledges and drops in-battle intents when the encounter can no longer be restarted (floor advanced / run ended).

### 6.3 Dialogue presentation

- `DialogueTextComposer.ComposeMoments` builds one moment per authored segment.
- `DialogueSequencePlayer` reveals text character-by-character using unscaled time; `ShowCurrentMoment` applies structured per-line `speed`/`face`/`anim`/`idleAnim` and processes inline tags.
- `RefreshSpeakerEmphasis` derives active speakers from character ranges and sets emphasis (alpha 1 vs 0.62, scale 1 vs 0.94).
- `RestoreReturningSpeakerDefaults` reapplies a narrator's authored defaults when it speaks again after another narrator.

## 7. Mission events (contract)

Author-facing triggers (31): `mission-start`, `floor-entered`, `floor-completed`, `mission-completed`, `run-ended`, `before-battle`, `after-battle`, `battle-won`, `battle-lost`, `battle-draw`, `boss-defeated`, `lives-lost`, `battle-restarted`, `node-revealed`, `node-entered`, `reward-claimed`, `shop-entered`, `shop-visited`, `item-purchased`, `shop-rerolled`, `quest-accepted`, `quest-completed`, `quest-failed`, `quest-item-collected`, `quest-item-delivered`, `escort-completed`, `dialogue-choice-selected`, `floor-exit-warning`, `blessing-offered`, `blessing-chosen`, `curse-ticked`. Internal: `node-cleared`.

Conditions (10): `battle-won`, `battle-lost`, `battle-draw`, `boss`, `floor-n`, `node-kind`, `has-blessing`, `quest-id`, `lives-below`, `choice-outcome`.

Actions (9): `replace-player-army`, `grant-blessings`, `dialogue`, `restart-battle`, `unlock-path`, `unlock-shop-item`, `grant-sardines`, `grant-life`, `set-flag`.

Parameters: `<kind>.<key>` descriptors in `game-capabilities.json`.

## 8. Caching and offline

- Bundled revisions are byte-for-byte copies under `Resources/AdventureContent`.
- Downloaded revisions go to `persistentDataPath/AdventureContent/RemotePackages/{setId}-{hash12}`.
- Cache index is `ContentCacheIndex.json` with `{ setId, packageId, contentHash, folder }`.
- Offline fallback uses bundled packages; `RemoteContentStore` loads data-only sets directly from the cache.
- `AdventureContentGate` never deletes saves on failure; it marks `Offline` and returns installed sets.
- `InvalidateStaleSave` deletes the save when the pinned package/hash is not among installed playable sets and content changed.

## 9. Known oversights and discrepancies

> **Historical snapshot.** This section (and §10–11) is the pre-1.2.0 review.
> MeowEdit items re-verified as resolved on 2026-12-12 are marked **[resolved]**;
> Kingdom/backend items (§9 items 10–43) are retained as historical notes and
> were not re-verified line-by-line here.

### Data model / contract (MeowEdit)
1. Schema version split: editor/workspace uses `schemaVersion: 1`, runtime uses `2` (`model.ts:73,145,412` vs `types.ts:82,310,318`). Intentional at the boundary but easy to confuse.
2. **[resolved]** `GameCapabilities` now carries `contractVersion` (`types.ts`).
3. **[resolved]** Editor `MissionSettings` includes `blessingsEnabled`/`restoreArmyAfterLoss` with `true` defaults for old drafts.
4. Backend packer reads `dialogueDecisions` from `quest.meowEdit` (`backend/content.ts:195`) but frontend extension has no such field — always empty. **[resolved backend-side: the wire shape has no dialogueDecisions map (backend content.ts comment).]**
5. **[largely resolved]** Backend validator strictness was aligned with the frontend contract in the 1.2.0 parity work; keep parity tests green on both sides.
6. Regex drift: frontend zod sequenceId lowercase-only (`zod.ts:249`); backend allows uppercase (`content.ts:205`).
7. **[resolved]** Node limit: zod now caps at 30 like the JSON schema.
8. **[resolved]** Locale/label loss on convert: variants are preserved via record sidecars (ADR-0007).
9. `killCount: null` in editor becomes a default object on write (`convert.ts:408`), tracked only by a flag.

### Content pipeline (Kingdom)
10. Unused `_registeredSets` makes the client constructor misleading; downloads all advertised sets (`AdventureContentClient.cs:89,102-103`).
11. Crash window during folder swap: destination deleted before move (`AdventureContentClient.cs:178-180`); index rewritten only at end (`:192-195`).
12. No repair when hash is unchanged but folder is missing (`AdventureContentClient.cs:152-156`, `AdventureContentCatalogLoader.cs:115-119`).
13. Corrupt manifest can throw out of the gate (`AdventureContentGate.cs:119-133` outside the try at `:84-102`).
14. Version parsing accepts prerelease suffixes as 0 (`AdventureContentGate.cs:177-188`).
15. Downloaded data sets bypass runtime-reference validation while bundled data sets do not (`AdventureContentGate.cs:155`, `RemoteContentStore.cs:59-64`).
16. `AddDownloadedPackage` does not verify `contentHash` against on-disk files (`AdventureContentPackageCatalog.cs:152-208`).
17. `TryGetPlayablePackageForMission` can silently switch revisions (`AdventureContentPackageCatalog.cs:257-269`, `AdventureModeCoordinator.cs:540-552`).
18. Stray `Debug.LogError` in `StartNewMission` (`AdventureModeCoordinator.cs:527-529`).
19. Stale staging roots from crashed runs are never cleaned (`AdventureContentClient.cs:136,197-201`).
20. Static `RemoteContentStore.Current` plus `ConfigureAwait(false)` is a threading hazard (`RemoteContentStore.cs:20,73-74`).
21. Leftover `CharacterMissionsV1.meta` should be removed.

### Runtime / play (Kingdom)
22. Restart-only in-battle events can leave restart intents lingering (no synthesized dialogue) (`AdventureRunCoordinator.cs:624-658`, `998-1084`).
23. Multiple dialogue actions in one event collapse due to shared `SourceEventId` (`AdventureRunFactory.cs:321-337`, `AdventureMissionPresentationQueue.cs:87-96`).
24. Reveal cancellation can leave in-battle work half-done (`AdventureRunCoordinator.cs:1049-1078`).
25. Deferred blessings are tied only to restart (`AdventureRunFactory.cs:286-290`).
26. `ChoiceOutcome` condition can never fire (`AdventureRunFactory.cs:438-440`).
27. `PendingMissionPresentations` and `FailedMissionEventIds` not null-coalesced in `Normalize` (`AdventureRunState.cs:412-414`, `AdventureRunCoordinator.cs:903-906`).
28. Bundled pin repair only repairs hash, not package identity (`AdventureContentPresentationCoordinator.cs:213-232`).
29. `OnContinueAdventureRequested` defaults unavailable pinned missions to available when coordinator is missing (`AdventureModeCoordinator.cs:449-455`).
30. `HandleInputHintsChanged` does not re-apply moment presentation (`DialogueSequencePlayer.cs:444-463`).
31. `ResolveCanvasRoot` heuristic may parent to the wrong canvas (`AdventureQuestDialoguePresenter.cs:604-644`).

### Backend
32. Backend validator does not validate dialogue fields (`content.ts:96,101,160-162`).
33. Capability manifest selection uses `ORDER BY build_number DESC LIMIT 1` only (`identity.ts:1202-1203,1424-1425`).
34. Public list has no `kind` filtering or pagination (`identity.ts:1241-1267`).
35. `current_package_id` has no FK to `published_revisions` (migration pointer).
36. `publish_events.set_id`/`package_id` have no FKs.
37. `draft_version DEFAULT 0` conflicts with app's `>= 1` requirement.
38. `content_hash char(64)` is space-padded; consumers must trim.
39. Unused `MAX_MISSION_PACKAGE_UPLOADS_PER_HOUR` (`identity.ts:51`).
40. `packageId` in `repointContentSet` not pattern-validated (`identity.ts:1047-1050`).
41. Unpublish audit action conflates with repoint (`identity.ts:1083`).
42. Timestamp drift between envelope and DB row (`identity.ts:1219-1220` vs `:1237`).
43. `NEON_AUTH_AUDIENCE` optional hardening opportunity (`identity.ts:908-915`).

### MeowEdit UI
44. **[resolved]** Save-gating: `markDirty`/unsynced-workspace tracking is in place; button mutations mark the workspace dirty and save syncs on input.
45. Cross-mount stale module-global state (`main.ts:167-216`, `view.ts:222`).
46. Render-version resets guided context (`main.ts:389`).
47. **[resolved]** Tab updates are scoped by section+key; the 20-tab limit is enforced explicitly.
48. **[resolved]** Context fold state persists (storage + per-render active-branch handling; see ADR-0003).
49. Repeated validation/render cost (validation in `view.ts` sections).
50. **[resolved]** `originalTextSpeed` is cleared when the text-speed preset changes.
51. **[resolved]** Locale/label loss on convert (ADR-0007 sidecars).
52. `killCount: null` → default object on write (`convert.ts:408`).
53. Dialogues `schemaVersion: 1` in editor vs `2` runtime (`model.ts:73` vs `types.ts:310`).
54. **[resolved]** Backend packer dead `dialogueDecisions` field removed from the wire shape.

## 10. Improvement advice

### Highest priority (correctness/UX)
1. **Kingdom in-battle second-chance flow** — restore `SelectedBattleNodeId` for loss/draw before the restart decision; parent the dialogue panel under a real Canvas; give per-action `SourceEventId`s; add release-build logging. These are the causes of the reported "nothing happens" behaviour.
2. **MeowEdit save gating** — implement a `markDirty()` helper and use it in all mutation actions; initialize `editorDirty` from `hasUnsyncedWorkspace()`. This fixes "save does nothing / button stays disabled" reports.
3. **Kingdom content-pipeline crash consistency** — write to a staging folder, then atomically swap; repair missing folders; validate downloaded data sets and manifests; surface offline failures.
4. **Backend validator strictness** — move pack-time checks into `validateContentSet`; add dialogue/quest/army/floor/node/route strict keys and field types.
5. **MeowEdit cross-mount state reset** — reset all module-global state in `mountEditor()`.

### Medium priority (robustness)
6. **Semantic contract version** — done (`1.2.0`); Unity exact-matches the deployed contract version.
7. **Kingdom `Normalize` null-coalescing** for `PendingMissionPresentations` and `FailedMissionEventIds`.
8. **Tab scoping** by section+key and explicit handling of the 20-tab limit.
9. **Context fold state** per set or persisted in the editor session.
10. **Text-speed round-trip** — clear `originalTextSpeed` when the preset changes.
11. **Locale/label preservation** across the convert boundary, or document the loss.
12. **Backend capability manifest selection** by `app_version`/`build_number`/`uploaded_at`.
13. **Backend `kind` filtering and pagination** on `listPublishedContentSets`.
14. **FKs / integrity constraints** for `current_package_id` and `publish_events`.
15. **`draft_version` default** should be 1 or creation should set 1.

### Lower priority (maintainability)
16. **Split `main.ts`/`onAction`** into domain modules; split `renderApp` into smaller renderers.
17. **Reduce repeated validation** by caching issues per render.
18. **Remove backend dead `dialogueDecisions` field** or add it to the contract.
19. **Remove leftover `CharacterMissionsV1.meta`**.
20. **Document schemaVersion 1 (editor) vs 2 (runtime)** explicitly.
21. **Add Playwright to CI** for click-target/layout regressions (already configured locally).
22. **Replace hash-based coordination fully** with the semantic contract version (done for schemas; ensure Kingdom adopts it).

## 11. Summary

The system is a well-structured, hash-verified content pipeline with a clean cloud-boundary conversion. The main weaknesses are:

- **In-battle second-chance flow** is broken in the game (node id cleared, missing Canvas, queue dedup).
- **MeowEdit save gating** is broken (button-driven mutations don't mark dirty).
- **Kingdom content pipeline** has crash-consistency and validation gaps.
- **Backend validator** is much looser than the frontend contract.
- **Cross-cutting version/regex/limit drift** between frontend, backend, and game.
- **Silent fallback paths** in both repos hide failures.

The highest-value next work is fixing the in-battle flow and save gating, then hardening the content pipeline's crash consistency and the backend validator's strictness.
```

This doc is large. Let me write it to file. I'll split into two writes: first sections 1-6, then append 7-11. Use write then edit append. Actually write full then edit append by matching last line. Let me do write with full content (maybe 15k chars) — should be okay under token limit? Earlier failed at 600k chars. 15k fine.

Let me write.<|end|><|start|> newPath? Use `write` to `Docs/architecture-overview.md`.<|end|><|start|>Assistant to=write<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="path">
C:\Users\ekkii\Projects\MeowEdit\Docs\architecture-overview.md