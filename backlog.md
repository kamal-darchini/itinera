# Itinera backlog

_Owner: PM (only the PM writes this file; see `agents/ORCHESTRATION.md`). P0 = now, P1 = next, P2 = later. Sources: `docs/reviews/phase-0-pm.md` (PM-), `docs/reviews/phase-0-design.md` (D-), `docs/reviews/loop-1-pm.md`, `docs/design/loop-2.md` (D-1…D-6, B1–B3), `docs/design/loops-4-5.md` (L4-D1…D13). Updated 2026-11-19 (Loop 4 accepted; Loops 5 P0, 6b, 6 and 7 planned; multi-city approved, decision #52)._

## Summary
- **Two builds running (decision #47):**
  - **Engineer A, Loop 6b:** L4-D6, L4-D13 and L6b-1 (a failed stay window is named). Spec R37–R39, AC81–AC83. PM-10 and PM-11 are done on `main`.
  - **Engineer B, Loop 5:** L5-0 first (the plan table, decision #51; R36, AC78–AC80), then L4-D2, D4, D5, D7, D9–D11 and L5-1, plus the L6-1 Home-box hotfix.
- **Ready next:**
  - **Loop 7 (backend), for Engineer A:**
    - L7-1: the P0 city-and-month bug.
    - L7-2: one-tap "Allow journeys up to 2× the fastest" (live T3).
    - L7-3: multi-city phase 1 (decision #52), 2 cities, behind a switch that stays off.
    - Spec R44–R52, AC91–AC100.
    - Touches no UI file.
  - **Loop 6 (UI), for Engineer B after Loop 5 merges:** L4-D3 Book panel, L4-D8, L4-D12, PM-9. Spec R40–R43, AC84–AC90. It shares `present.js` with Loop 7, but in different functions.
- **Multi-city slices after Loop 7:**
  - Loop 8 (UI + Designer): show 2-city trips, then switch on with the PL's live check.
  - Loop 9: alternatives and swaps per part.
  - Later: 3 cities, and trains (§9 Q13, Kamal).
- **Loop 4 accepted** (`docs/reviews/loop-4-pm.md`, 10 of 10). Its findings are L7-1, L7-T1, L7-T2 and L7-T3.
- **Loop 2 PM review** (AC44d, AC47–AC54) is still to do on the live rev.

## P0 (now)

| ID | Title | User | Size | Owner | Loop | Why P0 |
|---|---|---|---|---|---|---|
| L5-0 | **Plan table reads top to bottom** (Kamal, decision #51, rev 00017): one row order (total → why → flight → bags → stay → class → reviews → cancellation → good to know → prices checked), "See this plan" in a footer row, Per person inside Total, "Flight price: / Stay price:" wording, Plan page "Price checked" headers. [Spec R36; AC78–AC80](docs/specs/plan-a-trip.md), [design](docs/design/plan-table-fix.md) | Traveler | S–M | SWE (Engineer B) | **5, first** | Kamal: the main comparison reads as mixed up |
| L7-1 | **Bug: "Seattle to Lisbon March 3-10" is refused as 2 destinations.** A city + month with no comma ("Lisbon March", "Osaka April") becomes a second place, so no search runs (PM probe, `docs/reviews/loop-4-pm.md`). [R44; AC91](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **7, first** (or a hotfix if the PL prefers) | A common phrasing gets no search at all (R1, R4) |
| L6-1 | **Bug: the Home sample sentence becomes the traveler's text.** Placeholder-only animation. [R35; AC75–AC77](docs/specs/plan-a-trip.md) | Traveler | S | SWE (Engineer B) | **5 (hotfix)**, in build | The first screen misreads the trip (R1) |
| PM-5 | The cursor jumped to the start when editing. **The fix holds by code reading**; close when the D-25 Playwright PM-5 checks pass | Traveler | S | PM | check | Breaks the main input (R1, R3) |

## P1 (next)

| ID | Title | User | Size | Owner | Loop |
|---|---|---|---|---|---|
| L7-3 | **Multi-city phase 1, backend** (decision #52): 2 cities in order with nights each. How to travel between them is asked unless said (flight / train or bus / ourselves), never assumed. One one-way Ignav search per flight leg (3, or 2 without a flight between) and a stay search per city. Per-part checks and soft fallback; the Lowest price plan; R8 names the part. Behind `ITINERA_MULTI_CITY`, off. Cost: Ignav 3 calls, LiteAPI ≤ 8 per search; caps unchanged. [R46–R52; AC93–AC100](docs/specs/plan-a-trip.md) | Traveler | L | SWE | **7** |
| L7-2 | **F2 one-tap row:** "Allow journeys up to 2× the fastest", alone and in R24 pairs. Live T3 (rev 00018): 24 itineraries, 0 pass, 15 fail F2. The default stays 1.5× (§9 Q14). [R45; AC92](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **7** |
| L4-D3 | Book panel says what happens: step, what, we saw, link hint (incl. "Pick 2 rooms there"), lead and note. [R40; AC84–AC86](docs/specs/plan-a-trip.md), [design](docs/design/loops-4-5.md) §L4-D3 | Traveler | M | SWE | **6** |
| PM-9 | The Free cancellation cell states a fact about the plan's own hotel: "No · refundable at this hotel for +$50" (same hotel, same window, passes every check; no new call; decision #49 Q11 (b)). [R43; AC89–AC90](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **6** |
| L4-D2, D4, D5, D7, L5-1 | Loop 5 items. [R30–R34; AC65–AC74](docs/specs/plan-a-trip.md). AC69's comparison strings change to the R36 wording | Traveler | — | SWE (Engineer B) | **5**, in build |
| L4-D6, L4-D13, L6b-1 | Stay shorter than the trip note; Searching "None passed…" (the PM rule: no promise of a fix); a failed stay window named. [R37–R39; AC81–AC83](docs/specs/plan-a-trip.md) | Traveler | S | SWE (Engineer A) | **6b**, in build |
| L8-MC | **Multi-city phase 2, UI** (needs the Designer first): Check your trip shows the two cities with nights and the between question (wire `city_nights` and `between` answers in `app.js`). The comparison gets one Flight row per leg and one Stay row per city. Book panel 3–5 links in order. No-plan names the part. Then the switch goes on, with the PL's live check (≤ 6 searches) | Traveler | M–L | Designer, SWE | 8 |
| L7-T1 | **Intake: plain phrasings** (keyword reader). Party: "me and my son (6)", "me and my two kids (5 and 8)", "a baby / infant / toddler", "a couple", "me and my husband". Budgets: "3000 dollars", "4000 USD", "budget of 3k", "3k", plus an R17 note for "2500 euros". Flight words: "direct", "no layovers". Airport codes ("SEA to LIS"). The anchor note says "Sample data" in live mode. Add a 30+ phrasing corpus test (`tests/recorded/phrasings.json`). Evidence: `docs/reviews/loop-4-pm.md` finding 3 | Traveler | M | SWE | 9 (backend) |
| L7-T2 | **Run trace answers §6:** who read the trip (Claude / keywords, cost), toggles and set-aside soft wishes, the R8 row applied (including `unstated:*` / `drop:*`), drops per check, wish yes / no / not-stated shares, rooms. Plus RL log-only fields if the PL says yes (§9 Q16). Logging only | Builders, Kamal | S–M | SWE | 9 (backend) |
| L7-T3 | **Several rooms never fail silently:** count `multi_room_missing`; Stays step "LiteAPI had rates at N hotels, but none for 2 rooms together." Do it first if the PL's 3-adult live search shows the risk | Traveler | S | SWE | after the PL live check |
| PM-7 | Flexible plan type: Cheapest good flight + the cheapest free-cancellation stay. Needs a decision #8 extension (Kamal; spec §9 Q11 (a)) | Traveler | M | SWE | — |
| L2-3, D-1, D-2, D-6/B1, B2, PM-6, PM-8 | Loop 2 items: on `main`; PM review pending (AC44d, AC47–AC54) | Traveler | — | PM | 2 |
| L4-D1 | Phone grid track bug (page 664 px wide at 400 px). Checked again in AC74 | Traveler | S | SWE | 2 (fix pass) |

## P2 (later)

| ID | Title | User | Owner | Loop |
|---|---|---|---|---|
| L4-D9 | Bags at $0 estimated → "Carry-on only, $0 (our estimate)", no "Fare excl. bags" (PM rule: $0 = carry-on only on a full-service carrier, no checked bag assumed). [R33; AC71a](docs/specs/plan-a-trip.md) | Traveler | SWE | **5** |
| L4-D10 | Fare cell: hide "Fare $X" when it equals the main amount. [AC71c](docs/specs/plan-a-trip.md) | Traveler | SWE | **5** |
| L4-D11 | "Free day near …" singular. [AC71d](docs/specs/plan-a-trip.md) | Traveler | SWE | **5** |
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
| L9-MC | Multi-city phase 3: Fastest, Best located and More comfort for 2-city trips (one column per plan type), swaps per part, R20 reasons per part | Traveler | SWE | 9+ |
| L10-MC | Multi-city: 3 cities (Kamal approved 2 first, decision #52); trains or buses between cities need a new source (§9 Q13, Kamal) | Traveler | SWE | — |
| L7-T4 | Dates said other ways: "24-27 Feb", "3/3 to 3/10", "March 3, returning March 10", "April 10 for 10 nights" (today these get a question, not a silent drop) | Traveler | SWE | — |
| — | F2 default for short hops (a floor such as fastest + 2–3 h; §9 Q14 (b), Kamal) once 2-city data is in | Traveler | SWE | — |

## Done

| ID | Title | Fixed in |
|---|---|---|
| L4-1 … L4-5 | Loop 4: stay wishes the source can't confirm, rooms, times and budgets, honest F3 reasons, address (R25–R29) | `1fd9165`; accepted in `docs/reviews/loop-4-pm.md` (10/10) |
| PM-10 | Children searched at Ignav (priced as adults, with a Good to know line) | `main` (PL, 2026-11-19) |
| PM-11 | One LiteAPI retry within the stay budget | `main` (PL, 2026-11-19) |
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
