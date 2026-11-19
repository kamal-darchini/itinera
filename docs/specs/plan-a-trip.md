# Spec: Plan a trip (v0)

_Owner: PM. Status: approved at gate #1 (decision #27); revised 2026-11-15 for decisions #18–#26 and the Phase 0 review (F3, F4, stay dates); 2026-11-18 for S4 bathroom default and cabin class (decision #39). Data sources, price types and build plan: `docs/architecture/v0-architecture.md`. Design: v3 Studio (decision #17)._

## Summary

- **What we're building:** the traveler types their trip in one box (no chat). Itinera reads it into an editable trip brief, asks at most 3 quick questions, searches flights and stays, and shows **at most 3 complete plans** (flight + stay). The traveler can swap one part, then books each part with the provider. No payments.
- **What "good" means:** a flight passes 5 checks: ≤ 1 stop; journey ≤ 1.5 × the route's fastest; connections 60 min–5 h (90 min minimum if international or changing terminals); departs at or after 06:00 and doesn't land between midnight and 06:00; known fare with bags added (estimated if missing). A stay passes 5 checks: ≤ 30 min from where the traveler wants to be; reviews ≥ 8.0/10 from ≥ 50; fits the party; private bathroom; total incl. taxes and fees.
- **The traveler's own preferences** (e.g. "Nonstop only", "No overnight flights", "Walkable to the old town", "Free cancellation only") are one-tap toggles that add checks. No scores or weights.
- **How plans are picked:** among good options, **Cheapest good** = lowest total trip cost. Up to two alternatives, each changing one part for one reason: **Fastest** (much shorter journey) and **Best located** (stay much closer). They're shown only if they cost ≤ 30% more and stay within the budget.
- **Honesty:** every price shows its source, its type (`live_quote` / `cached` / `estimate`) and its age. Each plan is one flight + one stay, each booked separately with its own provider; no packages.
- **Presentation:** options always appear in tables (plan comparison, flights, stays), never prose; each flight/stay row has "View on <source>" to that item's page, or a pre-filled search if the source has no item page.
- **Decisions:** all gate #1 decisions are made (decision log #18–#27). Kamal is the only user for now; affiliate links are off; each row links only to the source that priced it.

## 1. Problem and users

Finding a cheap trip today means searching several sites and spotting for yourself which "cheap" options are bad: the 5:40 a.m. departure with a 45-minute connection, the hotel an hour from anything, the fare that looks low until bags are added. Itinera does that work. **Users** (for now Kamal is the only user, decision #24): travelers (primary), who want the cheapest trip they won't regret; builders and hiring managers, who get the "How we picked" panel (R9); and Kamal, who needs testable rules. _Assumption (not research): travelers prefer a few explained plans to ranking results themselves; §6 metrics test this._

## 2. Flow and requirements

**Anchor** = where the traveler wants to be (inferred from the text; default: the destination's main visitor area).

1. **Describe** in one free-text box (≤ 1,000 chars), e.g. "Lisbon from Seattle, 4 nights mid-March, 2 of us, walkable to the old town, under $2,500".
   - **R1** Read it into a trip brief; mark every field `read`, `inferred` or `default`. Read the cabin class from the text (economy, premium economy, business, first); if none is stated, default to economy.
2. **Confirm the brief.**
   - **R2** Required: origin, destination, dates (or window + length), travelers (children's ages). Ask only for missing or ambiguous ones: ≤ 3 questions, each a tap or single value ("Portland, OR / ME").
   - **R3** Every field and toggle (§3.3) is editable without chat.
   - **R4** v0 shape: round trip or one-way, one destination, one stay, 1–21 nights, 1–6 travelers, economy default; else "not supported yet".
3. **Search.**
   - **R5** Show stages and counts ("142 flights checked"); name a failed source and continue.
   - **R6** Collect §5 fields; drop offers failing any §3 check or toggle.
4. **Plans.**
   - **R7** Up to 3 plans per §4, shown in the tables in R14; never a raw results list or a dropped offer. Each shows: party and per-person total with breakdown (bags `known` / `estimated`); flight times, stops, journey time; stay name, area, minutes to anchor, reviews, cancellation policy; warnings; a "why this one" cell with a number.
   - **R8** Nothing passes → name the blocking check and offer ≤ 3 one-tap relaxations, each with plan count and starting price.
   - **R9** Collapsed "How we picked": offers checked per type, dropped per check, rules used.
5. **Itinerary detail.**
   - **R10** Day by day: leave-home time (first departure − 2 h domestic / 3 h international − ground time), flights, layovers, transfer time, check-in/out, "free day near <anchor>", return.
6. **Refine one part.**
   - **R11** "Change flight" / "Change stay" swaps in the flight or stay of another shown plan (no options outside the ≤ 3 plans), each with its price difference; picking one updates the total and leaves the other part unchanged.
7. **Hand-off.**
   - **R12** One "Book on <provider>" link per part (new tab) plus a checklist (book the flight first; confirm the final price there). `cached` / `estimate` prices link to the provider's search for those dates, labeled so.
   - **R13** Each plan says its two parts are booked separately, each with its own provider. No "package" or "bundle" concept or wording anywhere.
8. **Presentation (all steps).**
   - **R14** Options are always in tables, never written prose. The flight and stay tables show only the parts of the ≤ 3 curated plans; never raw results. Minimum columns:
     - **Plan comparison** (one column per plan): plan name; total for the party; per person; why this one (price and time/minutes vs Cheapest good); flight summary (stops, total journey time); stay (name, minutes to anchor); review score (count); free cancellation (y/n); bags (`known` / `estimated`); warnings; price type and age (a short label such as "Flight seen 3 h ago" is fine here, as long as the full §4 label is in the flight and stay tables).
     - **Flights** (one row per flight, each direction): airline and flight number; depart (time, airport); arrive (time, airport); stops and layover (airport, duration); journey time; bags included or estimated ($); fare for the party; price type and age; "View on <source>".
     - **Stays** (one row per stay): name and type; area and minutes to anchor; review score (count); room and beds; cancellation (deadline); total for the stay incl. taxes and fees; price type and age; "View on <source>".
   - **R15** "View on <source>" opens in a new tab, on the source we got the offer from. **Preferred:** the item's own page (that flight or property). **Acceptable fallback:** the source's search results pre-filled for that item (route, dates, travelers, and flight number or property), labeled "View search on <source>". **Not acceptable:** the source's home page, an empty search, a link to any site that didn't price the item (no "Compare on …" links), or a link carrying an affiliate ID.

## 3. What "good" means

All thresholds are **default assumptions** for v0, held in `good-criteria.json`.

### 3.1 Good flight: top 5 checks

| # | Check | Default |
|---|---|---|
| F1 | Stops | ≤ 1 stop each way |
| F2 | Journey time | Each direction ≤ 1.5 × the fastest offer on that route and date |
| F3 | Safe connections | Each layover ≥ 60 min domestic, ≥ 90 min if it needs immigration/customs or a terminal change; ≤ 5 h; same airport; one ticket. If the source doesn't flag a layover, any connection on a journey that crosses a border counts as international. |
| F4 | Sensible hours | Departs at or after 06:00 and doesn't land between 00:00 and 05:59, local time |
| F5 | Honest price | Base fare incl. taxes known (else drop), plus bags: 1 carry-on each, and 1 checked bag each if the trip is ≥ 7 nights (return date − departure date, not stay nights) or asked. No bag fees from the source (usual for `cached`) → keep, label "Fare excl. bags", add the estimate below, warn. |

**Bag estimate** (per traveler per direction, `estimate`): the carrier's fee from the table in `good-criteria.json`; if absent, carry-on $0 (full-service) / $40 (low-cost), checked bag $40 (flight < 6 h) / $70 (≥ 6 h).

### 3.2 Good stay: top 5 checks

| # | Check | Default |
|---|---|---|
| S1 | Location | ≤ 30 min one-way to the anchor on foot or by public transit (code estimate, labeled) |
| S2 | Reviews | ≥ 8.0/10 **and** ≥ 50 reviews (normalize to /10: 4.0/5 = 8.0) |
| S3 | Fits the party | Sleeps everyone, with ≤ 2 adults per room |
| S4 | Private | Private room with a private bathroom. If the source doesn't state the bathroom type: hotels and aparthotels count as private; hostels, guesthouses and all other types count as unknown and are dropped. |
| S5 | Honest price | Rate × nights + taxes + mandatory fees; fees unknown → keep, label "excl. possible local fees" |

### 3.3 Traveler toggles (each adds a check)

| Applies to | Toggles |
|---|---|
| Flights | Nonstop only · No overnight flights · Depart after / Arrive before [time] · Checked bags |
| Stay | Walkable to [place] (≤ 15 min walk) · Free cancellation only · Separate beds · Must-haves: parking, pets, crib, accessibility, kitchen, A/C, breakfast |
| Trip | Budget [amount] |

Intake infers toggles from the text ("hate red-eyes" → No overnight flights; "with my dog" → pets), marked `inferred` and switchable off.

**Overnight fallback:** if no flight passes an *inferred* No overnight flights, ignore that toggle for this route and show the plans with the note "No daytime flights on this route; showing overnight options". A toggle the traveler set themselves stays hard and leads to the R8 relaxations.

## 4. Picking and presenting plans

**Stay dates:** a stay runs from the local date the outbound flight lands to the local date the return flight leaves, so an overnight flight never pays for an unused night. The brief keeps the trip dates as typed (e.g. "Oct 4 – 11 · 7 nights"); the plan and stay table show the stay's own nights.

**Total trip cost** = flights incl. bags (known or estimated) + stay incl. taxes and fees. Transfers, food and activities are excluded, and the plan says so.

**Named plans** (a plan is one good round-trip flight + one good stay):

| Plan | Rule | Shown only if |
|---|---|---|
| **Cheapest good** | Lowest total trip cost; ties go to the shorter journey | Any good plan exists |
| **Fastest** | The good flight with the shortest total journey (both ways), with the Cheapest good stay | It saves ≥ 2 h in total |
| **Best located** | The Cheapest good flight, with the good stay closest to the anchor (ties go to the cheaper) | It is ≥ 10 min closer one-way |

- **Cost cap:** alternatives must be ≤ 1.3 × Cheapest good and within budget; if the fastest flight or closest stay breaks the cap, use the best that fits. Never pad to 3.
- **Budget is not a filter:** an over-budget Cheapest good is marked "over your budget by $X". Only Cheapest good can be over budget; Fastest and Best located must fit within it.
- **Why these three:** each alternative changes one part for one reason, so "why this one" is one fact plus a price ("+$300: 6 h less travel"), with no weights to explain or tune. Cheapest good says what it gives up ("1 stop, 1 h 50 min in Amsterdam; 22 min by tram to the old town").

**Price labels** (the architecture's types):

| Type | Label | Rule |
|---|---|---|
| `live_quote` | "Live check on <source>, 12 min ago" | "May have changed" after 60 min (flights) or 6 h (stays) |
| `cached` | "Seen on <source> 6 h ago — not a quote, may have changed" | Drop the offer once past the source's `expires_at` |
| `estimate` | "Itinera estimate — not a live price" | The plan notes that its ranking uses estimates |
| Prototype fixtures | "Sample data, not real prices" | Phase 0 only |

A permanent note says prices and availability aren't guaranteed. "Available", "live price" and "book now at this price" appear only on a `live_quote`. If a live check on the shortlist changes a price, re-run selection and show old → new.

## 5. Data needed per offer

- **Every offer:** `source`, `price_type`, `retrieved_at` (for `cached`: when last seen), `expires_at` (if given), `currency`, `item_url` (the item's own page on the source, if provided), `search_url` (pre-filled search fallback).
- **Flight:** fare incl. taxes per traveler type; carry-on and checked-bag fees (or `missing`); carrier type (full-service / low-cost); single or separate tickets; per segment: carrier, flight number, airports, local times with time zone, duration; per layover: duration, airport change, terminal change, international (immigration/customs; if missing, derived per F3).
- **Stay:** id, name, type, lat/long; review score, scale, count; room type, max occupancy, beds, bathroom (private/shared); nightly rate, taxes, mandatory fees, total; cancellation policy and deadline; amenities; check-in/out times.
- **Derived (our code):** stay-to-anchor minutes, ground times, fastest journey per route, bag estimates.

## 6. Metrics

- **Cost:** model calls, tokens, time per stage; time to first plans (target p50 ≤ 60 s, pending Engineer).
- **Quality:** critic score; ≥ 90% of test briefs get ≥ 1 plan; drops per check; zero shown plans failing a check; share of flights with estimated bags.
- **Friction:** clarifications per run (median 0, max 3); brief edits and refines per run.
- **Value:** rating per plan set (1–5); hand-off click-through (primary) and which plan gets it; price change at hand-off.

## 7. Acceptance criteria

The Engineer supplies fixture offers so every row runs without live data.

| # | Given | When | Then |
|---|---|---|---|
| AC1 | "Lisbon from Seattle, Mar 12–16, 2 adults, hate red-eyes" | Submitted | Places, dates and travelers are `read`; No overnight flights is `inferred`; economy and bags are `default` |
| AC2 | No dates; destination "Portland" | Submitted | One question for dates and one for OR/ME, each a tap or single value; never > 3 questions |
| AC3 | Any field or toggle | Traveler edits it | No chat box is used; the field shows as traveler-set |
| AC4 | 8 travelers, or 2 destinations | Submitted | "Not supported yet" with the v0 limits; no search runs |
| AC5 | A fixture search | It finishes | Every offer has all §5 fields or `missing` |
| AC6 | A 2-stop flight; with Nonstop only on, a 1-stop flight | Plans are built | Both are excluded (F1) |
| AC7 | Fastest offer is 5 h; a 1-stop takes 7 h 45 min | Plans are built | It is excluded (F2) |
| AC8 | Layovers of 45 min (domestic), 75 min (international), 75 min (domestic, terminal change), 5 h 30 min; an airport change; separate tickets; a 65-min domestic same-terminal layover | Plans are built | All are excluded except the 65-min layover (F3). With no source flag, a 75-min connection on a US → Europe journey is excluded |
| AC9 | Departs 05:30; lands 00:20; with No overnight flights on, 22:30 → 06:10 | Plans are built | All are excluded (F4) |
| AC10 | (a) Base fare unknown. (b) $300 per traveler + carry-on $20 per traveler per direction, 2 travelers. (c) `cached` $300 per traveler, no bag data, full-service carrier not in the table, 9 h flights, 8 nights, 2 travelers | Totals are computed | (a) Excluded. (b) $680. (c) Kept as "Fare excl. bags" with estimated bags $280 and a warning; ranked on $880 |
| AC11 | A stay 40 min by transit; with Walkable to old town on, one 20 min walk away | Plans are built | Both are excluded (S1) |
| AC12 | Stays rated 7.9/10 (500 reviews), 9.1/10 (12 reviews), 4.2/5 (300 reviews) | Plans are built | Only the 4.2/5 stay can appear (S2) |
| AC13 | 3 adults, a room for 2; a shared bathroom | Plans are built | Both are excluded (S3, S4) |
| AC14 | (a) $150/night × 4 + $90 taxes + $25/night resort fee. (b) Fees unknown | Totals are computed | (a) $790. (b) Kept, labeled "excl. possible local fees" |
| AC15 | Flights F1 $600 / 14 h, F2 $700 / 9 h, F3 $900 / 8 h; stays L1 $800 / 25 min, L2 $950 / 8 min | Selection runs | Cheapest good F1+L1 $1,400; Fastest F3+L1 $1,700; Best located F1+L2 $1,550 |
| AC16 | AC15 with budget $1,600 | Selection runs | Fastest F2+L1 $1,500; Best located F1+L2 |
| AC17 | The fastest flight saves 1 h; no stay ≥ 10 min closer | Selection runs | Only Cheapest good is shown |
| AC18 | Any run | Plans are shown | ≤ 3 plans in the comparison table; no raw results list; each has the R7 contents and a "why this one" cell with a number |
| AC19 | `live_quote` 90 min old; `cached` seen 6 h ago; `cached` past `expires_at`; `estimate` | Shown | Labels match §4; "may have changed" on the first two; the third is dropped; no banned words |
| AC20 | A live check raises the Cheapest good flight by $150, so another plan becomes cheaper | The check finishes | Selection re-runs; old → new is shown |
| AC21 | Any plan | Shown and hand-off opened | One link per part; the plan says each part is booked separately; no "package" or "bundle" wording anywhere |
| AC22 | Every flight fails Nonstop only | Plans are built | The blocking check is named; ≤ 3 relaxations with plan count and starting price |
| AC23 | Any run | "How we picked" is opened | Counts per type and offers dropped per check are shown |
| AC24 | The live-check source fails | Search runs | The source is named; plans are built from fares labeled `cached` |
| AC25 | International departure 10:00, 45 min to the airport | Itinerary is opened | Leave home at 06:15 |
| AC26 | A plan | "Change stay", pick another | Only stays from the other shown plans are offered, as stay-table rows with price differences; flight unchanged; total updated |
| AC27 | A plan with `cached` prices | "Book" is opened | Two provider links in new tabs, labeled as searches; checklist lists the flight first |
| AC28 | No flight on the route passes No overnight flights: (a) toggle `inferred`; (b) toggle set by the traveler | Plans are built | (a) Plans with overnight flights are shown with the note "No daytime flights on this route; showing overnight options". (b) No plans; the R8 relaxations are shown |
| AC29 | Any run with plans | Plans, flights and stays are shown | Each appears in its R14 table with every minimum column; no option is described only in prose |
| AC30 | (a) An offer with `item_url`. (b) One with only `search_url`. (c) One with neither | Its row is shown | (a) "View on <source>" opens the item page in a new tab. (b) "View search on <source>" opens the pre-filled search. (c) The offer is excluded, and the "How we picked" panel counts it under a "no link" reason |
| AC31 | Any shown flight or stay row | Its links are inspected | Every link goes to the source that priced that item; none is a "Compare on …" link to another site; none carries an affiliate ID |
| AC32 | Outbound departs Oct 4 and lands Oct 5 local; return leaves Oct 11 | Stays are searched and priced | Check-in Oct 5, check-out Oct 11 (6 nights); the itinerary and stay table say 6 nights |
| AC33 | Stays with no bathroom data: a hotel, an aparthotel, a hostel, a guesthouse | Plans are built | The hotel and aparthotel can appear (S4); the hostel and guesthouse are dropped and counted under the bathroom check |
| AC34 | "Lisbon from Seattle, Mar 12–16, 2 adults, premium economy" | Submitted | Cabin reads premium economy (`read`), and searches use it; without a cabin in the text, economy is `default` |

## 8. Out of scope (v0)

- Booking and payments (hand-off only); multi-city, more than one stay, > 6 travelers, > 21 nights; rental cars, trains, buses.
- Packages of any kind (decision #21).
- Activities and restaurants; alerts, saved trips, accounts, sharing, loyalty, visa/insurance advice.
- Affiliate links and the Stay22 fallback (decisions #20, #22); "Compare on …" links (#26).
- Public access and its limits: Kamal is the only user for now (#24).
- Weighted comfort scoring; airline reliability, fare flexibility and airport convenience scores.
- RL (decision #3). Visuals (Designer); providers and architecture (Engineer).

## 9. Open questions

| # | Question | For | PM recommendation |
|---|---|---|---|
| Q1 | ~~Data sources and platform~~ | Kamal | Resolved at gate #1 (decisions #18–#22) |
| Q2 | Does LiteAPI give mandatory fees, review counts and bathroom type? | Engineer | Bathroom type: often missing (live test dropped 79 of 80 stays); resolved by the S4 default (decision #39). Missing fees → "excl. possible local fees" |
| Q3 | ~~Accept the §3 thresholds, the 1.3× cap and the 2 h / 10 min margins as v0 defaults?~~ | Kamal | Resolved: spec approved at gate #1 (#27) |
| Q4 | ~~Activities in the itinerary?~~ | Kamal | Resolved: later (spec approved at gate #1, #27) |
| Q5 | Which v0 sources give per-item links (`item_url`) and which only pre-filled search? E.g. Aviasales links are fetched only on click and expire after 15 min (architecture §3.1). | Engineer | Use `item_url` where given, `search_url` otherwise; fetch on click where the source requires it. If a source gives neither, its offers can't be shown (AC30c). |
