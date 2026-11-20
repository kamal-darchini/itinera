# Itinera backlog

_Owner: PM (only the PM writes this file; see `agents/ORCHESTRATION.md`). P0 = now, P1 = next, P2 = later. Sources: `docs/reviews/phase-0-pm.md` (PM-), `docs/reviews/phase-0-design.md` (D-), `docs/reviews/loop-1-pm.md`, `docs/design/loop-2.md` (D-1…D-6, B1–B3), `docs/design/loops-4-5.md` (L4-D1…D13), `docs/design/copy-loop-6-7.md` (L7-D1…D7, IDs assigned by the PM in section order A–E), `docs/design/multi-city.md` (L8-D1…D5). Updated 2026-11-19 (round 4 P0s R4-1/R4-2, decision #56; R3-3 ACs; Loop 6 reviewed)._

## Summary
- **P0s now, Kamal rounds 3–4 (decisions #55, #56):**
  - R3-1 (Claude intake 400) and R3-2 (Find plans): **done**, live-checked by the PL on rev 00020.
  - R3-3 date panel, Engineer B: spec R60, AC112–AC123. The reading part is on `main` (`06b064b`).
  - R4-1 "walkable" means walkable, Engineer C: R61, AC124–AC126b. Per #57, 15 / 30 min are defaults, and the Claude intake sets `walk_max_min`.
  - R4-2 Plan page flight timeline, Engineer C: R62, AC127–AC129.
  - Live checks need intake source = claude and a full click-through.
- **Loop 6 accepted** (`docs/reviews/loop-6-pm.md`, on `integration`):
  - **7 of 7 pass** (AC86 passed in the PL's 400 px live check, rev 00020).
  - AC85 (i) and AC89 fail the copy amended after the build. L7-D3 and L7-D1 go to Engineer B after the date panel.
- **Engineer A, Loop 7 (backend):**
  - L7-1 (P0 city + month), L7-2 (F2 row; AC92 now uses 28 h 40 m; bump the config version), L7-3 (multi-city phase 1 behind `ITINERA_MULTI_CITY`, off), and the R53 copy fixes (L7-D2, D4 … D7).
  - Spec R44–R53, AC91–AC104.
- **Engineer B after R3-3:** L7-D1/L7-D3, then Loop 8 (multi-city screens, R54–R59, AC105–AC111) once Loop 7 has merged.
- **Loop 10 (backend, Engineer A after Loop 7 and R61 merge), AI interpretation (decision #57):** per-trip values from the traveler's words in one compact `prefs` object; chips show each value and the words it came from. Spec R63–R68, AC130–AC140.
- **Later:** Loop 9 (alternatives and swaps for 2-city trips), the intake / trace backend loop (L7-T1 … T4 plus the RL log-only fields, #54), 3 cities, trains (§9 Q13, Kamal).
- **Accepted:** Loop 4 (10/10) and Loop 6 (above). The Loop 2 PM review (AC44d, AC47–AC54) is still to do.

## P0 (now)

| ID | Title | User | Size | Owner | Loop | Why P0 |
|---|---|---|---|---|---|---|
| R4-1 | **"Walkable" means walkable** (Kamal round 4, decision #56: "I said walkable hotel, but the hotel is 17min ride to city center"). Today "walkable hotel" is read as a guess, and its fallback allows 30 min by any means. Fix: plain "walkable" is read hard; walkable is measured only on foot (fallback ≤ 2× the walk limit, never transit); the R8 rows say walk vs transit; plans show walking time. The 15 / 30 min are defaults: the Claude intake sets `walk_max_min` from the words (decision #57). [R61; AC124–AC126b](docs/specs/plan-a-trip.md) | Traveler | S–M | SWE (Engineer C) | P0, in build | The traveler's explicit wish was quietly broken |
| R4-2 | **Plan page flight table as a timeline** (Kamal round 4, #56): per direction, rows Depart → Arrive at the connection → Layover → Depart → Arrive, each with its day, time and airport; price, bags, label and link under it; other plans' flights stay below with Choose. [R62; AC127–AC129](docs/specs/plan-a-trip.md) | Traveler | M | SWE (Engineer C; Designer to confirm visuals) | P0, in build | Kamal: "flight table is not user friendly" |
| R3-3 | **Date picker:** one range calendar instead of two, and week options across a stated rough window ("late February"). Design [`docs/design/dates-fix.md`](docs/design/dates-fix.md) D1–D15; [R60; AC112–AC123](docs/specs/plan-a-trip.md) (decision #55). The intake part (window as real dates, both readers) is on `main`, `06b064b` | Traveler | M | SWE (Engineer B) | P0, next for B; before Loop 8 | Kamal: dates are hard to set and rough dates are ignored |
| L5-0 | **Plan table reads top to bottom** (Kamal, decision #51, rev 00017): one row order (total → why → flight → bags → stay → class → reviews → cancellation → good to know → prices checked), "See this plan" in a footer row, Per person inside Total, "Flight price: / Stay price:" wording, Plan page "Price checked" headers. [Spec R36; AC78–AC80](docs/specs/plan-a-trip.md), [design](docs/design/plan-table-fix.md) | Traveler | S–M | SWE (Engineer B) | **5, first** | Kamal: the main comparison reads as mixed up |
| L7-1 | **Bug: "Seattle to Lisbon March 3-10" is refused as 2 destinations.** A city + month with no comma ("Lisbon March", "Osaka April") becomes a second place, so no search runs (PM probe, `docs/reviews/loop-4-pm.md`). [R44; AC91](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **7, first** (or a hotfix if the PL prefers) | A common phrasing gets no search at all (R1, R4) |
| L6-1 | **Bug: the Home sample sentence becomes the traveler's text.** Placeholder-only animation. [R35; AC75–AC77](docs/specs/plan-a-trip.md) | Traveler | S | SWE (Engineer B) | **5 (hotfix)**, in build | The first screen misreads the trip (R1) |
| PM-5 | The cursor jumped to the start when editing. **The fix holds by code reading**; close when the D-25 Playwright PM-5 checks pass | Traveler | S | PM | check | Breaks the main input (R1, R3) |

## P1 (next)

| ID | Title | User | Size | Owner | Loop |
|---|---|---|---|---|---|
| L7-3 | **Multi-city phase 1, backend** (decision #52): 2 cities in order with nights each. How to travel between them is asked unless said (flight / train or bus / ourselves), never assumed. One one-way Ignav search per flight leg (3, or 2 without a flight between) and a stay search per city. Per-part checks and soft fallback; the Lowest price plan; R8 names the part. Behind `ITINERA_MULTI_CITY`, off. Cost: Ignav 3 calls, LiteAPI ≤ 8 per search; caps unchanged. Mode name `ground` (PL). Copy: `docs/design/multi-city.md` §A. [R46–R52; AC93–AC100](docs/specs/plan-a-trip.md) | Traveler | L | SWE | **7** |
| L7-2 | **F2 one-tap row:** "Allow journeys up to 2× the fastest", alone and in R24 pairs. Live T3 (rev 00018): 24 itineraries, 0 pass, 15 fail F2. The default stays 1.5× (§9 Q14, #54). AC92's over-2× flight is 28 h 40 m (Engineer C's catch); bump the config `version`. [R45; AC92](docs/specs/plan-a-trip.md) | Traveler | S | SWE | **7** |
| L4-D3 | Book panel says what happens. [R40; AC84–AC86](docs/specs/plan-a-trip.md). **Accepted** (`docs/reviews/loop-6-pm.md`; AC86 passed live, rev 00020); AC85 (i) copy is L7-D3 | Traveler | M | — | 6 |
| PM-9 | Same-hotel refundable fact. [R43; AC89–AC90](docs/specs/plan-a-trip.md). **Accepted as built**; the amended AC89 copy is L7-D1 | Traveler | S | SWE (Engineer B) | 6 follow-up |
| L7-D1 | PM-9 copy: main stays "No", sub "+$50 for a refundable rate here, free to cancel until Feb 18" (no date: "+$50 for a refundable rate here"); 2-city per-city line. AC89 amended. [copy](docs/design/copy-loop-6-7.md) §A | Traveler | S | SWE (Engineer B, after R3-3) | 6 follow-up |
| L7-D2 | F2 Good to know: "Long journey back: 22 h 40 m (our usual limit is 15 h 10 m)", one per direction / per flight; the R8 row and applied note are confirmed. R45, AC92. [copy](docs/design/copy-loop-6-7.md) §B | Traveler | S | SWE (Engineer A) | **7** |
| L7-D3 | Two rooms: a separate Link sub line "Choose 2 rooms on the site; the link doesn't set the room count." R40, AC85 (i) amended. [copy](docs/design/copy-loop-6-7.md) §C | Traveler | S | SWE (Engineer B, after R3-3) | 6 follow-up |
| L7-D4 | `ZERO_PASSED_TEXT` still promises a fix; it becomes "None passed. Next we'll show why, and any change that would work." R38/R53, AC104. [copy](docs/design/copy-loop-6-7.md) §D | Traveler | S | SWE (Engineer A) | **7** |
| L7-D5 | Wish phrase map (noun / confirm / if): "Include stays that don't say if they allow pets", "No stay we found confirms pets are allowed." / "Every stay we found says no to pets.", "No stay confirms a kitchen, so we included stays that don't say." AC56, AC58 amended; AC57 waits for this. R53, AC101. [copy](docs/design/copy-loop-6-7.md) §E1, E2, E4 | Traveler | S | SWE (Engineer A) | **7** |
| L7-D6 | "may be on separate tickets (mixed airlines)" / "on separate tickets", plus the How we pick sentence on why. AC63 amended. R53, AC102. [copy](docs/design/copy-loop-6-7.md) §E3 | Traveler, Builders | S | SWE (Engineer A) | **7** |
| L7-D7 | Child at the adult fare: short form in Good to know ("Child priced as an adult (may cost less)", plural), full sentence in the Book panel Flight row. R53, AC103. [copy](docs/design/copy-loop-6-7.md) §E5 | Traveler | S | SWE (Engineer A) | **7** |
| L4-D2, D4, D5, D7, L5-1 | Loop 5 items. [R30–R34; AC65–AC74](docs/specs/plan-a-trip.md). AC69's comparison strings change to the R36 wording | Traveler | — | SWE (Engineer B) | **5**, in build |
| L4-D6, L4-D13, L6b-1 | Stay shorter than the trip note; Searching "None passed…" (the PM rule: no promise of a fix); a failed stay window named. [R37–R39; AC81–AC83](docs/specs/plan-a-trip.md) | Traveler | S | SWE (Engineer A) | **6b**, in build |
| L8-MC | **Multi-city phase 2, UI:** the screens below, then the switch goes on with the PL's live check (≤ 6 searches, intake source = claude, full click-through). Starts after Loop 7 merges and the R3-3 date picker. [R54–R59; AC105–AC111](docs/specs/plan-a-trip.md), [design](docs/design/multi-city.md) §B | Traveler | L | SWE (Engineer B) | **8** |
| L8-D1 | Check your trip: route, city, between and per-city anchor chips; the nights split and between questions wired on the page. R54, AC105. [design](docs/design/multi-city.md) §B1 | Traveler | M | SWE | **8** |
| L8-D2 | Searching: one row per part in trip order; a "Not searched" row for a hop the traveler arranges. R55, AC106. §B2 | Traveler | S | SWE | **8** |
| L8-D3 | Plans: 13-row table, two-line per-city cells, part-led Good to know, Prices checked per type, the one-way note once. R56, AC107–AC108. §B3 | Traveler | M | SWE | **8** |
| L8-D4 | Plan page: two-city header and meta, the change day in the Journey, row groups per flight and per city, breakdown per part. R57, AC109. §B4 | Traveler | M | SWE | **8** |
| L8-D5 | Book panel: 4–5 numbered rows (flights first), "Not booked here: …" line. R58, AC110. §B5 | Traveler | S | SWE | **8** |
| L10-1 | **AI interpretation (decision #57):** an inventory of 24 hard rules (spec §2.12). The per-trip ones (walk, distance, area, stops, journey ratio, layover, any hour, review score, plus the existing dates, class, softness, times, bags, must-haves) are set by the one Claude call in a plain-typed `prefs` object (no unions, no optional fields), with bounds and defaults. Chips show the value with "(you said …)" and are editable. Keywords are the fallback. Facts, labels, caps and the minimum connection time stay hard. +about $0.0001 per reading. [R63–R68; AC130–AC140](docs/specs/plan-a-trip.md). Overlaps Loop 7 / R61 (intake, engine) and Loop 8 (chips) | Traveler, Kamal | M–L | SWE (Engineer A) | **10** |
| L10-2 | AI judge of fit (one more Claude call per search, about $0.001–$0.003; §9 Q17) | Traveler | M | SWE | — (PL / Kamal) |
| L7-T1 | **Intake: plain phrasings** (keyword reader; after Loop 10 this matters for the fallback only, so lower). Party: "me and my son (6)", "me and my two kids (5 and 8)", "a baby / infant / toddler", "a couple", "me and my husband". Budgets: "3000 dollars", "4000 USD", "budget of 3k", "3k", plus an R17 note for "2500 euros". Flight words: "direct", "no layovers". Airport codes ("SEA to LIS"). The anchor note says "Sample data" in live mode. Add a 30+ phrasing corpus test (`tests/recorded/phrasings.json`). Evidence: `docs/reviews/loop-4-pm.md` finding 3 | Traveler | M | SWE | 9 (backend) |
| L7-T2 | **Run trace answers §6:** who read the trip (Claude / keywords, cost), toggles and set-aside soft wishes, the R8 row applied (including `unstated:*` / `drop:*`), drops per check, wish yes / no / not-stated shares, rooms. Plus the RL log-only fields (PL said yes, decision #54: `team_config` id, propensity 1, empty critic and rating). Logging only | Builders, Kamal | S–M | SWE | 9 (backend) |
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
| D-25 | `scripts/check_prototype.py` updated to the Loop 1/2 copy and flow; add the Loop 6 Book panel checks (`docs/reviews/loop-6-pm.md`) | Builders, Kamal | SWE | **3** |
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
| R3-1 | Claude intake HTTP 400 (schema over 16 unions) (decision #55) | `85d1039`; PL live check rev 00020 passed |
| R3-2 | "Find plans" stays put after a re-read (decision #55) | `76568f7`; PL live check rev 00020 passed |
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
