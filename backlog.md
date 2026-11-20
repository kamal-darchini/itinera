# Itinera backlog

_Owner: PM (only the PM writes this file; see `agents/ORCHESTRATION.md`). P0 = now, P1 = next, P2 = later. Sources: `docs/reviews/phase-0-pm.md` (PM-), `docs/reviews/phase-0-design.md` (D-), `docs/reviews/loop-1-pm.md`, `docs/design/loop-2.md` (D-1…D-6, B1–B3), `docs/design/loops-4-5.md` (L4-D1…D13). Updated 2026-11-19 (Loops 4 and 5 planned)._

## Summary
- **Loop 2:** on `main`; PM review against AC44d, AC47–AC54 still to do.
- **Loop 3:** in a branch: PM-3, PM-4, D-3, D-4, D-5, D-25. L4-D1 (the 400 px sideways scroll) went to the loop-2 Engineer.
- **Loop 4 (backend, intake, curation; spec R25–R29, AC55–AC64):** L4-1 … L4-5. It stops live stays being dropped for data LiteAPI never sends. It gives 3–6 adults enough rooms and reads times and "per person / per night" budgets. F3 reasons get honest labels, and stays show a real address. It needs the PL's OK on §9 Q9. It can start now. It overlaps Loop 3 only in the intake files.
- **Loop 5 (UI; spec R30–R34, AC65–AC74):** L4-D2, L4-D4, L4-D5, L4-D7, L4-D9, L4-D10, L4-D11, plus L5-1 (an edited trip is re-read by the intake; PM-5 follow-up). It needs the PL's OK on §9 Q10. Start it after Loop 3 merges, because both change `app.js`, `styles.css` and the comparison table.
- **Loop 6 P0:** L6-1, the Home sample sentence being read as the traveler's text (rev 00016; spec R35, AC75–AC77).
- **Loop 2 live notes for the review (rev 00016):** T3 now offers "Allow connections up to 6 h and flights at any hour". Ignav still returns 1 itinerary with BOS→OSA (follow-up PM-10: the child in the party). LiteAPI sandbox timed out once on T2 and a retry worked (PM-11, watch).
- **Next UI loop (6) candidates:** L4-D3 (Book panel), L4-D6, L4-D8, L4-D12, L4-D13, PM-9 (refundable-rate fact, §9 Q11), D-17 … D-24.
- **PM-5 re-check: the fix holds by code reading.** `rereadNow` in `src/ui/app.js` keeps the selection, direction and scroll across the redraw and waits out IME composition. The home box is never redrawn. It is not yet seen in a browser: the Playwright PM-5 checks run after D-25. The leftover issue (Cmd/Ctrl+Z history lost, focus lost from another control) is L5-1 / AC73.

## P0 (now)

| ID | Title | User | Size | Owner | Loop | Why P0 |
|---|---|---|---|---|---|---|
| L6-1 | **Bug: Home sample sentence becomes the traveler's text** (live demo, rev 00016, found by the PL). The demo types into the box's value and is cleared only if focused mid-animation. After it finishes, the traveler's words are appended to the sample and the trip is read wrong; Cmd+A then Delete didn't clear it. Fix: placeholder-only animation; the first click or keypress starts from an empty box. [Spec R35; AC75–AC77](docs/specs/plan-a-trip.md) | Traveler | S | SWE (Designer: placeholder animation) | **6** (P0: first in Loop 6, or a hotfix if the PL prefers) | The very first screen misreads the trip (R1) |
| L4-1 | **Stay wishes the source can't confirm.** Live LiteAPI stays have no amenities or bed data, so any must-have or "twin beds" drops every stay, blames the hotel ("missing a must-have") and dead-ends (replayed on T3: 59 of 59). Read breakfast from the board type and twin from the room name; the rest is "not stated", with an R8 row "Include stays that don't say…", a Good to know line and a checklist line. Soft must-haves. Stays-version R23 line. [Spec R25; AC55–AC59](docs/specs/plan-a-trip.md); §9 Q9 | Traveler | M | SWE (copy: Designer) | **Loop 4** | Honesty rule and a silent dead end on common wishes |
| L4-2 | **Rooms for 3–6 adults.** One room for the whole party fails S3 for every live stay. Ask LiteAPI for ceil(adults ÷ 2) rooms in the same call, price the total, show "2 rooms · …". [R26; AC60](docs/specs/plan-a-trip.md) | Traveler | M | SWE | **Loop 4** | Inside the v0 limits (R4), yet 0 live stays |
| PM-5 | Cursor jumped to the start when editing the trip text. **Holds by code reading** (see Summary); close when the D-25 Playwright PM-5 checks pass | Traveler | S | PM | 3 (check) | Breaks the main input (R1, R3) |

## P1 (next)

| ID | Title | User | Size | Owner | Loop |
|---|---|---|---|---|---|
| L4-3 | **Times and budget forms from the text.** "leave after 10am" / "back by 6pm" → Depart after / Arrive before (both readers; the Claude schema gets the fields). "no early flights" → 08:00 inferred. "$X per person" → × travelers, inferred, with a note. "$X a night" → R17 note, not a $X trip budget. "two rooms" → R17 note. [R27, R26; AC60c, AC61, AC62](docs/specs/plan-a-trip.md) | Traveler | S–M | SWE | **Loop 4** |
| L4-4 | **Honest F3 reasons** in How we picked: may be separate tickets (mixed airlines) / airport change / too short / over 5 h. T1: 21 of 43 flights were "risky connection" only for mixed carriers. [R28; AC63](docs/specs/plan-a-trip.md) | Traveler, Builders | S | SWE | **Loop 4** |
| L4-5 | **Stay area from the source address**, never the city name alone (every live stay reads "Lisbon" / "Osaka" today). [R29; AC64](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **Loop 4** |
| L4-D2 | Show what differs: header sub-lines ("Other flight, same stay"), "Same…" cells, Fastest "both ways combined". [R30; AC65–AC66](docs/specs/plan-a-trip.md), [design](docs/design/loops-4-5.md) | Traveler | S | SWE | **Loop 5** |
| L4-D4 | No plan: "Flights that passed" / "Closest flights" table. **Closes the P1 "show passing flights when there's no plan".** [R31; AC67–AC68](docs/specs/plan-a-trip.md) | Traveler | M | SWE | **Loop 5** |
| L4-D5 | Price labels "seen / checked live / our estimate" and a key line; "As if:" in sample mode. [R32; AC69](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **Loop 5** |
| L4-D7 | Walk/transit times say "about" and "our estimate"; a How we pick row explains them (honesty). [R33; AC70](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **Loop 5** |
| L5-1 | **An edited trip is re-read by the intake.** In live mode every edit on Check your trip re-reads by keywords only, losing what Claude read. Re-read once through the backend at search. Also keep Cmd/Ctrl+Z history and other controls' focus across the keyword re-read (PM-5 follow-up). [R34; AC72–AC73](docs/specs/plan-a-trip.md); §9 Q10 | Traveler | S–M | SWE | **Loop 5** |
| L4-D3 | Book panel says what happens: step, what, we saw, link hint, lead and note copy ([design](docs/design/loops-4-5.md) §L4-D3) | Traveler | M | SWE | 6 (candidate) |
| PM-9 | Free cancellation cell states a fact about the plan's own hotel: "No · refundable at this hotel for +$50" (live T1: +$50 same hotel; T2: all 3 plans non-refundable, a 4★ refundable stay +$10). Spec §9 Q11 (b); needs the PL's OK | Traveler | S | SWE | 6 (candidate) |
| PM-4 | Lower-case "lisbon and rome" still reads as Lisbon only, with no "not supported yet" (R1, R4, AC4) | Traveler | ? | SWE | **3** (in build) |
| PM-7 | Flexible plan type: Cheapest good flight + the cheapest free-cancellation stay. Needs a decision #8 extension (Kamal; spec §9 Q11 (a)) | Traveler | M | SWE | — |
| L2-3, D-1, D-2, D-6/B1, B2, PM-6, PM-8 | Loop 2 items: on `main`; PM review pending (AC44d, AC47–AC54) | Traveler | — | PM | 2 |
| PM-10 | **PM-8 follow-up: Ignav still returns 1 itinerary for Boston → Osaka, even with BOS→OSA** (rev 00016). Next suspect: the party with a child (2 adults + 1 child aged 9). Diagnosis: the same route and dates with 2 adults and no child, one live search, then compare the counts. If the child is the cause, check how Ignav wants children sent (count vs ages, field name). Report the counts; no spec change until we know | Traveler | S (≤ 2 live searches) | SWE | 6 (or next PL live check) |
| PM-11 | LiteAPI sandbox timed out once (15 s) on T2 (rev 00016); a retry worked. Watch it: count stay timeouts per live test in the loop log. If they repeat, one automatic retry inside the 15 s budget per stay window, with R5 naming the failed source if it still fails | Traveler | S | SWE | — (watch) |
| L4-D1 | Bug: at ≤ 980 px a rail with 4+ chips makes the page 664 px wide at 400 px; `.studio{grid-template-columns:minmax(0,1fr)}` ([design](docs/design/loops-4-5.md) §L4-D1). Checked again in AC74 | Traveler | S | SWE | **2** (fix pass) |

## P2 (later)

| ID | Title | User | Owner | Loop |
|---|---|---|---|---|
| L4-D9 | Bags at $0 estimated → "Carry-on only, $0 (our estimate)", no "Fare excl. bags" (PM rule: $0 = carry-on only on a full-service carrier, no checked bag assumed). [R33; AC71a](docs/specs/plan-a-trip.md) | Traveler | SWE | **5** |
| L4-D10 | Fare cell: hide "Fare $X" when it equals the main amount. [AC71c](docs/specs/plan-a-trip.md) | Traveler | SWE | **5** |
| L4-D11 | "Free day near …" singular. [AC71d](docs/specs/plan-a-trip.md) | Traveler | SWE | **5** |
| L4-D6 | Note when the stay is shorter than the trip (landing day, AC32) | Traveler | SWE | 6 |
| L4-D8 | Why line on the plan page; hidden after a swap | Traveler | SWE | 6 |
| L4-D12 | Phone flight summary line above the Flight table (M) | Traveler | SWE | 6 |
| L4-D13 | Searching: a step with 0 passed says "None passed. Next we'll show changes that would work." | Traveler | SWE | 6 |
| — | "Stays that passed" when flights block (L4-D4 mirror): later, PM call. Without a flight there's no landing date, so the stay dates would be a guess; the counts line already says how many stays passed | Traveler | SWE | — |
| — | LiteAPI facility names (`facilityIds` → parking, pets, kitchen, A/C): spec §9 Q12, needs Kamal (new endpoint) | Traveler | SWE | — |
| D-3 | Hotel class cell: main "4★", subline "as listed on LiteAPI" | Traveler | SWE | **3** |
| D-4 | Swipe hint above the comparison table, plus a right-edge fade | Traveler | SWE | **3** |
| D-5 | "Checked bags" switch shows the real state | Traveler | SWE | **3** |
| D-25 | `scripts/check_prototype.py` updated to the Loop 1/2 copy and flow | Builders, Kamal | SWE | **3** |
| PM-3 | Read "for 2" / "for two" as 2 travelers (R2) | Traveler | SWE | **3** |
| D-17 | Rail "said" chips have no visible fill | Traveler | SWE | 6 |
| D-18 | Hide "Per person" for a party of 1 (live T2 repeats the total) | Traveler | SWE | 6 |
| D-19 | Empty caption on the How we picked table | Builders | SWE | 6 |
| D-20 | Date range breaks across lines at 400 px; use non-breaking spaces | Traveler | SWE | 6 |
| D-21 | Sticky hover color after tap on phones | Traveler | SWE | 6 |
| D-22 | Book links use the accent color | Traveler | SWE | 6 |
| D-24 | Empty space under Price breakdown in the plan panel | Traveler | SWE | 6 |
| — | Keyword parser: activity wishes ("we love food") aren't flagged as R17 notes (the Claude intake catches them; L5-1 keeps the Claude reading after edits) | Traveler | SWE | — |
| — | Multi-city trips: proposal only, needs Kamal ([proposal](docs/specs/multi-city-proposal.md)) | Traveler | SWE | — |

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
