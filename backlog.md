# Itinera backlog

_Owner: PM (only the PM writes this file; see `agents/ORCHESTRATION.md`). P0 = now, P1 = next, P2 = later. Sources: `docs/reviews/phase-0-pm.md` (PM-), `docs/reviews/phase-0-design.md` (D-), `docs/reviews/loop-1-pm.md`, `docs/design/loop-2.md` (D-1…D-6, B1–B3). Updated 2026-11-19 (Loop 2)._

## Summary
- **Loop 1 accepted** (`docs/reviews/loop-1-pm.md`): 12/12 ACs pass. L1-1, L1-2 and L1-3 moved to Done.
- **Loop 2 build (PL scope call, one Engineer build):** PM-6 soft wishes, L2-3 (the T3 dead end: no "Try this" rows), D-1, D-2, D-6/B1, B2. They are marked **Loop 2** below. The PL ranked the Designer items and the bug P1 but put them in this build. PM-8 (why Ignav returned 1 flight for T3) is a diagnosis of ≤ 2 live searches, proposed for the same build if the PL agrees.
- **T3 after loop 2, with today's data:** Nonstop is set aside with a note. The single flight still fails F3 and F4, so R8 offers one pair row, "Allow connections up to 6 h and flights at any hour", which gives 1 plan (AC54 replays it). That needs the PL's OK on spec §9 Q8.
- **Loop 3 candidates (P2):** D-3, D-4, D-5, D-25 (unless the Engineer finds them trivial).

## P0 (now)

| ID | Title | User | Size | Owner | Loop | Why P0 |
|---|---|---|---|---|---|---|
| PM-6 | **Soft wishes fall back.** "if possible", "ideally", "prefer", "would be nice" on any toggle → `read` + soft. It filters while something passes it, otherwise it's set aside with a "No <wish> <scope>; showing …" note (B3 copy). The chip menu has hard / soft / off. [Spec R22, §3.3; AC47–AC50](docs/specs/plan-a-trip.md) | Traveler | M (PM est.) | SWE (copy: Designer B3) | **Loop 2** | T3 got 0 plans because "nonstop if possible" was read as a hard rule |
| PM-8 | **Why did Ignav return 1 flight for T3?** BOS→KIX, Apr 10–20, 2 adults + 1 child, ≤ 1 stop (T1: 43, T2: 45). Request fields match Ignav's docs. Check: metro code `OSA` instead of `KIX`, and log the raw itinerary count. If OSA gives more, add a `metro` code to `fixtures/places.json` where one exists. Report the counts | Traveler | S (diagnosis, ≤ 2 live searches, ~$0.004) | SWE | **Loop 2** (PL to confirm) | One flight makes every check a dead end; no spec change fixes thin supply |
| PM-5 | Editing the trip text made the cursor jump to the start of the box (found by Kamal, 2026-11-18). **Fixed by the Engineer, PM re-check still to do** (not covered by the loop-1 review) | Traveler | S | PM | — | Breaks the main input (R1, R3) |

## P1 (next)

| ID | Title | User | Size | Owner | Loop |
|---|---|---|---|---|---|
| L2-3 | **Bug: T3 dead end.** Blocked by "Nonstop only" and no "Try this" rows, though the only flight also fails F3 and F4. Fix: the blocker is never a set-aside soft wish. Add F3/F4 relaxations ("connections up to 6 h", "flights at any hour") and two-change rows when no single relaxation works. When nothing works, one line names the checks and counts. [Spec R23–R24; AC51–AC54](docs/specs/plan-a-trip.md); R24 needs the PL's OK (§9 Q8) | Traveler | S–M | SWE | **Loop 2** |
| D-1 | The hotel class chip echoes the traveler's word ("Luxury: 4★ or more", outlined, guessed). The menu gets a head line "Hotel class" and the line "We read "luxury" as 4★ or more." Rename to "Budget stay · class not checked" ([design §A](docs/design/loop-2.md)) | Traveler | S | SWE | **Loop 2** |
| D-2 | The R20 reason names the place and the dollar cap: "10 min closer to Chiado", and "for under $X" only when the 1.3× cap blocked it ("within your budget" when the budget did). It replaces "for up to 30% more" and absorbs the live T1 wording issue. [Spec R20 "Loop 2 wording", AC44d](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **Loop 2** |
| D-6 / B1 | Phone rail: a sideways-scrolling 44 px chip row on Searching and Plans, with "Edit trip" beside "Your trip". The nav reads "How we pick · About" and shows on phones ([design §B1](docs/design/loop-2.md)) | Traveler, Builders | S | SWE | **Loop 2** |
| B2 | 44 px tap targets at ≤ 980 px or on coarse pointers ("Choose", logo, "See this plan", chips, question buttons, menu items, select, switches). **Closes D-13** ([design §B2](docs/design/loop-2.md)) | Traveler | S | SWE | **Loop 2** |
| PM-4 | Lower-case "lisbon and rome" still reads as Lisbon only, with no "not supported yet". The Phase 1 intake agent must flag or ask about any second place (R1, R4, AC4) | Traveler | ? | SWE | — |
| PM-7 | Flexible plan type: Cheapest good flight + the cheapest free-cancellation stay, when Cheapest good's stay is non-refundable. Needs a decision #8 extension like Q7 | Traveler | M | SWE | — |

## P2 (later)

| ID | Title | User | Owner | Loop |
|---|---|---|---|---|
| D-3 | Hotel class cell: main line "4★", subline "as listed on LiteAPI" (it wraps to 3 lines on phones today) | Traveler | SWE | 3 |
| D-4 | Swipe hint directly above the comparison table, plus a 24 px right-edge fade while it can scroll | Traveler | SWE | 3 |
| D-5 | "Checked bags" switch shows the real state (On · assumed for a week or more); turning it off updates the Assumed chip | Traveler | SWE | 3 |
| D-25 | `scripts/check_prototype.py` (manual Playwright check) still expects the old copy and the 3-tap flow; update it to the Loop 1/2 copy and flow (Engineer build notes, loop 1) | Builders, Kamal | SWE | 3 |
| PM-3 | Read "for 2" / "for two" as 2 travelers instead of asking (R2) | Traveler | SWE | — |
| D-17 | Rail "said" chips have no visible fill | Traveler | SWE | — |
| D-18 | Hide "Per person" for a party of 1 | Traveler | SWE | — |
| D-19 | Empty caption on the How we picked table | Builders | SWE | — |
| D-20 | Date range breaks across lines at 400 px; use non-breaking spaces | Traveler | SWE | — |
| D-21 | Sticky hover color after tap on phones | Traveler | SWE | — |
| D-22 | Book links use the accent color | Traveler | SWE | — |
| D-24 | Empty space under Price breakdown in the plan panel | Traveler | SWE | — |
| — | Keyword parser: activity wishes ("we love food") aren't flagged as R17 notes (the Claude intake catches them) | Traveler | SWE | — |

## Done

| ID | Title | Fixed in |
|---|---|---|
| L1-1 | More comfort plan and plan order (R18, R19) | Loop 1, `20dda9c`; accepted in `docs/reviews/loop-1-pm.md` |
| L1-2 | Hotel class from the text; nothing silently dropped (R16, R17, R21) | Loop 1, `20dda9c`; accepted |
| L1-3 | One line when there are fewer than 3 plans (R20) | Loop 1, `20dda9c`; accepted (wording follow-up: D-2) |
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
