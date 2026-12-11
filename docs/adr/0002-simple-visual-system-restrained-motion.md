# ADR-0002: Simple visual system, restrained motion, no LLM-agent tropes

Status: Accepted (confirmed 2026-12-11)
Affects matrix rows: all (cross-cutting)

## Context

The editor is functional but visually raw: dense forms, overlapping modal
controls, inconsistent spacing/hierarchy. The team wants more polish and
micro-effects/transitions where they aid UX — but explicitly does not want a
generic "LLM-agent app" look (chat-centric chrome, gradient/glow decoration,
sparkle/AI affordances, floating agent panels).

## Decision

- Keep the current simple identity (warm paper tones, serif display, flat
  surfaces) and invest in **spacing, type hierarchy, alignment, and state
  clarity** before any new decoration.
- Motion is used for orientation only: section/dialog enter-exit, focus
  flashes on validation navigation, hover linking between map and context,
  tab/step transitions. No decorative animation loops.
- No LLM-agent UX tropes: no chat panel, no AI sparkle actions, no gradient
  hero chrome inside the editor, no floating assistant affordances.
- One shared token set (spacing scale, radius, type sizes, button hierarchy)
  applied across Dashboard, editor chrome, dialogs, and visual surfaces, so
  polish compounds instead of being one-off CSS patches.

## Consequences

- Visual fixes land as system-wide token/component changes, not per-screen hacks.
- Screenshots/motion must be judgeable in review: every animation needs a
  stated orientation purpose.

## Alternatives considered

- Full rebrand/redesign: rejected for now — keep it simple, polish first.
- No motion at all: rejected — restrained transitions measurably help orientation.
