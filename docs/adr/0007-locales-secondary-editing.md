# ADR-0007: Locales are a secondary editing surface; variants always round-trip

Status: Accepted (confirmed 2026-12-11)
Affects matrix rows: G25 (new), D11–D15, Q14–Q16, C15–C19 (preservation)

## Context

Authored texts are localized (`{ default, locales: { de, … } }`), but the
editor model stores plain default strings. Before this ADR, opening any
content in MeowEdit and re-saving silently **dropped all locale variants** —
external JSON editing of translations was therefore unsafe. At the same time,
locale editing must not become a first-level Guided concern: team writers
author in the default language, translations are a later pass.

## Decision

- **Preservation first (external editing is safe):** every draft→workspace→draft
  round-trip carries locale variants in a per-record sidecar
  (`record.locales[fieldPath][locale]`, plus workspace-level for shop pools),
  covering quest/mission/dialogue/army authored texts. Imported drafts keep
  their variants; exported packages contain them.
- **Secondary UI only:** Advanced mode gets a collapsed “German (de)” extra
  input per main text field (quest title/description, mission name/description,
  dialogue lines). Guided mode shows no locale controls. Editing a variant
  never touches the default text, and vice versa.
- The sidecar is editor-internal state (like Drawflow positions); it is not
  part of the published package beyond the merged `locales` maps.

## Consequences

- Translators can edit exported JSON directly and re-import without loss.
- Changing a default text does not invalidate its variants (stale translations
  are a workflow fact, surfaced by re-export diffs, not silently cleared).
- Adding a third locale later is a data change (`locales.fr.…`), not a model change.

## Alternatives considered

- Localizing the whole workspace model (LocalizedText everywhere): rejected —
  a model-wide refactor for a secondary surface.
- Locale fields in Guided: rejected by the product owner ("not a first level thing").
- Dropping variants on save: the previous behaviour; rejected as data loss.

## Future consideration (backend/tactics, not MeowEdit)

Per-locale downloads (backend serves a locale variant; the game re-downloads
on locale switch to save bandwidth) are recorded as follow-up F-001 in
[`../content-parity-followups.md`](../content-parity-followups.md). They are
deliberately not part of this ADR: today one hash-pinned package carries all
locales and the game renders `default` only.
