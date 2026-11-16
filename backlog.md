# Itinera backlog

_Owner: PM (only the PM writes this file; see `agents/ORCHESTRATION.md`). P0 = now, P1 = next, P2 = later. Sources: `docs/reviews/phase-0-pm.md` (PM-), `docs/reviews/phase-0-design.md` (D-). Updated 2026-11-16._

## Summary
- **P0:** none open. The two Major items (D-01/PM-2, D-02) are fixed.
- **P1 (9):** the intake drop bug, plus the interaction and accessibility fixes Kamal will notice while using the prototype.
- **P2 (8):** polish and one parser nicety.
- **Done this round (9 fixes; D-01 and PM-2 are one fix):** D-01/PM-2, D-02, D-03, D-04, D-05, D-06, D-08, D-12, D-15 (`docs/build-notes/phase-0.md`, "Review fixes").

## P0 (now)
- (none)

## P1 (next)

| ID | Title | User | Owner | Why P1 |
|---|---|---|---|---|
| PM-1 | Intake silently drops a destination it doesn't recognize ("Lisbon and Rome" becomes Lisbon only); should say "not supported yet" or ask (R1, R4, AC4) | Traveler | SWE | Wrong brief with no warning; the honesty rule |
| D-10 | Default chip is not tappable (a span); every field must be editable without chat (R3) | Traveler | SWE | Spec requirement |
| D-07 | Home live chip "Near Chiado" (default look) vs "Walk to Chiado · guessed" on the next screen | Traveler | SWE | Brief says two different things |
| D-09 | After "Try this": "Showing plans with 1 stop allowed · Undo", with a working Undo | Traveler | SWE | Relaxation must be reversible |
| D-11 | Writing sheet has no visible focus ring | Traveler | SWE | Accessibility |
| D-13 | Phone text links under 44 px tap height | Traveler | SWE | Accessibility |
| D-14 | Swap announcement stays in the live region across routes | Traveler | SWE | Accessibility; screen readers announce stale text |
| D-23 | Journey rows on phone: 4 lines each, repeated "Time" label | Traveler | SWE | Main itinerary view is hard to read on a phone |
| D-16 | Duration format "16 h" vs "16 h 00 m" | Traveler | SWE | Inconsistent numbers in a comparison table |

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
| D-01 / PM-2 | Stays priced from the landing date (spec §4 "Stay dates", AC32) | `docs/build-notes/phase-0.md`, Review fixes |
| D-02 | Source cells cut to tag + label; per-row "Sample link" removed | same |
| D-03 | Plan header becomes "Your plan" after a swap | same |
| D-04 | Swap toggle reads "Show other plans' flight / stay" | same |
| D-05 | No internal key in "How we picked" | same |
| D-06 | Stay subline is total ÷ nights incl. taxes | same |
| D-08 | No "within your budget" when no budget was given | same |
| D-12 | "Overnight flight" no longer repeated under the route note | same |
| D-15 | Double colon in the Prices row removed | same |
