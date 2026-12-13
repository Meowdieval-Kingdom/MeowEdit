# Content parity & cross-repo follow-ups

Eventual backend/tactics work items that MeowEdit depends on or interoperates
with. These are **not** MeowEdit tasks; they are recorded here so they are not
lost. Remove items when the owning side confirms completion.

## F-001 — Per-locale content download (backend + tactics, eventual)

Status: **eventual / not scheduled** (noted 2026-12-11, see ADR-0007)

Today there is one immutable package per set containing every locale
(`{ default, locales: { de: … } }`), served whole from
`GET /v1/content/missions/{packageId}` — there is no locale filtering
(`?locale=de` returns the identical package). The game downloads that package
once and currently renders only `default` text
(`LocalizedTextDto.Resolve()` callers in
`AdventureContentRuntimeAdapter`/`AdventureContentPackageCatalog` pass no
locale).

Eventual direction when real translations exist and bandwidth matters:

- Backend serves **per-locale variants** (package stripped to the requested
  locale, or per-locale revisions) so clients download only the text they show.
- Tactics downloads the variant for the **current locale** and **re-downloads
  on locale switch** in settings, reusing the existing hash-verified cache —
  switching language only refetches text, not the whole content set.
- Open design points: how per-locale variants interact with canonical
  `contentHash`/save pinning (hash over the full package vs the variant),
  fallback when a field lacks the requested locale (must remain `default`),
  and whether stripped variants are generated at publish time (backend packer)
  or filtered at serve time.

Until then: MeowEdit preserves and can author locale variants (Advanced-only
`de` extras, ADR-0007), the backend stores/serves them inside the single
package, and the game renders `default`. Live state at noting time: 931
localized fields across the four published sets, all with empty `locales`.

## F-002 — Backend exemption for the `"none"` no-reference sentinel

Status: **eventual / not scheduled** (noted 2026-12-14)

MeowEdit now omits unset optional mission references (`armyId`, `questId`,
`enemyFactionId`, `rewardContentId`, settings `playerFactionId`, quest battle
target `armyId`) instead of emitting `{ id: "none" }`, matching live published
packages and the backend validator's `!= null` checks. Older drafts and other
clients may still send `"none"` (the Unity runtime adapter maps it to empty).

Eventual backend hardening in `content.ts`:

- `requireReference` calls for node `armyId`/`questId` should skip `"none"`.
- `enemyFactionId` and settings `playerFactionId` enum checks should skip `"none"`.
- Replace-player-army action `army` parameter validation should skip `"none"`
  (or keep rejecting it, since the editor requires a chosen army there).

Until then, `"none"` on those fields fails backend save/publish with
misleading errors such as `Node 'start' armyId references missing id 'none'.`
