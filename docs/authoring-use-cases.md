# MeowEdit authoring use cases (definitive)

This is the single authoring checklist. It merges the workflow overview with the structured set-based layout. For each job it records the **Guided path** (focused, 1–2 inputs per step), the **Advanced path** (all fields, section jumps, stable IDs), and the **current implementation status** against the structured screens. `docs/content-contract-structured.md`-style field rules live in the contract doc; this file is about *how an author gets work done*.

Status legend: **[done]** works in the current build · **[partial]** data/field exists but the UX is degraded · **[missing]** not built yet.

## 1. Where work happens in structured

- **Content sets** browser: create / rename / open / (admin-gated) delete a set. Badges show Local only / Draft vN / Published.
- **New set** → set ID and name prompts, then the set dashboard. All authoring happens in the single classic editor.
- **Open set** → per-category list (Missions / Quests / Armies / Dialogues) with Add / Edit / Remove.
- **Edit entry** → category editor with the **Guided** flow for authoring and the **Full/Advanced** mode for full structured fields, stable IDs and registry parameters. Per-set editor tabs and the left context hierarchy (mission → quest → dialogue, army links) stay available while editing.
- **Save / Upload** creates or updates a private draft in Neon; **Publish** makes it the latest public revision and warns that tester progress resets. Publish rights depend on role (admin/publisher anywhere; editors Team Missions only); the set dashboard shows audit information (created / edited / published by).
- **Help** toggle reveals `.help-copy` hints; **version** and **Sign out** sit top-right.

## 2. Personas and editing jobs

- **Focused author** — Guided path only; unrelated controls stay folded or hidden.
- **Team editor (priority persona)** — a team writer/editor working in Guided first: friendly defaults, no manual IDs, clear publish rights (editors publish to Team Missions only). Guided clarity and publish confidence are designed for this persona first.
- **Quick editor** — opens an existing entry, changes one value in Advanced, returns to the list.
- **Systems author** — needs IDs, availability, progress rules, effects, routes and extension fields; lives in Full/Advanced.
- **Mission author** — chooses generated-only vs custom/mixed; only relevant steps appear.
- **Reviewer / publisher** — needs readable summaries of configured values, audit visibility (who created/edited/published) and validation before Publish.

Core jobs: create without manual IDs, continue a draft, make a narrow edit, build related content without losing context, check the result, publish.

---

## 3. Global jobs

| # | Use case | Guided path | Advanced path | Status |
|---|---|---|---|---|
| G1 | Create a content set | **+ New set** → ID and name prompts → set dashboard | Set ID and name editable in set details | **[done]** |
| G2 | Rename / delete a set | Rename button; Delete only for admin (`canDeleteSets`) | — | **[done]** rename; delete admin-gated |
| G3 | Browse authored work | Set browser list with status badges | — | **[done]** |
| G4 | Continue a draft after reload | Content session restores last set and Help; editor session restores mode, step and related-record return stack per set | — | **[done]** across the two local sessions |
| G5 | Save without publishing | **Save / Upload** → Draft vN | Same button in set list | **[done]** |
| G6 | Publish | **Publish** → warning → hash verification | Same | **[done]** |
| G7 | Validate before publish | Plain-language issue list in the set dashboard and editor; every issue is listed (scrollable), each with a Fix action | Same list | **[partial]** schema, refs, enums, mission graph rules and dialogue structure are checked; no one-click fixes |
| G8 | Get help | Help toggle reveals field hints | Same toggle | **[done]** |
| G9 | Import / export JSON or ZIP | Hidden "Import / export JSON" control in the editor area | Same | **[done]** JSON/ZIP transfer; static examples were removed |
| G10 | Static examples | — | — | **[removed by design]** — live published sets are the reference |
| G11 | Toasts / save indicator | Toast region, "saved locally" in session | Same | **[done]** |
| G12 | Mode/step keyboard flow (Enter advances, focus first field) | — | — | **[done]** (Shift+Enter keeps newlines in text areas) |
| G13 | Team roles and publish rights | Role-aware actions: admin/publishers anywhere; editors draft in scratch + publish Team Missions only | Same gates in dashboard and editor | **[done]** roles wired end-to-end (backend accounts live) |
| G14 | Audit visibility | Set dashboard shows created / last edited / last published by + at; record activity where the backend provides it | Same | **[partial]** set-level audit shown; per-record activity depends on backend fields |
| G15 | Hidden sets and records | Hidden badge on records; MeowEdit still lists/edits hidden content; only unhidden mission sets enter the game picker | Same | **[done]** |
| G16 | Cloud draft refresh | Auto-adopts a newer draft when clean; otherwise keeps local edits and shows “New cloud draft available” | Same | **[done]** |
| G17 | Save / discard / publish gating | Save disabled until dirty; Publish auto-saves pending + set-level edits and stays gated on validity/rights; discard per record or reload authoritative draft | Same | **[done]** |
| G18 | Editor tabs | Per-set tabs persist across reload (max 20, stable order, section+key identity); guided/advanced share one editor | Same | **[done]** |
| G19 | Context hierarchy navigation (left sidebar) | Mission → Quest → Dialogue and Army links nested under their owner; group headers open the record; quests created on a node appear under that mission immediately; active branch auto-expands and fold state persists across reload | Same sidebar | **[done]** (ADR-0003 Batch 1; unit + browser verified) |
| G20 | Map ↔ context hover linking | Hovering a map node (quest/battle/boss) highlights its related context entry; hovering a quest/army context entry highlights its map node(s) | Same | **[done]** both directions (ADR-0003/0004; browser verified) |
| G21 | Validation fix navigation | Issue click scrolls/focuses the nested field with a focus flash; plain-language reason codes | Same issues | **[done]** for field-level issues |
| G22 | Set-level validation issues | Listed in dashboard and block Publish; Fix flashes the set heading (their owning section) | Same | **[done]** anchored to the set heading; no single field owns them |
| G23 | Load-time compatibility repairs | Silent repairs are surfaced as a warning instead of appearing without explanation | Same | **[done]** |
| G24 | Publish confidence | Publish button state reflects validity + role rights, with the disabled reason in its title; tester-progress warning on publish | Same | **[done]** |
| G25 | Locale variants (secondary) | Variants round-trip losslessly through load/save/import/export; Advanced-only “German (de)” extra inputs on quest/mission texts and dialogue lines; Guided shows no locale controls | Same extras in Advanced | **[done]** (ADR-0007) |

---

## 4. Dialogue jobs

| # | Use case | Guided path | Advanced path | Status |
|---|---|---|---|---|
| D1 | Create a dialogue | Add dialogue → name + optional ID → first moment auto-created | `sequenceId`, `startNodeId` | **[done]** |
| D2 | Name / rename a moment | Node list → selected node → Headline | `nodes.N.*.headline` | **[done]** |
| D3 | Pick a speaker | Speaker picker from capability unit IDs, display name, side and mood | `speakers.S.unitId`, `displayName`, `side`, `mood` | **[done]** |
| D4 | Write lines | Lines list → Add line → text | `segments.I.text`, `speakerIds` | **[done]** |
| D5 | Add choices | Choices list → label + target + outcome + Default continue; moment-map Connect | `actions.A.{label,targetNodeId,decision.*}` | **[done]** |
| D6 | See the conversation structure | Moment map with node cards, routed lines, zoom and choice connections | — | **[done]** including persistent Drawflow node positions |
| D7 | Preview in game composition | Preview pane with speaker portraits, headline, lines and clickable choices + Start over | — | **[done]** including mood-specific portrait captures |
| D8 | One-time decisions / outcomes | Choice row exposes decision ID, label and outcome ID | `decision.id/label/outcomeId/outcomeLabel` | **[done]** |
| D9 | Switch guided ↔ advanced without losing selection | Guided editor ↔ Full/Advanced mode | — | **[done]** |
| D10 | Dialogue-specific validation | Validation panel: start node, duplicate IDs, empty headlines, broken choice targets | Same | **[done]** |
| D11 | Speaker Parameters | Folded per-moment panel: face, animation, speed preset, voice event/pitch, VFX (one-shot vs loop) | Same panel in Advanced | **[done]** |
| D12 | Multi-speaker moments | Empty headline uses the active speaker's name; speakers split left/right | `headline`, `speakers.I.side` | **[done]** |
| D13 | Inline line tags | Guided Lines step documents inline tags (e.g. speed) | Tags preserved in text | **[partial]** tags work in game; editor surfaces them mainly as documentation + fields |
| D14 | Segment VFX | VFX picker from the dialogue VFX catalog on segments; loop until `vfx:"none"`/idle reset | Same | **[done]** in MeowEdit (runtime playback is Kingdom-side) |
| D15 | Guided moment navigation + broken routes | Previous/Next moment buttons in the guided heading; graph routes to missing moments are marked broken | Moment list + graph | **[done]** (ADR-0004 Batch 3) |

---

## 5. Quest jobs

| # | Use case | Guided path | Advanced path | Status |
|---|---|---|---|---|
| Q1 | Create a quest | Add quest → Basics → Objective → Quest Giver → Offer → In Progress → Reward → Review | `definition.id/title/...` | **[done]** 7 guided steps |
| Q2 | Basics / source / availability | Basics step: title, ID, description, source/floor/repeat foldout | `sourceKind`, `sourceSlot`, `firstFloor`, `repeatEveryFloors`, `priority` | **[done]** |
| Q3 | Objective-specific forms | Objective step shows fields for the chosen kind (Fetch items, Battle targets, Kill Count, Escort, Clear Floor, Timer) | Same fields plus distance rules | **[done]** |
| Q4 | Fetch items with counts | Objective step (Fetch): item rows, display name, count, add/remove | `fetchItems.I.{id,displayName,count}` | **[done]** |
| Q5 | Battle targets + Army handoff | Objective step → Create Army on a target, returns to the same target | `battleTargets.I.armyId` | **[done]** |
| Q6 | Quest giver and writing | Quest Giver → Offer → In Progress steps with text areas (auto-accept is in Full/Advanced) | `speakerUnitId`, `speakerName`, `offerText`, `activeText`, `autoAccept`, `acceptLabel`, `declineLabel` | **[done]** |
| Q7 | Reward configuration | Objective step: reward kind; foldout amount | `rewardKind`, `rewardAmount`, `rewardContentId` | **[done]** |
| Q8 | Dialogue links | Offer step links/creates the offer (quest-giver) dialogue; In-progress step links/creates the progress dialogue; completion/failure links in Advanced, all summarized at Review | four link slots | **[done]** — matches live unit missions: every quest links `offer` to its giver dialogue |
| Q9 | Dialogue create/edit handoff | Offer/Progress steps → Create Dialogue per slot (returns to the same guided step and links the slot) or Edit linked dialogue | Same buttons in the Dialogue section | **[done]** |
| Q10 | Timer project | Objective step chooses the objective; timer fields are in Full/Advanced Progress | `timer.*` | **[done]** |
| Q11 | Completion effects | Review → effect kind picker, target and author note | `completionEffects` rows | **[done]** |
| Q12 | Minimum node distances | Objective step → Advanced disclosure with from/to/hops rows | `minimumNodeDistances` rows | **[done]** |
| Q13 | Review before publish | Review step with concrete targets, reward, links, rules and effects | Full Advanced | **[done]** |
| Q14 | ReachNode objective | Objective step: “Reach a node” with required target node kind + floor offset | `objectiveKind: ReachNode`, `targetNodeKind` | **[done]** (contract 1.2.0) |
| Q15 | Quest-node naming | New Quest nodes read “Use Quest Name”; assigning a quest overtakes the label with its title (follows title edits); unassigned nodes read “Random Quest N” | `nodes.I.label` | **[done]** |
| Q16 | Map narrator vs speaker | Speaker picker plus optional map narrator unit for the map miniature | `speakerUnitId`, `mapNarratorUnitId` | **[done]** |

---

## 6. Army jobs

| # | Use case | Guided path | Advanced path | Status |
|---|---|---|---|---|
| A1 | Create / name an Army | Add Army → Name → Choose Units → Arrange Grid → Army Spells → Blessings → Review (opens the guided editor immediately) | `id`, `name` | **[done]** |
| A2 | Pick units from catalogs | Choose Units step: unit select + lineup + add/remove | `units.I.unitId` | **[done]** levels come from the capability catalog; buildings are not exposed in structured |
| A3 | Preview unit stats before adding | Choose Units step shows catalog description, footprint and stats | — | **[done]** with catalog portraits |
| A4 | Arrange formation | Arrange Grid step: click-to-place/remove, footprint collision check, grid grows beyond 5; selected placement can be nudged with arrow buttons (keyboard-accessible, swap-safe move) | `units.I.{x,y}` | **[done]** including drag-to-move, drag-to-swap, and lineup nudge buttons (ADR-0004 Batch 4) |
| A5 | Per-entry spells | Choose Units step: per-lineup spell picker with remove chips | `units.I.spellIds` | **[done]** |
| A6 | Army-wide spells / blessings / curses | Separate steps per category, All/Field filter, catalog previews and chips | `spellIds`, `blessingIds` | **[done]** with a dedicated curse catalog |
| A7 | Cell-target focus (boon/bane, lanes, locked) | Blessings step → Configure cells overlay with boon/bane grids, lane and Locked | `CellBlessingPicks` cells/lane/bool | **[done]** (game-specific cell rules are not interpreted) |
| A8 | Review lineup and loadout | Review step lists lineup, spells and blessings | — | **[done]** |
| A9 | Refresh game catalogs | — | — | **[done]** `npm run snapshot-army-catalog` / capabilities |
| A10 | Blessing levels in lists | Every blessing picker/offer list shows “Name · Level N”, sorted by name then level | Same | **[done]** |
| A11 | Grouped unit pickers | Unit dropdowns sorted alphabetically by unit name, then level, then faction (all levels of a unit together) | Same | **[done]** |

---

## 7. Mission jobs

| # | Use case | Guided path | Advanced path | Status |
|---|---|---|---|---|
| C1 | Create a mission | Add Mission → Name → Floors → Map → Node → Quests → Shops → Starting Run → Review | `id`, `name`, `description` | **[done]** |
| C2 | Choose approach (randomizer-only vs custom) | Name step: approach buttons filter the step list | `settings.*` | **[done]** |
| C3 | Floors: add / select / remove / mode | Floor tabs, Add/Remove floor, layout mode and generated counts | `floors.F.{id,number,mode}` | **[done]** |
| C4 | Adventure map authoring | Map step: click empty cell to add node, click node to edit, Connect then click neighbor, distance labels | `floors.F.nodes.*` | **[done]** including plug dragging |
| C5 | Routes | Connect from a node, click neighbor; one-way toggle + Disconnect in Connections list | `floors.F.routes.*` | **[done]** adjacency/reachability validated |
| C6 | Focused node step | Node step: node picker, contextual fields, connect/remove | Advanced | **[done]** |
| C7 | Node inspector by kind | Battle/Boss army+faction with Create Army; Quest with Create Quest; Reward; Shop offers | `armyId`, `questId`, `enemyFactionId`, `reward*`, `shopOffers` | **[done]** with return-to-mission |
| C8 | Exact shop offers (1–3) | Shop node offers: stock mode (generated/exact), pool, item, price, 1–3 offers (incl. two-spell “choose one” boss shop) | `shopOffers` rows | **[done]** |
| C9 | Quest pool + floor pools | Quests step: toggle chips for authored quests | `questIds`, `questPoolIds` | **[done]** (per-floor subset only in Advanced) |
| C10 | Shop pools + tiers | Shops step: pool checkboxes + floor tier | `shopPoolKinds`, `shopLevel` | **[done]** |
| C11 | Events | Add event opens the event dialog (both modes): trigger, floor/node scope, conditions, actions (replace army, dialogue, grant blessings, retry/second chance) | Same dialog + parameters in Advanced | **[done]** |
| C15 | End node | Add node → End: runs node events/dialogues, then completes the mission (result screen); no battle/shop; max 1 per floor | `kind: End` | **[done]** (contract 1.2.0) |
| C16 | Typed event conditions | Conditions editor: typed condition kinds with per-parameter validation and add/remove rows | `conditions.I.{key,value}` | **[done]** |
| C17 | Dialogue-only / boss-only floors | No boss-requires-battle or minimum-battle rules; all-dialogue or boss-only missions are valid | Same validation | **[done]** |
| C18 | Grant-blessings references | Event editor uses blessing persistent IDs (32 hex) | `grant-blessings` ids parameter | **[done]** |
| C19 | Mission map polish | Plug-drag routes, route hit areas/removal, node hover context linking both directions, event dialog focuses first field on open, keyboard-visible node focus | Same map | **[done]** (ADR-0004 Batch 2; browser verified) |
| C12 | Starting run / progression panels | Starting Run step: board character, resources, faction, toggles, growth settings and per-mission Sardine payout switch/base/per-floor | `settings.*`, `settings.sardinePayout*` | **[done]** |
| C13 | Review every floor | Review step lists each floor's mode, nodes, routes and shop tier | — | **[done]** |
| C14 | Publish / revision | Publish in set list | Same | **[done]** |

---

## 8. Comparison checklist for implementation review

1. For each row above, open the named structured screen and confirm **both** the Guided and Advanced column exist.
2. Anything marked **[partial]** must have the missing control either in the guided flow or in Advanced with a clear label; if neither, it is **[missing]**.
3. New features must keep the set layout: no second editor page, no duplicate Save/Publish, one entry at a time.
4. Deprecated by the new layout (do **not** restore): static example import and the per-type "publish to game" button.
5. Design decisions that change these flows are recorded as ADRs in `docs/adr/` (see ADR-0001…0006); a matrix row marked **[partial]** needs either a confirming ADR + batch or an explicit decision to leave it.

## Node editor density

The floor node inspector is a single-node editing context, not a dashboard. Shop stock, battle-shop overrides, and other structured node fields must use the wider inspector column and single-column form rows so dropdown labels and exact-offer fields do not truncate. Keep the map canvas dominant; the inspector should expand only as wide as the viewport allows and collapse below the canvas on narrow screens. Do not add a second inspector page or move node fields into a modal.
5. The interactive surfaces implemented natively (highest impact): dialogue moment map, game-faithful preview, army catalog/grid/cell-target focus, mission snap map with plug drag, and related-record return contexts.

## 9. Workflow-to-test map

Current automated coverage lives in `tests/content-contract.test.ts` (schema, registries, fixtures), `tests/content-schema-agreement.test.ts` (JSON Schema ↔ zod), `tests/content-app.test.ts` (set browser, set dashboard, save/publish, session), `tests/editor.test.ts` (all four editor screens and the cloud boundary), and the editor module tests under `tests/`. Tests are the executable form of this checklist.
