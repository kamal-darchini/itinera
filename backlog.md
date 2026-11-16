# Itinera backlog

_The PM owns the order: P0 now / P1 next / P2 later. Each item: ID · severity · title · owner · source._

> **PL note (2026-11-16):** the Designer overwrote the PM's first version of this file by mistake. The PM's original survived in the project copy; its items match PM-1 to PM-3 below, so they stand as written.

## Phase 0 PM acceptance review

Source: `docs/reviews/phase-0-pm.md`.

| ID | Priority | Title | Owner |
|---|---|---|---|
| PM-1 | P1 | Intake silently drops a destination it doesn't recognize ("Lisbon and Rome" becomes Lisbon only); should say "not supported yet" | SWE |
| PM-2 | P1 | Stays priced from the trip start date, not the landing date (spec §4 "Stay dates", AC32; Phase 1) | SWE |
| PM-3 | P2 | "for 2" isn't read as 2 travelers | SWE |

## Untriaged: design review of the Phase 0 build (2026-11-15)

Source: `docs/reviews/phase-0-design.md` (details, expected behavior). Designer's suggested priority in brackets; the PM sets the final order.

| ID | Severity | Suggested | Title | Owner |
|---|---|---|---|---|
| D-01 | Major | P0 | Stay dated from departure day: unused night; "7 nights" / "Oct 4 – 11" wrong (spec §4 Stay dates). **Same root cause as PM-2**; I suggest P0 because the copy shown to Kamal is wrong now | SWE |
| D-02 | Major | P0 | Source cells run to 4 lines and squeeze flight and stay table columns; cut to tag + label (2 lines), drop per-row "Sample link" | SWE |
| D-03 | Minor | P1 | Plan header still says "Cheapest good" after swapping parts → "Your plan" | SWE |
| D-04 | Minor | P1 | Swap toggle copy "Show the Cheapest good / Best located plan's flight" → "Show other plans' flight" | SWE |
| D-05 | Minor | P1 | "suspended: no_overnight" internal key shown in How we picked | SWE |
| D-06 | Minor | P1 | Stay subline "$113 a night" is before taxes next to a total incl. taxes; show total ÷ nights | SWE |
| D-07 | Minor | P1 | Home live chip "Near Chiado" (default look) vs. "Walk to Chiado · guessed" on the next screen | SWE |
| D-08 | Minor | P1 | "within your budget" shown when no budget was given (Denver) | SWE |
| D-09 | Minor | P1 | After "Try this": "Using: Allow 1 stop" → "Showing plans with 1 stop allowed · Undo", with Undo | SWE |
| D-10 | Minor | P1 | Default chip is not tappable (span) | SWE |
| D-11 | Minor | P1 | Writing sheet has no visible focus ring | SWE |
| D-12 | Minor | P1 | "Overnight flight" warning repeated in every column under the route note | SWE |
| D-13 | Minor | P1 | Phone text links under 44 px tap height | SWE |
| D-14 | Minor | P1 | Swap announcement stays in the live region across routes | SWE |
| D-15 | Polish | P2 | Double colon in "Simulates: flight: live check" | SWE |
| D-16 | Polish | P2 | Duration format "16 h" vs "16 h 00 m" | SWE |
| D-17 | Polish | P2 | Rail "said" chips have no visible fill | SWE |
| D-18 | Polish | P2 | Hide "Per person" for a party of 1 | SWE |
| D-19 | Polish | P2 | Empty caption on the How we picked table | SWE |
| D-20 | Polish | P2 | Date range breaks across lines at 400 px; use non-breaking spaces | SWE |
| D-21 | Polish | P2 | Sticky hover color after tap on phones | SWE |
| D-22 | Polish | P2 | Book links use the accent color | SWE |
| D-23 | Polish | P2 | Journey rows on phone: 4 lines each, repeated "Time" label | SWE |
| D-24 | Polish | P2 | Empty space under Price breakdown in the plan panel | SWE |
