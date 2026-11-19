# Itinera backlog

_Owner: PM (only the PM writes this file; see `agents/ORCHESTRATION.md`). P0 = now, P1 = next, P2 = later. Sources: `docs/reviews/phase-0-pm.md` (PM-), `docs/reviews/phase-0-design.md` (D-). Updated 2026-11-18._

## Summary
- **P0 (1):** PM-5: the cursor jumps to the start of the trip box while editing (found by Kamal in the deployed app). Fixed; ready for PM re-check.
- **P1 (2):** PM-4, for the Phase 1 intake agent: an unrecognized second destination in lower case is still dropped. D-13 is reopened: two tap targets on phones are still under 44 px.
- **P2 (8):** polish and one parser nicety.
- **Done:** 17 fixes over two rounds; Designer re-check 2 confirmed D-07, D-09, D-10, D-11, D-16, D-23. PM-1 was re-checked against AC4 on 2026-11-16: "Lisbon and Rome", "Lisbon then Madrid" and "Lisbon and Porto" now show "Not supported yet". `node --test` gives 62 pass, 0 fail.

## P0 (now)

| ID | Title | User | Size | Owner | Why P0 |
|---|---|---|---|---|---|
| PM-5 | Editing the trip text makes the cursor jump back to the beginning of the box (found by Kamal in the deployed app, 2026-11-18) | Traveler | ? (Engineer to size) | SWE | Breaks the main input (R1, R3). **Status: fixed by the Engineer, ready for PM re-check** |

## P1 (next)

| ID | Title | User | Owner | Why P1 |
|---|---|---|---|---|
| PM-4 | Lower-case "lisbon and rome" still reads as Lisbon only, with no "not supported yet". The Phase 0 parser only spots a capitalized unknown place. The Phase 1 intake agent must flag or ask about any second place, whatever the case (R1, R4, AC4) | Traveler | SWE (Phase 1 intake agent) | Wrong brief with no warning; the honesty rule |
| D-13 | *Reopened (Designer re-check 2):* on phones the "Choose" button (29 px) and the "Itinera" logo link (19 px) are under the 44 px tap height | Traveler | SWE | Accessibility |

## P2 (later)

| ID | Title | User | Owner |
|---|---|---|---|
| PM-3 | Read "for 2" / "for two" as 2 travelers instead of asking (R2) | Traveler | SWE |
| D-17 | Rail "said" chips have no visible fill | Traveler | SWE |
| D-18 | Hide "Per person" for a party of 1 | Traveler | SWE |
| D-19 | Empty caption on the How we picked table | Builders | SWE |
| D-20 | Date range breaks across lines at 400 px; use non-breaking spaces | Traveler | SWE |
| D-21 | Sticky hover color after tap on phones | Traveler | SWE |
| D-22 | Book links use the accent color | Traveler | SWE |
| D-24 | Empty space under Price breakdown in the plan panel | Traveler | SWE |

## Done

| ID | Title | Fixed in |
|---|---|---|
| PM-1 | Intake no longer drops an unrecognized second destination ("Lisbon and Rome" → "Not supported yet"); PM verified against AC4 in the page | `docs/build-notes/phase-0.md`, round 2 |
| D-07 | Home chip and brief chip agree on the anchor | round 2 |
| D-09 | "Showing plans with 1 stop allowed · Undo", with a working Undo | round 2 |
| D-10 | Default chip is tappable | round 2 |
| D-11 | Writing sheet has a visible focus ring | round 2 |
| D-14 | Swap announcement cleared across routes | round 2 |
| D-16 | Consistent duration format | round 2 |
| D-23 | Journey rows on phone tightened | round 2 |
| D-01 / PM-2 | Stays priced from the landing date (spec §4 "Stay dates", AC32) | `docs/build-notes/phase-0.md`, round 1 |
| D-02 | Source cells cut to tag + label; per-row "Sample link" removed | round 1 |
| D-03 | Plan header becomes "Your plan" after a swap | round 1 |
| D-04 | Swap toggle reads "Show other plans' flight / stay" | round 1 |
| D-05 | No internal key in "How we picked" | round 1 |
| D-06 | Stay subline is total ÷ nights incl. taxes | round 1 |
| D-08 | No "within your budget" when no budget was given | round 1 |
| D-12 | "Overnight flight" no longer repeated under the route note | round 1 |
| D-15 | Double colon in the Prices row removed | round 1 |
