# Itinera workplan

_Owner: PL. Last updated 2026-11-15._

## Summary
Gate #1 passed on 2026-11-15: spec, v3 Studio design and architecture approved, D1–D9 decided (decisions #17–#27). Phase 0, a clickable prototype with sample data, is in progress. Kamal is the only user for now.

## Current cycle: Phase 0 prototype

| Workstream | Owner | Deliverable | Status |
|---|---|---|---|
| Spec updates for D1–D9 (no packages, no Compare links) | PM | `docs/specs/plan-a-trip.md` | In progress |
| Design spec + v3 updates for D4/D9 | Designer | `docs/design/design-spec.md`, `mockups/v3-studio.html` | In progress |
| Architecture §7 updated with decisions | Engineer | `docs/architecture/v0-architecture.md` | In progress |
| Phase 0 build: curation engine, fixtures, tests, prototype page | Engineer | `src/`, `fixtures/`, `tests/`, `dist/itinera-prototype.html`, `docs/build-notes/phase-0.md` | In progress |
| Review build vs spec (PM) and design (Designer); publish prototype | PL | Review notes, published prototype | Waiting on build |

## Next milestone
Gate #2 (lighter, since Kamal is the only user): Kamal tries the prototype and decides whether to start Phase 1 (real search on Google Cloud).

## Before Phase 1
- Ask Ignav where its fare data comes from (in writing).
- Confirm with Nuitée (LiteAPI) who takes payment and their caching rules.
- Kamal: Google Cloud project, Anthropic API key, Travelpayouts, Ignav and LiteAPI accounts.

## Later
- Public access and limits (D7, to discuss)
- Packages (D4, skipped for now)
- RL layer (decision #3)
