# Spec: Plan a trip (v0)

_Owner: PM. Status: approved at gate #1 (decision #27); revised 2026-11-15 for decisions #18–#26 and the Phase 0 review (F3, F4, stay dates); 2026-11-18 for S4 bathroom default and cabin class (decision #39); 2026-11-19 for **Loop 1** (more distinct plans, hotel class, nothing silently dropped: R16–R21, AC35–AC46; decision #42); 2026-11-19 for **Loop 2** (soft "if possible" wishes, R8 dead end, R20 suffix: R22–R24, AC44d, AC47–AC54; review `docs/reviews/loop-1-pm.md`); 2026-11-19 for **Loop 4** (stay wishes the source can't confirm, rooms for bigger parties, times and budget forms from the text, honest F3 reasons, stay address, $0 bags: R25–R29, AC55–AC64) and **Loop 5** (what differs between plans, the no-plan page shows what we found, plain price labels, estimates marked, the edited trip re-read by the intake: R30–R34, AC65–AC74; design `docs/design/loops-4-5.md`); 2026-11-19 for **Loop 6** (Home sample, R35, AC75–AC77), the **Loop 5 P0 plan table** (R36, AC78–AC80; decision #51), **Loop 6b** (R37–R39, AC81–AC83), **Loop 6 UI** (Book panel, why line, phone flight summary, refundable rate: R40–R43, AC84–AC90) and **Loop 7** (multi-city phase 1, backend, plus the city-and-month fix, an F2 relaxation and copy fixes: R44–R53, AC91–AC104; decision #52) **Loop 8** (multi-city screens: R54–R59, AC105–AC111; design `docs/design/multi-city.md`) the **round 3–4 P0s** (date panel, walkable, flight timeline: R60–R62, AC112–AC129, AC126b; decisions #55, #56, #57) and **Loop 10** (AI interpretation: R63–R68, AC130–AC140; decision #57). Data sources, price types and build plan: `docs/architecture/v0-architecture.md`. Design: v3 Studio (decision #17)._

## Summary

- **What we're building:** the traveler types their trip in one box (no chat). Itinera reads it into an editable trip brief, asks at most 3 quick questions, searches flights and stays, and shows **at most 3 complete plans** (flight + stay). The traveler can swap one part, then books each part with the provider. No payments.
- **What "good" means:** a flight passes 5 checks: ≤ 1 stop; journey ≤ 1.5 × the route's fastest; connections 60 min–5 h (90 min minimum if international or changing terminals); departs at or after 06:00 and doesn't land between midnight and 06:00; known fare with bags added (estimated if missing). A stay passes 5 checks: ≤ 30 min from where the traveler wants to be; reviews ≥ 8.0/10 from ≥ 50; fits the party; private bathroom; total incl. taxes and fees.
- **The traveler's own preferences** (e.g. "Nonstop only", "No overnight flights", "Walkable to the old town", "Free cancellation only") are one-tap toggles that add checks. No scores or weights.
- **How plans are picked:** among good options, **Cheapest good** = lowest total trip cost. Up to two alternatives, each changing one part for one reason: **Fastest** (much shorter journey), **Best located** (stay much closer) and, from Loop 1, **More comfort** (a higher-class or better-rated stay, using budget headroom). Fastest and Best located must cost ≤ 30% more; all must stay within the budget.
- **Loop 1 (2026-11-19):** a normal trip should show up to 3 distinct plans when the data allows; fewer → one plain line says why. Hotel class ("luxury", "4-star", "cheap") is read from the text; any wish we can't check ("boutique") is shown as a note, never silently dropped. Needs Kamal: extending decision #8 (§9 Q7).
- **Loop 2 (2026-11-19):** a wish said softly ("nonstop if possible", "ideally 4-star") is a preference. It filters when the data allows. When no option passes it, it is set aside with a note and never blocks the search. When nothing passes, R8 never leaves the traveler at a dead end: it can offer flight-threshold and two-change relaxations, or one plain line saying why nothing fits. Needs the PL's OK: §9 Q8.
- **Loop 4 (backend, intake, curation):** live stays never come back with amenities or bed setup, so today "with our dog", "breakfast" or "twin beds" drops every live stay and blames the hotels ("missing a must-have"). Loop 4 reads what LiteAPI already says (breakfast from the rate's board type, twin beds from the room name) and treats the rest as "not confirmed", with a one-tap way to include those stays. Parties of 3–6 adults get enough rooms. Departure and arrival times, "per person" and "per night" budgets are read from the text instead of being dropped or misread. How we picked says why connections fail. Needs the PL's OK: §9 Q9.
- **Loop 5 (UI):** the comparison says what each alternative changes and quiets what's the same; the no-plan page shows the flights that passed or came closest; price labels use plain words; every estimate says so; an edited trip is re-read by the same reader that read it first. Needs the PL's OK: §9 Q10.
- **Loop 5 P0 (decision #51):** the plan table reads top to bottom: total, why, flight, bags, stay, …, prices checked, then "See this plan" at the foot of each column (R36).
- **Loop 6b (in build):** say why the stay is shorter than the trip, never show a bare "0" while searching, name a stay window that failed (R37–R39).
- **Loop 6 (UI):** the Book panel says what happens and what we saw; the plan page repeats why it exists; phones get a one-line flight summary; a non-refundable plan says when the same hotel is refundable and for how much (R40–R43). No new call.
- **Loop 7 (backend, multi-city phase 1, decision #52):** 2 cities in order with nights each; how to travel between them is asked unless the text says it; one one-way flight search per leg and a stay search per city; the Lowest price plan per part. Behind a switch that stays off until the Loop 8 UI, so no cost and no visible change yet. Also fixes "Seattle to Lisbon March 3-10" being refused as 2 destinations (P0) and adds a one-tap "Allow journeys up to 2× the fastest" (live T3). Needs Kamal: trains (§9 Q13).
- **P0s, rounds 3–4 (decisions #55, #56):** one date panel with weeks across the rough window and a single range calendar (R60); "walkable" is read as a hard wish and measured only on foot (R61); the Plan page flight table becomes a timeline of departures, connections, layovers and arrivals (R62).
- **Loop 10 (backend, decision #57 "let the AI interpret"):** the one Claude intake call sets per-trip values from the traveler's words: walk limit, distance to the area, the area itself (from a list with real coordinates), stops, journey length, layover length, any-hour flights, review score, dates, hotel class, softness, times and bags. Each is shown on its chip with the words it came from, and can be edited. Config numbers become defaults, and the keyword reader is the fallback only. Facts, labels, cost caps and the minimum connection time stay hard. Same single call, about $0.0001 more per reading.
- **Loop 8 (UI, multi-city phase 2):** 2-city screens for Check your trip, Searching, Plans, the plan page and Book (`docs/design/multi-city.md` §B); then the switch goes on with a live check (R54–R59).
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
     - **Stays** (one row per stay): name and type; hotel class (R21, Loop 1); area and minutes to anchor; review score (count); room and beds; cancellation (deadline); total for the stay incl. taxes and fees; price type and age; "View on <source>".
   - **R15** "View on <source>" opens in a new tab, on the source we got the offer from. **Preferred:** the item's own page (that flight or property). **Acceptable fallback:** the source's search results pre-filled for that item (route, dates, travelers, and flight number or property), labeled "View search on <source>". **Not acceptable:** the source's home page, an empty search, a link to any site that didn't price the item (no "Compare on …" links), or a link carrying an affiliate ID.

### 2.1 Loop 1 additions (2026-11-19)

Why: Kamal's first live use (run 63ea8dd6, T1 in `agents/improvement-loop.md`) priced 71 flights and 158 stays but showed one plan, with no visible reason, and dropped "luxury" without a word. Walkable was on, so the cheapest stay was already close (no Best located), and no flight was 2 h faster (no Fastest); $1,405 of the $4,000 budget went unused.

- **R16 (Loop 1) Hotel class from the text.** Intake reads a hotel-class wish into the brief:
  - "N-star" / "N★" / "N star or better" → toggle **Hotel class N★ or more**, `read`.
  - "luxury", "upscale", "high-end", "fancy" → **Hotel class 4★ or more**, `inferred` (one tap to 5★; §9 Q6).
  - "cheap", "budget", "basic" (about the stay) → stay class **budget**, `read`: no class check, and no More comfort plan (R18).
  - Nothing said → no class check, `default`. The chip is editable: Any, 2★–5★, Budget. Typos the model can read ("Hatel") count.
- **R17 (Loop 1) Nothing silently dropped.** Any wish in the text that the brief has no field or toggle for (e.g. "boutique", "quiet", "rooftop pool", "sea view", "near the beach") appears in the brief as a note, quoted as written: `We can't check "boutique" yet, so the plans don't take it into account.` At most 3 notes, then "and N more". No search or check changes because of them.
- **R18 (Loop 1) More comfort plan.** The Cheapest good flight with the best good stay that fits the cap (§4). "Best" = most stars, then highest review score (/10), then cheaper; ordered, not weighted. Shown only if that stay has more stars than the Cheapest good stay, or the same stars and a review score ≥ 0.5 higher. Its "why this one" cell: "+$900: 5★, 9.0/10 vs 4★, 8.6/10".
- **R19 (Loop 1) Which plans show.** Cheapest good, then at most 2 alternatives that qualify, taken in this order: Fastest, Best located, More comfort. If the brief has a hotel-class toggle (R16, not budget), More comfort goes first. Two plans are never the same flight + stay: a duplicate is shown once, under the earlier name, and the next type in the order may take the slot. Never pad to 3.
- **R20 (Loop 1) Why fewer than 3.** When fewer than 3 plans show, one plain line directly under the plan comparison heading names every type that isn't shown and why, e.g. "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer within your budget." Reasons, one phrase each: Fastest "no flight is 2 h faster" (+ "within your budget" when the cap blocked it); Best located "no stay is 10 min closer to <anchor>" (+ the cap, **only when the cap blocked it**, Loop 2); More comfort "no higher-class or better-rated stay fits your budget" (or "… for up to 30% more"), "you asked for a budget stay", or "no stay lists its hotel class". This line replaces the separate per-type notes. It doesn't apply when no plan exists (R8 does).
  - **Loop 2 wording (Designer D-2, PM-confirmed with one change):** the Best located phrase always names the place ("10 min closer to Chiado"). A cap phrase is added to Fastest or Best located **only when the cap blocked it**, meaning a flight 2 h faster or a stay 10 min closer exists but costs more than the cap. With a budget as the cap, say "within your budget". With 1.3× as the cap, say "for under $X", where X = 1.3 × Lowest price rounded down to $5 (T1: $3,415). The cap is the tighter of the two. More comfort with no budget: "no higher-class or better-rated stay for under $X". "for up to 30% more" is no longer used. When nothing qualifies at any price, there is no cap phrase. T1 reads "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer to Chiado."
- **R21 (Loop 1) Hotel class shown honestly.** Stay class = the source's own star rating (LiteAPI `stars` on `/data/hotels`, already in the response, no new call); 0 or absent → `missing`. Shown in the Plan comparison and Stays tables as "4★ (as listed on LiteAPI)" or "Class not listed". Itinera never estimates a class. Stars are not reviews: S2 still uses the review score.

### 2.2 Loop 2 additions (2026-11-19)

Why: on rev 00014, T3 ("Boston to Osaka in April, 2 adults and a 9 year old, 10 nights, nonstop if possible") got 0 plans. The intake read "nonstop if possible" as a hard Nonstop only. Ignav returned 1 flight (1 stop, a 5 h 25 min connection in Seoul, leaves KIX at 02:15). The page said "Nonstop only ruled out every flight" and offered nothing to tap. Evidence: `docs/reviews/loop-1-pm.md`.

- **R22 (Loop 2) Soft wishes fall back.** A toggle (§3.3, including Hotel class) said with soft wording is a **soft** toggle. Soft wording: "if possible", "ideally", "prefer" / "preferably" / "we'd prefer", "would be nice", "if we can", "nice to have", in the same phrase as the wish ("nonstop if possible", "ideally a 4-star hotel", "would be nice to have free cancellation").
  - In the brief: the toggle is on and marked `read` (the traveler said it), with `strength: soft`. The chip reads "<Toggle> if possible", e.g. "Nonstop if possible". *Inferred* toggles are also soft (existing rule). The chip menu offers the hard, soft and off options ("Nonstop only" · "Nonstop if possible" · "Any number of stops", Designer §B3). The traveler's pick there is kept as chosen: picking a hard option makes the toggle hard. Wording like "only", "must", "need" or no qualifier stays hard.
  - Checking: a soft toggle filters like any toggle while at least one offer of its kind passes. If no flight (or no stay) passes, set soft toggles of that kind aside, the fewest needed: first each one alone, in §3.3 table order (the first that gives a passing offer wins), then all of that kind together. Set-aside toggles stay aside for this run, including the live-check re-pick. This generalizes the overnight and hotel-class fallbacks (§3.3).
  - Each set-aside toggle gets one note above the plans and one line in How we picked. Copy follows the Designer's pattern "No <wish> <scope>; showing <what instead>." (`docs/design/loop-2.md` §B3):
    - Nonstop: "No nonstop flights on this route for your dates; showing flights with 1 stop."
    - Overnight and Hotel class: the existing §3.3 notes.
    - Walkable: "No stays within a 15 min walk of <anchor> for your dates; showing stays up to 30 min away."
    - Free cancellation: "No free-cancellation stays for your dates; showing non-refundable stays too."
    - Any other toggle: "No <flights | stays> with <toggle> for your dates; showing ones without it."
    - How we picked: "<Toggle> if possible was relaxed: …". On Searching, the Flights or Stays row repeats it briefly ("No nonstop flights; looking at 1 stop.").
  - If nothing passes even with every soft toggle of that kind set aside, they stay aside (notes shown) and R8 runs on the hard checks (R23).
  - Not soft in v0: cabin, dates, travelers, places and budget (budget is not a filter, §4). "Prefer" with no matching toggle ("prefer a window seat") is an R17 note.
- **R23 (Loop 2) R8 never names a soft wish, and never dead-ends silently.** The blocking check is chosen only from checks that are still on, so a set-aside soft toggle is never "the" blocker. When no relaxation (single or pair, R24) gives a plan, R8 shows one line in place of the relaxation table: "No one-tap change finds a plan. The <N> flight(s) we found fail: <check short names, each with its count>. Try other dates or a nearby airport." (Stays: the same with "place(s) to stay".) No new search is run from this line.
- **R24 (Loop 2) Flight-threshold and two-change relaxations** (needs the PL's OK, §9 Q8). Two new R8 relaxations in `good-criteria.json`: **"Allow connections up to 6 h"** (F3 max 300 → 360 min) and **"Allow flights at any hour"** (F4 off). Defaults are unchanged. If no single relaxation for the blocking kind gives a plan, try pairs of that kind's relaxations. Offer up to 3 pairs that give plans, fewest changes first, then the most plans, then the lowest price. Each pair is one row, e.g. "Allow connections up to 6 h and flights at any hour", with its plan count and starting price. A plan built with a relaxed F3 or F4 says so in Good to know ("5 h 25 min connection in Seoul", "Leaves Osaka at 02:15"), and the applied note reads "Showing plans with connections up to 6 h and flights at any hour · Undo".

### 2.3 Loop 4 additions (2026-11-19): backend, intake, curation

Why, from the rev 00014 live data (`t1`–`t3` runs) and the code:
- Every live LiteAPI stay has `amenities: []` and `separate_beds: false` (`lib/providers/liteapi.ts`). Replaying T3's 59 live stays with "with our dog" gives 0 plans: all 59 fail "Your must-haves", the page says they are "missing a must-have" (we don't know that), there's no relaxation, and the R23 line tells the traveler to "try a nearby airport". "twin beds, breakfast" does the same. Yet LiteAPI's rates already carry `boardType` ("RO", "BB") and room names like "Standard Twin Room".
- LiteAPI is asked for one room for the whole party, and S3 allows ≤ 2 adults a room, so any party of 3–6 adults (inside the v0 limits, R4) gets 0 live stays.
- The keyword parser drops "leave after 10am, back by 6pm" and "two rooms" without a word, reads "max $300 a night" as a $300 trip budget, and reads "a kitchen would be nice" as a hard must-have. The Claude reading has no field for departure or arrival times.
- T1: 21 of 43 flights fail F3 only because Ignav marks mixed carriers (we treat as "may be separate tickets"), but How we picked calls all F3 drops "risky connection (too short, over 5 h …)". 7 of them have connections that are fine.
- Every live stay's area is the city name ("Lisbon", "Osaka"), though `/data/hotels` gives a street address.

- **R25 (Loop 4) Stay wishes the source can't confirm.**
  - Each stay wish (each must-have, and Separate beds) is **yes**, **no** or **not stated** for each stay, from what the source says. LiteAPI, with no new call:
    - Breakfast: the rate's board type. BB, HB, FB, AI (or a board name with "breakfast") = yes. RO / "Room only" = no. Anything else = not stated.
    - Separate beds: the room name. "Twin", "2 beds", "two beds", "2 single", "2 double", "two double" = yes. "Double", "King" or "Queen" with no twin/two-beds word = no. Both ("Double or Twin") or neither = not stated.
    - Parking, pets, crib, accessibility, kitchen, A/C: not stated (until §9 Q12).
    - Sample fixtures keep their own yes/no data.
  - The check is as strict as today: a stay passes a wish only on **yes**. How we picked counts the two causes on separate lines: "Stays: no <wish>" (no) and "Stays: LiteAPI doesn't say if they have <wish>" (not stated).
  - **New R8 relaxation** (§9 Q9) "Include stays that don't say if they have <wish>": not stated passes, no still fails. It is offered (with plan count and price) whenever not-stated stays would give a plan. "Don't require <wish>" (turns the wish off) is added for must-haves too, so "Any bed setup" has a must-have twin.
  - **Soft and inferred wishes (R22):** the fallback first lets not-stated stays in, and only then sets the wish aside. Set-aside notes keep the R22 pattern. The new first step's note: "No stay confirms <wish> for your dates; showing stays that don't say."
  - **A plan with a not-stated wish says so:** Good to know "<Wish> not confirmed: ask the hotel", and the Book checklist adds "Ask <stay name> about <wish> before you book."
  - **R23 line for stays:** ends "Try other dates or change a stay wish." The airport advice is for flights only.
  - **Intake:** must-haves follow R22 soft wording, per item ("a kitchen would be nice" → kitchen, soft; "we need parking" → parking, hard). Inferred must-haves ("with our dog" → pets) are soft, as today in the keyword parser. The Claude reading gets the same per-item strength.
- **R26 (Loop 4) Enough rooms for the party.**
  - The stay search asks for **rooms = ceil(adults ÷ 2)** in the same LiteAPI rates call (one occupancy per room). Children are spread so that no room has more than its share. A stay's price is the total for all rooms.
  - The room shows as "2 rooms · <room name>" in the Stays table and the plan. S3 is unchanged.
  - A hotel that returns no offer for the full set of rooms is not shown. Itinera never multiplies one room's price.
  - "two rooms" / "separate rooms" for a party that fits one room is an R17 note (not supported yet), never silently dropped.
- **R27 (Loop 4) Times and budget forms from the text** (both readers: keyword parser and Claude reading):
  - "leave after 10am", "depart after 9", "no flights before 8am" → **Depart after 10:00 / 09:00 / 08:00**, `read`.
  - "arrive before 6pm", "land by 8pm", "back by 6pm" → **Arrive before 18:00 / 20:00 / 18:00**, `read`.
  - Soft wording makes either one soft (R22).
  - The chip names what is checked: "Depart after 10 am (both flights)", "Arrive before 6 pm (both flights)". The toggle applies to both directions today (§3.3).
  - "no early flights" / "not too early" → Depart after 08:00, `inferred`. This is a PM assumption, like "hate red-eyes" (§3.3).
  - Budget:
    - "$X per person" / "each" / "pp" → budget = X × travelers, marked `inferred`, with a note: `We read "$1,500 per person" as $3,000 for 2.`
    - "$X a night" / "per night" / "nightly" → no trip budget. Instead an R17 note quoting it: `We can't check "$300 a night" yet, so the plans don't take it into account.`
- **R28 (Loop 4) Honest connection reasons.**
  - How we picked splits the F3 line into its causes, counting each flight once, under the first cause in this order:
    1. "may be separate tickets (mixed airlines)": ticketing not stated
    2. "airport change"
    3. "connection too short"
    4. "connection over 5 h"
  - Example: "Flights: risky connection: 21 may be separate tickets (mixed airlines), 24 over 5 h, 10 too short". Checks and relaxations are unchanged. The F3 total still equals the sum.
- **R29 (Loop 4) Stay area from the source.** Area = the source's district if given, else its street address (LiteAPI `/data/hotels` `address`, already in the response), else "Address not listed". It is never the city name alone.
- **Files likely touched (for the PL's overlap check):**
  - `lib/providers/liteapi.ts`: board type, room name, occupancies, address
  - `src/curation/normalize.js`, `src/curation/checks.js`: wish states, F3 cause
  - `src/curation/engine.js`: the new relaxation, soft fallback order, dropped causes
  - `config/good-criteria.json`: relaxations
  - `src/intake/parse.js`, `lib/intake/schema.ts`, `lib/intake/index.ts`: times, budget forms, per-item must-have strength. **These overlap with Loop 3's PM-3 and PM-4.**
  - `src/curation/present.js`: only `planWarnings` (the "not confirmed" line), `deadEndLine`, `bookRows` (the checklist line)
  - `src/ui/app.js`: only `chipsHtml` and the chip-menu table, for the Depart after / Arrive before chips
  - `fixtures/*.json`, `tests/loop4.test.js`, `tests/phase1/loop4.test.ts`, `tests/recorded/`

### 2.4 Loop 5 additions (2026-11-19): UI

Why: the Designer's review (`docs/design/loops-4-5.md`, L4-D2 … D11) plus two PM findings:
- **Editing the trip text throws away the Claude reading.** Live mode reads the first text through the intake (`/api/trips`). But every edit on Check your trip re-reads with the keyword parser only (`rereadKeepingSet` in `src/ui/app.js`), so wishes only Claude caught (R17 notes, lower-case places, "for two") vanish after one edit.
- **PM-5 re-check:** the cursor fix holds (below), but each re-read replaces the text box, so Cmd/Ctrl+Z history is lost.

- **R30 (Loop 5) Show what differs** (Designer L4-D2, exact copy there).
  - Each alternative's column header says what it changes against Lowest price: "Other flight, same stay" · "Same flight, other stay" · "Other flight and stay".
  - Details cells for a part that equals Lowest price's read "Same flight" / "Same stay" / "Same" in ash, announced as "Same as Lowest price". This covers the Flight, Stay, Hotel class, Reviews, Free cancellation and Bags rows.
  - Total, Why this one, Prices checked, Per person and Good to know are always shown in full. _(R36, Loop 5 P0: Per person moves into the Total's sub line.)_
  - Fastest's why reads "… less travel, both ways combined".
- **R31 (Loop 5) The no-plan page shows what we found** (Designer L4-D4; closes the P1 "show passing flights when there's no plan").
  - Placement: after the R8 rows or the R23 line.
  - When stays block and flights passed: "Flights that passed", the cheapest 3.
  - When flights block: "Closest flights", the 3 with the fewest failed checks, then the cheapest, each with "Misses: <check names>".
  - Columns: Flight, Out, Back, (Misses), Fare for N with its price label, and "View on <source>" (never "Book").
  - Footer: "Cheapest 3 of N shown." / "Closest 3 of N shown."
  - Hidden when no flight was found. A "Stays that passed" mirror is out of scope (§8).
- **R32 (Loop 5) Price labels in plain words** (Designer L4-D5).
  - Comparison row "Prices checked": "Flight: seen 3 h ago" / "checked live 12 min ago" (+ " · may have changed" when stale) / "our estimate", and the same for Stay.
  - Sample mode: "Sample data", sub "As if: …".
  - A key line under the comparison, only for the types on the page.
  - "Live check on X" becomes "Checked live on X, 12 min ago" everywhere.
  - §4 still holds: no "available" or "live price" on anything but a `live_quote`.
- **R33 (Loop 5) Estimates say so** (Designer L4-D7, D9, D10, D11).
  - Walk and transit minutes read "about 4 min walk to Chiado", and "our estimate" in the Stay table. How we pick gets the "Time to your place" row.
  - Bags estimated at $0 (carry-on only on a full-service carrier, no checked bag assumed, §3.1) read "Carry-on only, $0 (our estimate)", with no "Fare excl. bags" warning.
  - Bags estimated above $0 keep "Fare excl. bags".
  - The fare cell drops a "Fare $X" sub-line equal to its main amount.
  - "Free day near …" is singular for one day.
- **R34 (Loop 5) The edited trip is read by the same reader** (needs the PL's OK, §9 Q10).
  - While the traveler types on Check your trip, chips still update by keywords (free, as today).
  - When the search starts (Find plans, or the last answer), if the text changed since the last backend read, the brief is read once more through the backend (`BACKEND.read`: the intake in live mode, keywords in sample mode). Fields and toggles set by hand are then re-applied, as today.
  - The keyword re-read must not replace the text box. The cursor, selection, Cmd/Ctrl+Z history and the focus of any other control the traveler moved to are kept.
- **Files likely touched:**
  - `src/curation/present.js`: `comparisonTable`, `shortFreshness`, the fare cell, `journeyRows`, new `nearFlightsTable` (or a new pure module). **The one shared function with Loop 4 is `planWarnings`:** Loop 4 adds the "not confirmed" line, Loop 5 drops "Fare excl. bags" at $0.
  - `src/curation/labels.js`
  - `src/ui/app.js`: comparison render, the no-plan branch, the key line, the How we pick row, the trip-screen re-read. Not `chipsHtml`.
  - `src/ui/styles.css`, `src/ui/template.html`
  - `scripts/check_prototype.py`
  - `tests/loop5.test.js`
  - `failName` is already exported from `src/curation/checks.js`, so `engine.js` needs no change.
  - **These overlap with Loop 3** (D-3, D-4, D-5, D-25 in the same UI files and comparison table): start Loop 5 after Loop 3 merges.

### 2.5 Loop 6 additions (2026-11-19)

Why: live demo, rev 00016 (found by the PL). The Home sample sentence ("From Seattle, a week in Lisbon in early October with my wife…") is typed into the box's real value. `src/ui/app.js` clears it on focus only while the demo is still typing. Once it has finished, the sample stays as text. A traveler who clicks and types appends their trip to the sample, so the trip is read wrong. Cmd+A then Delete also failed to clear it in the PL's test. This breaks R1 (read what the traveler wrote) on the very first screen.

- **R35 (Loop 6) The sample is never the traveler's text.**
  - The sample sentence is shown only as an animated placeholder. It is never part of the box's value.
  - It is never read: no chips, no "Plan it", no brief.
  - The first click, tap, focus or keypress in the box stops the animation and leaves an empty box, whether the animation is mid-way or finished.
  - After that, the box holds only what the traveler types or pastes. Cmd/Ctrl+A then Delete empties it.
  - "Plan it" stays disabled while the box holds only the sample.
  - The example buttons ("Try: …") still fill the box with real text on purpose, as today.
  - With reduced motion, the sample shows as a static placeholder.

### 2.6 Loop 5 P0 addition (2026-11-19): the plan table reads top to bottom (decision #51)

Why: Kamal, after rev 00017: the comparison is mixed up. "See this plan" sits mid-table and the "Price source" row reads like flight details. Design: `docs/design/plan-table-fix.md` (exact rows, copy and mocks). Engineer B builds it first in Loop 5.

- **R36 (Loop 5, P0) One table, one reading order.**
  - Rows, in this order and no others: Total for <n> · Why this one · Flight · Bags · Stay · Hotel class · Reviews · Free cancellation · Good to know · Prices checked. No sub-heads ("Details") and no buttons between rows.
  - "See this plan →" sits in a footer row under its own column: primary on Lowest price, ghost on the others.
  - Per person is no longer a row. It is the Total's sub line ("$623 each"), hidden for a party of 1. An over-budget Lowest price adds "Over your budget by $X" under it. R14's per-person minimum is met by that sub line.
  - "Prices checked" is the last fact row. Its lines name whose price it is: "Flight price: seen 3 h ago" / "Flight price: checked live 12 min ago" (+ " · may have changed") / "Flight price: our estimate", and the same with "Stay price:". Sample mode: "Sample data", sub "As if: flight seen 3 h ago, stay seen 2 h ago". **This amends R32's comparison copy** ("Flight: …" becomes "Flight price: …"). The R32 key line stays right under the table.
  - The words "Price source", "Details", "live check" and "Simulates:" are gone from the Plans page.
  - Plan page: the Flight cell sub leads with the direction ("Out · TP 202 · UA 65"), and the Flight and Stay tables' "Source" header becomes "Price checked".
  - R30's "Same…" cells land only in the Flight, Bags, Stay, Hotel class, Reviews and Free cancellation rows. R30's always-in-full list loses Per person (now inside Total).
- **Files likely touched:** `src/curation/present.js` (`comparisonTable`, `flightBody`), `src/ui/app.js` (`renderPlans`, `cmpCell`, Plan page headers), `src/ui/styles.css`, `tests/presentation.test.js`, `tests/loop1.test.js`, `tests/loop5.test.js`.

### 2.7 Loop 6b (2026-11-19, in build by Engineer A)

Why: three small honesty and flow items moved ahead by the PL so both engineers stay busy. Copy from `docs/design/loops-4-5.md` (L4-D6, L4-D13) unless the PM rule below changes it.

- **R37 (Loop 6b) Say why the stay is shorter than the trip (L4-D6).** When the Lowest price plan's stay has fewer nights than the trip (the stay starts on the landing day, §4 "Stay dates"), one note line on Plans, after the other notes: "You land on Thu Feb 25, so the stay is 2 nights (Feb 25 – 27)." Same number of nights → no line.
- **R38 (Loop 6b) Searching never just says "0" (L4-D13).** When the Flights or Stays step finishes with 0 passed, the row adds one line. **PM rule (honesty):** the Searching screen doesn't yet know whether a one-tap change exists (R23 may follow), so the copy must not promise one: "None passed. Next we'll show why, and any change that would work." (Designer may reword; it must not promise a fix.)
- **R39 (Loop 6b) A failed stay window is named (R5).** A search can price stays for more than one stay window (landing date → return date). When at least one window's stay search fails after the PM-11 retry and at least one other succeeds, the Stays step and How we picked say so, with the dates: "LiteAPI didn't respond for stays Feb 25 – 27, so flights landing that day aren't in any plan." When every window fails, R5 as today (the source is named and the search stops). The run trace keeps the failed window keys (it does today in `details.failed`; this adds the keys).

### 2.8 Loop 6 additions (2026-11-19): UI, book and decide

Why: the Designer's L4-D3, L4-D8 and L4-D12 (`docs/design/loops-4-5.md`), and PM-9 (decision #49, Q11 (b)). Live T1: the Lowest price stay is non-refundable, but the same hotel is refundable for +$50; nothing on the page says so. Start after Loop 5 (with R36) merges: the same files.

- **R40 (Loop 6) The Book panel says what happens (L4-D3).** Exact copy and layout: `docs/design/loops-4-5.md` §L4-D3.
  - Lead: "You book two parts on two sites: the flight first, then the stay. Itinera doesn't take payment or hold a price."
  - A table, one row per part in booking order: Step ("1 · Flight", "2 · Stay") · What · We saw · Link.
  - We saw: the part's price for the party with its age and type, in the R36 words ("Seen 3 h ago · may have changed", "Checked live 12 min ago", "Our estimate, not a live price"). A flight with estimated bags above $0 adds "Includes about $X for bags, paid to the airline".
  - Link: "Book on <source> ↗" only on a `live_quote` with an item page (sub "Opens this flight" / "Opens this stay"). A search link reads "Search on <source> ↗" with the hint "Opens a search for your dates; look for <flight no> at <time>" or "… look for <stay name>". No link (test mode): "No booking link (test mode)", as today. A stay for 2+ rooms (R26) adds its own second sub line under the link: "Choose 2 rooms on the site; the link doesn't set the room count." (N rooms: "Choose 3 rooms…"), on search and item links alike. _(Copy amended 2026-11-19, `docs/design/copy-loop-6-7.md` §C, L7-D3.)_
  - Kept from today, inside the new rows: the R25 line "Ask <stay> about <wish> before you book." (as a sub line of the Stay row's What), the PM-10 line about a child priced at the adult fare when present, and R13 (booked separately, no "package" or "bundle").
  - Note under the table: "Prices on each site can differ from what we saw. Check the flight first; if its price changed a lot, search again here before you book the stay." The sample-mode suffix stays.
  - Phone (≤ 640 px): rows stack (Step as the row head; "What", "We saw", "Link" labels). Each link has a 44 px target.
- **R41 (Loop 6) Why, on the plan page (L4-D8).** Under the R13 line, the plan's "why this one" text, exactly as in the comparison (`whyText`). After a swap ("Your plan") the line is hidden, because it no longer applies.
- **R42 (Loop 6) Phone flight summary (L4-D12).** At ≤ 640 px, above the Flight table, one line per direction: "Out · Wed Feb 24 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m", then "Back · …" (one-way: Out only). The table stays (decision #15). The swipe hint reads "Swipe the table to compare flights →" and shows only when alternatives are open. Above 640 px: no summary lines.
- **R43 (Loop 6) A refundable rate at the same hotel is stated (PM-9, Q11 (b)).**
  - For each plan whose stay is non-refundable: if a **refundable offer at the same hotel** exists, the Free cancellation cell keeps the main "No" and adds the sub "+$X for a refundable rate here, free to cancel until <date>" ("+$X for a refundable rate here" when the deadline is unknown). The Plan page Stay table keeps "Non-refundable" with the same sub. _(Copy amended 2026-11-19, `docs/design/copy-loop-6-7.md` §A, L7-D1; it replaces "No · refundable at this hotel for +$X".)_
  - "Same hotel" = same source and same `hotel_id` (new §5 stay field: LiteAPI `hotel.id`; sample fixtures carry their own), the same stay window and the same number of rooms. A different hotel never counts, however cheap.
  - The refundable offer must pass every check still on for this run (including soft wishes not set aside and R25 wishes). If it fails any, the cell is plain "No" with no sub.
  - X = refundable offer total − plan stay total, in whole dollars, shown only when X > 0.
  - The same fact appears as a sub line in the Plan page Stay table's cancellation cell.
  - **No other change:** no new plan type (PM-7 stays with Kamal), no swap, no change to totals, plan choice (R19), the R20 line, or ranking. With R30, a "Same" Free cancellation cell stays "Same" (the fact shows in the column that owns the stay).
  - Data: LiteAPI already returns both offers in the same rates call (`la-<hotel>-low` and `la-<hotel>-rfn` from `mapLiteapiHotel`). No new call.
- **Files likely touched:**
  - `src/curation/present.js`: `bookRows` → a Book panel view model, the `cancel` cell in `comparisonTable`, `stayRow` cancellation, a small pure `refundableAtSameHotel(plan, staysForWindow)` helper (or in a new module).
  - `src/curation/normalize.js`: carry `hotel_id`.
  - `lib/providers/liteapi.ts`: one line, `hotel_id: hotel.id` in `mapLiteapiHotel` (Engineer A's PM-11 retry is in the same file; additive).
  - `src/ui/app.js`: Book panel render, plan-page why line, phone flight summary, swipe hint. `src/ui/styles.css`, `src/ui/template.html`.
  - No sample-fixture pair (PL, 2026-11-19, agreeing with Engineer B): the tests build their own hotel pair.
  - `scripts/check_prototype.py`, `tests/loop6.test.js`.
  - **Overlap:** Loop 5 and R36 change the same `present.js`, `app.js` and `styles.css` functions. Loop 6 starts on `main` after they merge. Loop 7 touches none of these files except `liteapi.ts` (different function).

### 2.9 Loop 7 additions (2026-11-19): multi-city phase 1, backend (decision #52)

Why: Kamal approved multi-city as the next track, 2 cities first (decision #52, proposal `docs/specs/multi-city-proposal.md`). His rule: "if user did not mention, ask user if he wants to include transportation between cities." Phase 1 is the backend slice: reading, brief, search and the Lowest price plan for a 2-city trip, tested on fixtures and behind a switch that stays off, so nothing changes for the traveler and nothing costs money until the Loop 8 UI ships. Two backend fixes ride along: a P0 intake bug in the same place-reading code, and an F2 relaxation from live T3.

Evidence for the two fixes:
- **"Seattle to Lisbon March 3-10, 2 adults" is refused** (PM probe, 2026-11-19, local). A city followed by a month with no comma ("Lisbon March", "Lisbon Feb", "Osaka April") is read as a second destination ("We read 2 destinations: Lisbon and Lisbon March"), and the trip is "not supported yet". T1–T3 all use a comma, so the test trips never hit it.
- **Live T3 after PM-10 (rev 00018):** Ignav returns 24 itineraries, 0 pass: 15 fail F2 (over 1.5 × the fastest), 9 fail F3 (3 airport changes, 6 over 5 h). R8 offers the F3/F4 pair, but no row lifts F2.

- **R44 (Loop 7, P0) A city followed by a date is one destination.** A month name or abbreviation, weekday, number or date right after a place name is never part of a place. "Seattle to Lisbon March 3-10", "Seattle to Lisbon Feb 24 to Feb 27", "Boston to Osaka April 10-20" each read as one destination with their dates. A real second place ("Lisbon and Rome", "lisbon and rome") is still found (AC4, PM-4), and from R46 a supported one becomes the second city.
- **R45 (Loop 7) A one-tap row for long journeys (F2).** New R8 relaxation in `good-criteria.json`: **"Allow journeys up to 2× the fastest"** (F2 1.5 → 2.0, both directions). The default is unchanged. It joins the R24 flight relaxations: offered alone when it gives a plan, and in pairs with "Allow connections up to 6 h" and "Allow flights at any hour" (pairs only; three changes at once stay out of scope). A plan built with it says so in Good to know, one item per direction over 1.5 × the fastest: "Long journey back: 22 h 40 m (our usual limit is 15 h 10 m)" (2 cities: "Long journey to Lisbon / to Porto / home: …"). The limit is that route's 1.5 × the fastest, rounded down to 5 min (`copy-loop-6-7.md` §B, L7-D2). Applied note: "Showing plans with journeys up to 2× the fastest · Undo". The default threshold itself is not changed here (see §9 Q14). `good-criteria.json`'s `version` is bumped with this change (PL, 2026-11-19: bump at every config change), so runs logged before and after can be told apart.
- **R46 (Loop 7) Two cities, in order, with nights each.**
  - Both readers (keyword parser and the Claude reading, new schema fields) read an ordered list of 2 supported cities: "Lisbon and Porto", "Lisbon then Porto", "Lisbon → Porto", "4 nights in Lisbon and 3 in Porto", "Lisbon (4 nights), Porto (3 nights)". Order = the order in the text. The trip starts and ends at the origin.
  - The brief gets `cities: [{ value, nights, mark }, { … }]` (each with its own default anchor) and `between: [{ mode, mark }]` for the one hop. `destination` stays the first city, so every single-city rule and AC is unchanged. A 1-city brief has no `cities` field.
  - Nights: the trip's nights (dates or "a week") split by the text. A missing split is one question, "How many nights in Lisbon and in Porto?", with up to 4 tap answers that add up to the trip, the even split first ("4 in Lisbon, 3 in Porto" …). Each city gets ≥ 1 night.
  - Stay wishes, hotel class, walkable and must-haves apply to both stays, each measured to its own city's anchor. Flight toggles apply to every flight. Budget is for the whole trip.
- **R47 (Loop 7) Getting between the cities is asked, never assumed (decision #52).**
  - When the text says how: "fly to Porto", "a flight between them" → `mode: flight`, `read`. "train", "bus", "drive", "by car", "rent a car" → `mode: ground`, `read`. "we'll make our own way there" → `mode: self`, `read`.
  - When it doesn't: one question, "How will you get from Lisbon to Porto?", with the helper line "We can add a flight to the plan. We don't search trains or buses yet." and three tap answers, none pre-selected: "Add a flight" (flight) · "Train or bus" (ground) · "I'll arrange it" for 1 traveler / "We'll arrange it" for 2+ (self). The mode value is `ground` everywhere, never `train` (PL decision, 2026-11-19: it covers bus). It counts toward the ≤ 3 questions (R2), asked after where and when. No default: the search can't start until it is answered, and `validateBrief` refuses a 2-city brief with no mode.
  - `ground` and `self` add no flight leg. The plan carries one note naming the change day. self: "You get from Lisbon to Porto on Sun Mar 7 on your own. This plan has no transport that day." ground: "You take a train or bus from Lisbon to Porto on Sun Mar 7. We don't search those yet, so this plan has no transport that day." The wish is never dropped.
  - Copy: `docs/design/multi-city.md` §A (final). The chip copy (Loop 8) is in §A1.
- **R48 (Loop 7) Limits for multi-city phase 1.** 2 cities (3 or more → "Up to 2 cities for now. Plan two of them here, or plan each part as its own trip."); 2–21 nights in total, ≥ 1 per city; 1–6 travelers; round trip home only (a one-way 2-city trip, or ending somewhere else, → "Two-city trips start and end at home for now."). No search runs in either case. A second city we don't support keeps today's note ("We don't have Rome in this prototype yet") and "not supported yet".
- **R49 (Loop 7) Search per flight and per city, behind a switch.**
  - New setting `ITINERA_MULTI_CITY`, default `false`, and `deploy.sh` keeps it `false`. While off, a 2-city trip is "not supported yet" exactly as today (AC4), and `/api/search` refuses a 2-city brief. Turning it on is Loop 8, with the PL's live check.
  - Flights: one one-way search per flight: origin → city 1 on the start date, city 1 → city 2 on the change date (start + city 1 nights, only when `mode: flight`), city 2 → origin on the end date. Stays: one search per city, with the stay window from the landing date of the flight into that city (or the change date for ground/self) to the departure date of the flight out of it (or the change date). §4 "Stay dates" holds per city.
  - **Cost per 2-city search (state it in the build notes, confirm the counts):** Ignav 3 calls (2 for ground/self) instead of 1; LiteAPI 2 calls per stay window (hotel list + rates), ≤ 2 windows per city as today (`ITINERA_STAY_WINDOWS_PER_SEARCH`), so ≤ 8 instead of ≤ 4; Anthropic unchanged (one reading). Every call still goes through the cost guard. With the caps unchanged (Ignav 200 calls/day, LiteAPI 300, 100 searches/day, Anthropic $2/day and $50/month), Ignav's cap stops multi-city at about 66 searches a day, and it fails closed like any cap. The kill switch is unchanged. No cap changes and no new source.
  - Ignav one-way: the code already cites Ignav's one-way docs. The Engineer confirms the endpoint and its fields from the docs and builds against a hand-made stub; no live call in this loop. If Ignav has no one-way search, stop and report (§9 Q15).
  - Sample data: fixture one-way routes for Seattle → Lisbon, Lisbon → Porto and Porto → Seattle, and sample stays for Porto (`places.json` already has Porto).
- **R50 (Loop 7) Checks and the Lowest price plan per part.**
  - Each flight gets F1–F5 on its own (F2 against the fastest on that flight's route and date; the checked-bag rule uses the whole trip's nights). Each stay gets S1–S5 against its own city's anchor.
  - Soft toggles fall back per part: a soft Nonstop is set aside only for the flight with no passing nonstop, and the note names it ("No nonstop flights from Lisbon to Porto for your dates; showing flights with 1 stop.").
  - A plan = one good flight per flight leg + one good stay per city. Lowest price = the lowest total. A stay window is set by its flights, so pick per city: for each inbound flight, that flight plus the cheapest good stay for its window; then add the parts. Keep a shortlist of ≤ 10 per leg. A combination that would leave a city with < 1 night is not a plan.
  - Phase 1 builds Lowest price only. The R20 line reads "Fastest, Best located and More comfort aren't built for two-city trips yet." The counts line names each part: "Flights that passed: 9 of 24 to Lisbon, 4 of 6 to Porto, 11 of 22 home. Stays: 14 of 80 in Lisbon, 9 of 41 in Porto."
  - Every 2-city plan carries, once in the notes: "Priced as 3 one-way flights. One ticket for the whole trip can cost less; we didn't search for one." ("2 one-way flights" when there is no flight between the cities). Total = all flights incl. bags + both stays (§4).
- **R51 (Loop 7) No plan names the part.** R8's blocking check is chosen from the first part with no good option, in trip order: flight to city 1, stay in city 1, flight between, stay in city 2, flight home. The sentence names it: "Nonstop only ruled out every flight from Lisbon to Porto." / "No stay in Porto passed our checks." Relaxation rows are the existing ones, computed for that part; applying one changes the toggle for the whole trip, as toggles are trip-wide (the row says nothing more). The R23 line names the part the same way.
- **R52 (Loop 7) Logged per part.** The run record keeps each flight leg (route, date, calls, looked, passed) and each city's stay windows, so §6 cost per search can be read per part. The single-city run record is unchanged.
- **R53 (Loop 7) Copy fixes from the Loop 4 review** (`docs/design/copy-loop-6-7.md` §D–E; L7-D4 … L7-D7). Strings only; no rule changes.
  - **Wish phrases (L7-D5):** each wish gets three forms in `checks.js` (noun / confirm / if), per §E1's table. They're used in: the R8 row ("Include stays that don't say if they allow pets"), its How we picked count ("Stays: LiteAPI doesn't say if they allow pets"), the blocking line (`T_unstated:<wish>` → "No stay we found confirms pets are allowed."; `T_no:<wish>` → "Every stay we found says no to pets."; 2-city: "No stay we found in Porto confirms …"), and the How we picked let-in line ("No stay confirms a kitchen, so we included stays that don't say."). The AC57 Plans note changes when the PM amends AC57 (it waits for this map).
  - **Separate tickets (L7-D6):** the F3 causes read "may be on separate tickets (mixed airlines)" and "on separate tickets". How we pick's Connections row adds: "Separate tickets: if the first flight is late, the second airline doesn't have to rebook you, so we leave these out."
  - **Child at the adult fare (L7-D7):** Good to know says "Child priced as an adult (may cost less)" / "Children priced as adults (may cost less)". The Book panel Flight row sub says "We priced your child at the adult fare. The airline's child fare may be lower; check on the site." / "We priced your 2 children at the adult fare. The airline's child fares may be lower; check on the site."
  - **Searching zero (L7-D4):** `ZERO_PASSED_TEXT` still promises a fix. It becomes R38's "None passed. Next we'll show why, and any change that would work."
- **Files likely touched:**
  - `src/intake/parse.js` (R44 place guard, R46–R48 cities, nights split, the between question, limits), `lib/intake/schema.ts` and `lib/intake/index.ts` (Claude fields), `lib/validate.ts`.
  - `lib/providers/ignav.ts` (one-way search), `lib/providers/fixtures.ts` and `fixtures/sample-offers.json` (one-way routes, Porto stays), `lib/providers/index.ts`, `lib/settings.ts`, `deploy/deploy.sh` (the switch, off).
  - `lib/orchestrator.ts` (legs and per-city stay windows), `lib/store/types.ts`.
  - `src/curation/engine.js`, `src/curation/pick.js`, `src/curation/normalize.js` (per-part checks, Lowest price per part, per-part soft fallback, R8 part), `config/good-criteria.json` (R45).
  - `src/curation/present.js`: only the new note texts, `deadEndLine` / `blockingSentence` part names and the R53 strings (`ZERO_PASSED_TEXT`, child-fare forms, F3 cause names). `src/curation/checks.js`: the R53 wish phrase map. No table work (Loop 8).
  - `tests/loop7.test.js`, `tests/phase1/loop7.test.ts`, `tests/recorded/ignav-one-way-stub.json`.
  - **Overlap with Loop 6:** `present.js` (different functions: Loop 6 has `bookRows`, `comparisonTable`, `stayRow`; Loop 7 has note texts and `deadEndLine`), `normalize.js` (Loop 6 adds `hotel_id`; additive), `liteapi.ts` is not touched by Loop 7. **Not touched:** `src/ui/app.js`, `styles.css`, `template.html`. The nights and between questions are plain `choice` questions built by `briefQuestions` and answered through `setBriefField` (fields `city_nights` and `between`). The page's answer handler covers only dates, destination and travelers (`app.js`, the `[data-q]` click handler), so wiring them on the page is Loop 8; with the switch off the page never sees a 2-city brief.

### 2.10 Loop 8 additions (2026-11-19): multi-city screens (phase 2, UI)

Why: Loop 7 builds 2-city trips behind `ITINERA_MULTI_CITY` (off). Loop 8 gives them screens and then turns the switch on. Design, exact copy and mocks: `docs/design/multi-city.md` §B (L8-D1 … L8-D5). The look is unchanged and adds no new components. Phase 2 still shows Lowest price only, and every layout takes the Loop 9 alternative columns without change. **Starts after Loop 7 merges and after the date-picker P0 (decision #55)**, on Engineer B's UI track.

- **R54 (Loop 8) Check your trip for two cities (L8-D1).**
  - Chips in this order: route ("Seattle → Lisbon → Porto → Seattle"), one chip per city ("Lisbon · 4 nights, Mar 3 – 7"; "Lisbon · 4 nights" before dates are known; "Lisbon · ? nights" as an outline when nights are unknown), the between chip, dates, one anchor chip per city ("Near Chiado (Lisbon)"), then the rest as today.
  - The between chip appears once the mode is known: "Lisbon → Porto: flight" / "… : train or bus (not searched)" / "… : you arrange it". It is solid when read from the text and an outline when tapped. Tapping it reopens the three answers.
  - Tapping a city chip opens the nights split.
  - Question order: where → when → who → nights split → between, with at most 3 shown (R2). The page wires the `city_nights` and `between` answers (`setBriefField`). The last answer starts the search (loop-1 §3.2), and its labels get " →".
- **R55 (Loop 8) Searching, one row per part (L8-D2).**
  - Title "Finding plans for your Lisbon and Porto week."
  - Rows in trip order: Read your trip · Flight to Lisbon · Places to stay in Lisbon · Flight to Porto · Places to stay in Porto · Flight home · (Live price check) · Build plans. Each row has its route/date or anchor/window sub-line.
  - With no flight between the cities the row stays: "Lisbon to Porto", Checked "—", Passed "Not searched: you arrange it" / "Not searched: train or bus".
  - R38's zero line goes on the part's own row. Rows update on their own; several can pulse at once.
- **R56 (Loop 8) The comparison for two cities (L8-D3).**
  - One table. Row ids in order: `total, why, flight:0, flight:1` (or `between` when there is no flight), `flight:2, bags, stay:0, stay:1, class, reviews, cancel, warnings, prices`. "See this plan →" sits in `tfoot` (R36).
  - Class, reviews and cancellation are two-line cells, each line led by its city in trip order. PM-9's sub sits under its own city's line.
  - Bags sub per flight ("To Lisbon $70 · To Porto $0 · Home $70").
  - Good to know items are led by their part ("Porto stay: pets not confirmed, ask the hotel").
  - Prices checked: one "Flight prices: …" line with the oldest age when every flight has the same type, else one line per flight. Stays work the same way.
  - Plans sub "Each plan is three flights and two stays. Lowest price first." ("two flights" without the between flight).
  - Notes in order: the one-way pricing note (once), the no-transport note when present, then the others. The R37 stay-shorter note is per city.
- **R57 (Loop 8) The plan page for two cities (L8-D4).**
  - Header "Seattle to Lisbon and Porto, Mar 3 – 10" and a meta line with both stays.
  - The Journey includes the change day ("Check out of … Fly TAP 1940 to Porto … Check in at …", or "Get to Porto on your own (not in this plan)").
  - One Flights table with a row group per flight, its sub led by the part ("To Lisbon · UA 1288 · UA 64"). The R42 phone summary has one line per flight.
  - One Stays table with one row per city ("Lisbon · Casa da Graça"); the anchor column is headed "To your place".
  - Price breakdown per part. For self/ground: "Lisbon to Porto: Not included (you arrange it)" / "(train or bus)".
- **R58 (Loop 8) The Book panel for two cities (L8-D5).**
  - 5 numbered rows, or 4 without the between flight: all flights first, then the stays, each group in trip order.
  - Lead: "You book five parts on their own sites: the three flights first, then the two stays. …" ("four parts … the two flights first …").
  - Without the between flight, under the table: "Not booked here: Lisbon to Porto on Sun Mar 7 (you arrange it)." / "(train or bus)".
  - Note: "Prices on each site can differ from what we saw. Book the flights first; if a price changed a lot, search again here before you book the stays."
  - Two parts on the same site stay two rows (R13). At 400 px the rows stack, with `max-height:min(1100px,85vh)`.
- **R59 (Loop 8) Switch on, then a live check.**
  - When the Loop 8 ACs pass on fixtures, the PL deploys with `ITINERA_MULTI_CITY=true` and runs 2-city live checks inside the iteration's 6-search cap. Suggested trips: "From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3–10 2027, me and my wife" and the same with "we'll take the train".
  - Each check needs intake source = claude and a full click-through to the Book panel (decision #55).
  - Cost per search as R49: Ignav 3 calls (2 with train or bus), LiteAPI ≤ 8. The caps and the kill switch are unchanged.
  - With the switch off, every single-city screen is unchanged.
- **Files likely touched:**
  - `src/ui/app.js`: Check your trip chips and the two answers, Searching rows, `renderPlans` / `cmpCell` for part rows and two-line cells, the plan page, the Book panel.
  - `src/curation/present.js`: the view models (`comparisonTable` part rows, `flightTable` / `stayTable` row groups, `breakdownRows`, `journeyRows`, the Book panel model).
  - `src/ui/styles.css`, `src/ui/template.html`, `scripts/check_prototype.py`, `tests/loop8.test.js`.
  - **Overlap:** the Loop 6 files (merged by then) and Loop 7's `present.js` note texts (merged by then). Nothing in `lib/`.

### 2.11 P0s from Kamal's rounds 3 and 4 (2026-11-19, decisions #55, #56)

- **R60 (R3-3, P0) One date panel: weeks across the rough window, and one range calendar.** Design and exact copy: `docs/design/dates-fix.md` (D1–D15). Kamal: "start and end date of the trip are in 2 different calendars, disregarding my notes about rough dates of the trip."
  - Intake (both readers) turns a rough window into real dates. A window has `start`, `end`, `label` (our words) and `quote` (the traveler's words). Parts of a month: early = 1–10, mid = 10–20, late = 20–last day. Two parts joined by "or", "to", "through", "–" or "and" make one window. Pick the next year where the window's end is still ahead of today. The Claude schema uses plain strings (`""` for none) so the union count stays ≤ 16 (decision #55).
  - Week options: 7 nights unless a stay length was said; the trip starts and ends inside the window; up to 4 evenly spaced start days; past days dropped. This replaces `weekQuestion`'s two fixed days.
  - The date panel is one component, used in the dates chip menu and in the dates question. It has two modes: Weeks (only with a window) and Calendar.
  - The Calendar mode picks start then end in one grid, shows the nights live, caps a trip at 21 nights and has no past days. No `<input type="date">` remains.
  - A pick sets dates `set` and keeps the window. Esc or a click outside changes nothing. The panel works fully from the keyboard. At 400 px it shows 1 month with ≥ 44 px days; at 1280 px it shows 2 months.
- **R61 (R4-1, P0) "Walkable" means walkable** (decision #56). Kamal: "I said walkable hotel, but the hotel is 17min ride to city center."
  - **Reading:** "walkable", "walkable hotel", "very walkable", "within walking distance", "walking distance to <place>", "walk everywhere" are `read`, hard, in both readers. Soft wording (R22: "ideally walkable", "walkable if possible") makes it soft. Only indirect wording ("we love walking", "walkable neighborhoods") is `inferred`. "city center" / "the center" / "downtown" as the place reads as the city's anchor, `read`.
  - **Measured on foot only:** the walkable check, its fallback and every walkable phrase use walking minutes, never transit.
  - **The numbers are per-trip defaults (decision #57, PL 2026-11-19).**
    - 15 min (the walk limit) and 30 min (the fallback ceiling) are what we use when the text says nothing about distance.
    - The Claude intake sets the walk limit from the words ("very walkable" ≈ 10, "happy to walk 20 min" = 20). These are the first two fields of Loop 10's `prefs`: `walk_max_min` and `walk_said`, plain-typed with -1 / "" for "not said", bounds 5–45. Engineer C adds them now.
    - The fallback ceiling is 2 × the trip's walk limit, at most 45 (default 15 → 30).
    - The chip shows the value and the reason: `Walk to Chiado · up to 10 min (you said "very walkable")`. With no value said it reads `Walk to Chiado · up to 15 min`. It is editable.
    - The keyword reader uses 15 / 30.
    - **Editing the limit (PM decision, 2026-11-19; Designer to confirm the copy):** no free number stepper. Tapping the chip opens the usual chip menu (`menuitem` rows, ≥ 44 px) with preset limits:
      - "Up to 5 min walk", "Up to 10 min walk", "Up to 15 min walk (our usual)", "Up to 20 min walk", "Up to 30 min walk";
      - then the existing "Up to 30 min by transit" and "Any distance (no walk check)".
      - The trip's own value is marked current. If it isn't a preset (say 12), it shows as its own row, "Up to 12 min walk (you said "…")".
      - A pick sets the limit (`set`, solid chip, "(you set it)") and keeps the fallback rule (2 × the limit, at most 45).
      - Why presets: they match every other chip menu, work with ↑ ↓ and Enter, need no number entry on a phone, and cover the range the model sets (5–45). Loop 10's R66 menus follow the same pattern.
    - The copy below uses the defaults; with a per-trip value, the numbers follow it.
  - **Soft or inferred fallback:** when no stay is within a 15 min walk, the wish is set aside only as far as a 30 min walk, never to "30 min away" by any means. The note: "No stays within a 15 min walk of Chiado for your dates; showing stays up to a 30 min walk." A stay over a 30 min walk is then dropped like any other walkable failure, and R8 runs.
  - **R8 rows when walkable blocks:** "Allow up to a 30 min walk from Chiado" (new relaxation, walk 15 → 30), then "Allow stays up to 30 min by transit from Chiado" (today's `walkable_off`, relabelled so it says it is not walking). The config `version` is bumped.
  - **What the traveler sees:** whenever walkable is on or was set aside, every plan's stay shows walking time ("about 22 min walk to Chiado"), in the comparison, the Stay table and the Journey. A stay that only fits by transit (after "Allow stays up to 30 min by transit") also shows the walk ("about 40 min walk, about 17 min by transit") and Good to know says "Not walkable: about 40 min walk to Chiado".
- **R62 (R4-2, P0) The Plan page flight table reads as a timeline** (decision #56). Kamal: "what we need is: departure date, arrival to the connection, lay over time, departure from connection, arrival to the destination."
  - For the plan's own flight, each direction is a table with one row per event, in order. Columns: Step · Day and time (local) · Airport · Details.
    - Depart: "Wed Feb 24 · 7:05 am" · "Seattle (SEA)" · "United UA 1288 · 5 h 10 m flight".
    - Arrive: day and time · airport.
    - Layover: the length in the time column ("4 h 15 m") · the airport · notes ("change terminals", "change airports: JFK → EWR", "overnight", a relaxed F3 such as "longer than our usual 5 h").
    - Depart and Arrive for the next flight.
  - A nonstop has 2 rows. The table caption names the direction and the total: "Out · Seattle → Lisbon · 17 h 10 m, 1 stop".
  - Every Depart and Arrive row shows its day, so a date change ("Thu Feb 25") is never hidden behind "+1".
  - Under each direction (or once for the round trip): fare for the party, bags, the price-checked label and "View on <source> ↗". These keep the existing R14/R15 facts and §4 labels.
  - The other plans' flights ("Swap in…", R11) keep their compact rows and Choose buttons below, titled "Flights from your other plans".
  - Phone: the R42 one-line summary stays above. The timeline rows stack, so every day, time and airport can be read without swiping sideways.
  - 2-city trips (Loop 8, R57): one timeline per flight, captioned "To Lisbon", "To Porto", "Home".
- **Files likely touched (Engineer C):** `src/intake/parse.js` and `lib/intake/schema.ts` (R61 reading; R60's reading is already on `main`, `06b064b`), `src/curation/checks.js`, `src/curation/engine.js`, `config/good-criteria.json` (R61), `src/curation/present.js` (`flightTable` → a timeline view model, stay walk text, `noteText`), `src/ui/app.js` and `src/ui/styles.css` (the Plan page Flights section), `tests/r4.test.js`. R60's panel is Engineer B's (`app.js`, `styles.css`). C and B both touch `app.js`, but different screens: Plan page vs Check your trip.

### 2.12 Loop 10 additions (2026-11-19): AI interpretation (decision #57), backend

Why: Kamal's principle, "avoid putting hard rules, AI can interpret" (decision #57). Today the meaning of the traveler's words is fixed in code and config:
- "walkable" = 15 min, "luxury" = 4★, "late" = days 20–31, "no early flights" = 08:00;
- a fixed list of soft words;
- F2 1.5×, F3 ≤ 5 h, S1 30 min, one anchor per city.

So "very walkable", "affordable luxury", "around Valentine's day" or "we don't mind long layovers if it's cheaper" are either forced into the fixed meaning or dropped. Loop 10 lets the one Claude intake call set these values for this trip, from the traveler's words. Each interpretation is shown with its reason and can be edited. Config numbers become defaults, used only when the text says nothing. The keyword reader is the fallback only. Facts stay hard.

**Inventory of hard rules that interpret the traveler** (spec and code, 2026-11-19). "Per-trip" = the Claude intake sets it from the words (R63–R68). "Default" = a fixed value, kept because the text never speaks to it, or because it is a fact or a safety floor.

| # | Rule today | Where | Loop 10 | Field (`prefs.*` unless noted) | Default when not said | Bounds | Why |
|---|---|---|---|---|---|---|---|
| 1 | Walkable = ≤ 15 min walk | `toggles.walkable_max_walk_min`, R61 | **Per-trip** (added early by R61, Engineer C) | `walk_max_min` (+ `walk_said`) | 15 | 5–45 | "very walkable", "a short walk", "happy to walk 20 min" mean different things |
| 2 | S1: ≤ 30 min to the anchor, any mode | `S1_max_minutes_to_anchor` | **Per-trip** | `stay_max_min` (+ `stay_said`) | 30 | 10–60 | "right in the center" vs "don't mind a ride in" |
| 3 | One anchor per city ("Chiado") + alias list | `places.json` `anchor`, `anchor_aliases`, parse.js | **Per-trip, chosen from a list** | `area` = one of the city's named areas (new `places.json` `areas`, each with its coordinates) (+ `area_said`) | the city's anchor | the list only; the model never gives coordinates | Distances need real coordinates; the model picks the area it means, never invents a place |
| 4 | "luxury"/"upscale"/"fancy" = 4★; "cheap" = budget | R16, parse.js map | **Per-trip** (existing `hotel_class.min_stars` and `said`; the prompt now asks it to interpret, not map) | `hotel_class.*` | no class check | 1–5 | "affordable luxury" ≈ 4, "5-star luxury" = 5 |
| 5 | early = 1–10, mid = 10–20, late = 20–end; "or/to" joins | R60, parse.js | **Per-trip** (existing `dates.window_start/end/quote`; interpret any phrase, e.g. "around Valentine's day", "after Easter") | `dates.window_*` | keyword ranges (fallback) | ≤ 62 days, ends after today | Rough dates come in many forms |
| 6 | Soft-word list ("if possible", "ideally", …) | R22, `SOFT_WORDS` | **Per-trip** (existing `strength` per toggle; the model judges softness) | toggle `strength` | the list (fallback) | read / soft / inferred / off | "we'd rather not connect" is soft without a listed word |
| 7 | "no early flights" = 08:00; am/pm guesses | R27, parse.js | **Per-trip** (existing `loop4.depart_after/arrive_before`) | + `times_said` | the keyword guesses (fallback) | 00:00–23:59 | "not at the crack of dawn" ≈ 07:00; context decides |
| 8 | F1: ≤ 1 stop | `F1_max_stops` | **Per-trip** | `max_stops` | 1 | 0–2 | "2 stops is fine to save money" |
| 9 | F2: ≤ 1.5 × the fastest | `F2_max_journey_ratio` | **Per-trip** | `journey_ratio` (+ `journey_said`) | 1.5 | 1.2–2.5 | "fastest possible" vs "don't mind long travel days" |
| 10 | F3 max layover 5 h | `F3_max_layover_min` | **Per-trip** | `max_layover_min` (+ `layover_said`) | 300 | 120–600 | "short connections" vs "a long layover is fine if cheaper" |
| 11 | F3 min layover 60 / 90 min | `F3_min_layover_*` | **Default (safety floor)** | — | 60 / 90 | — | It protects against missed connections; the traveler can't see the risk. A request for tighter connections gets an R17 note |
| 12 | F4: departs ≥ 06:00, doesn't land 00:00–05:59 | `F4_*` | **Per-trip** | `any_hour` (true = F4 off) | false | — | "red-eyes and early flights are fine" |
| 13 | S2: reviews ≥ 8.0 from ≥ 50 | `S2_*` | **Per-trip score; count stays default** | `min_review` (+ `review_said`) | 8.0 | 6.0–9.5 | "great reviews only" vs "reviews don't matter much". The count is about trust in the score, not taste |
| 14 | Checked bag from 7 nights | `F5_checked_bag_from_nights` | **Per-trip** (existing `checked_bags` toggle, now set by the model) | toggle | the 7-night rule | — | "carry-on only", "packing light", "bringing skis" |
| 15 | Must-have word lists, "with our dog" = pets | R25, parse.js | **Per-trip** (existing `must_haves`, `soft_must_haves`; the model reads them) | — | the lists (fallback) | the 7 known wishes | Any wording |
| 16 | Party guesses ("my wife" = 2) | parse.js | **Per-trip** (existing, Claude marks `inferred`) | — | — | 1–6 | Already AI-read |
| 17 | Per person / per night budget forms | R27 | **Per-trip** (existing `budget_kind`) | — | — | — | Already AI-read |
| 18 | Plan margins: Fastest ≥ 2 h, Best located ≥ 10 min, 1.3× cap, More comfort gains | `plans.*` | **Default** | — | as config | — | They define when two plans are different enough to show; travelers don't speak to them |
| 19 | Airport buffers 2 h / 3 h, 45 min ground time | `journey.*` | **Default** | — | as config | — | The text rarely speaks to them (later: "we like to be early") |
| 20 | S3 ≤ 2 adults per room; S4 bathroom default (#39) | `stay_checks` | **Default (fact / policy)** | — | — | — | Occupancy and decision #39 |
| 21 | Bag fee table and estimates | `bag_estimates` | **Hard (fact estimate)** | — | — | — | Prices are facts or labeled estimates (decision #9) |
| 22 | Freshness thresholds, price-type labels | `freshness`, §4 | **Hard (fact)** | — | — | — | Honesty rule |
| 23 | Cost caps, kill switch | settings | **Hard** | — | — | — | Decision #35 |
| 24 | Relaxation step sizes (6 h, 2×, 45 min, 7.5) | `relaxations` | **Default, applied to the per-trip value** | — | — | — | A row is offered only if it loosens the trip's own value |

- **R63 (Loop 10) One compact `prefs` object in the Claude reading.**
  - The schema gains `prefs`, with plain-typed, required fields only. Numbers use `-1` for "not said", strings use `""` and booleans `false`:
    - `walk_max_min`, `stay_max_min`, `area`, `max_stops`, `journey_ratio`, `max_layover_min`, `any_hour`, `min_review`;
    - one reason string each: `walk_said`, `stay_said`, `area_said`, `journey_said`, `layover_said`, `review_said`, `times_said`, `stops_said`;
    - that is 16 fields.
  - The existing fields in rows 4–7 and 14–17 keep their shape. The prompt asks the model to interpret meaning, not to map words to fixed values.
  - Limits (the `schema-limits` test): unions stay ≤ 12 (today 0; `prefs` adds 0), optional properties ≤ 24 (today 0; `prefs` adds 0).
  - `area` is a string the server checks against the city's `areas` list. Not in the list → `""`. It is not an enum, so the schema doesn't grow per city.
  - **Each `*_said` is a short quote of the traveler's words (≤ 40 chars) or `""`.** A value with an empty quote is ignored (not interpreted means not said).
- **R64 (Loop 10) Bounds and defaults; facts stay hard.**
  - The server validates each pref against the bounds in the inventory. Out of bounds, or the wrong type → the default, plus a note: `We used our usual 15 min walk.` (one per pref, in the R17 notes).
  - A pref never changes a price, a bag estimate, a price label, a freshness threshold, availability, the cost caps or the F3 minimum connection.
  - Rows 11 and 18–23 stay config values. A request against row 11 ("tight connections are fine") gets an R17 note: `We keep at least 60 min for connections (90 min if you change terminals or go through immigration).`
- **R65 (Loop 10) Curation uses the trip's values.**
  - The run's effective thresholds = config defaults overlaid with the validated prefs (rows 1, 2, 8–10, 12, 13). Everything downstream reads the effective values: checks, How we picked counts, R20 phrases, relaxations and the soft fallback.
  - A relaxation row is offered only if it loosens the effective value. Its new value = max(effective, the row's value). The label names the new value.
  - The area (row 3) replaces the anchor for distances, chips, notes and R20 ("10 min closer to Alfama").
  - Multi-city: each city in `cities` gets its own `area` (Loop 7 schema item) when Loop 7 has merged. Before that, single-city only.
- **R66 (Loop 10) Every interpretation is shown with its reason, and can be edited.**
  - A pref that was said appears in its chip (the existing chip gains the value) or as a new chip, with the quote:
    - Walk: `Walk to Chiado · up to 10 min (you said "very walkable")`
    - Area: `Near Alfama (you said "near Alfama")`
    - Hotel class: `Hotel class 4★ or more (you said "affordable luxury")`
    - Journey: `Journeys up to 1.25× the fastest (you said "fastest route possible")`
    - Layover: `Connections up to 8 h (you said "long layovers are fine if cheaper")`
    - Stops: `Up to 2 stops (you said "2 stops is fine")`
    - Hours: `Flights at any hour (you said "red-eyes are fine")`
    - Reviews: `Reviews 9.0 or more (you said "great reviews only")`
    - Dates: the R60 chip with its quote.
  - Interpreted values are outlines (our guess), as `inferred` today. Tapping one opens a menu with 3–4 nearby values plus `Our usual (15 min)`. A pick is `set` (solid), and its reason becomes `(you set it)`.
  - A pref not said shows no chip. How we pick shows the default: `Walk: up to 15 min (our usual)`.
  - When the keyword reader produced the value: `(read by keywords)` replaces the quote.
  - How we picked repeats each effective value that differs from the default, with its reason.
  - Chip copy is the PM's draft; the Designer finalizes it.
- **R67 (Loop 10) The keyword reader is the fallback only.**
  - With a Claude reading, no keyword map (rows 1, 4–7, 14–15) overrides a field Claude set. The keyword reader still fills the brief while typing (free chips) and whenever Claude is off or fails (R34, decision #55).
  - With keywords only, the fixed maps give the values, marked `(read by keywords)`. The page says so once, using the existing `AI_UNAVAILABLE_NOTE`.
  - Edits on the page are re-read once at search (R34), so a re-read sets the prefs again from the new text. Values the traveler set on the page are kept.
- **R68 (Loop 10) Cost and the trace.**
  - Still one Claude call per reading (and one more per edited search, R34). The prompt grows by about 600–1,000 input tokens, about $0.0001 more per reading at Claude Haiku rates, within the Anthropic caps ($2/day, $50/month). No new call and no new source.
  - The run record stores `prefs` (value, quote, source claude / keywords / set) and the effective thresholds with `config.version`. A later evaluation can then see which values each run used (RL log, decision #54).
- **Not in Loop 10 (§9 Q17):** an AI judge that reads each candidate stay against free-text wishes ("quiet", "boutique", R17 notes). It would be a second Claude call per search, about 3–5k tokens, about $0.001–$0.003 per search: at most about $0.30/day at 100 searches, within the caps, but it is a new paid call per search (decision #35), so the PL or Kamal decides.
- **Files likely touched:**
  - `lib/intake/schema.ts` (`prefs`, prompt), `lib/intake/index.ts` (mapping, bounds, notes), `lib/validate.ts` (prefs shape), `src/intake/parse.js` (the keyword fallback fills the same prefs; the maps move behind `source: keywords`).
  - `fixtures/places.json` (`areas` per city, with coordinates: data only, from public map coordinates entered by hand, no call).
  - `src/curation/engine.js` and `checks.js` (effective thresholds, relaxations relative to them), `config/good-criteria.json` (bounds next to each default, `version` bumped).
  - `src/curation/present.js` (`prefChips` view model, notes, How we pick/picked lines), `src/ui/app.js` (renders the chip list generically and the chip menus: one small change), `lib/orchestrator.ts` and `lib/store/types.ts` (trace).
  - `tests/loop10.test.js`, `tests/phase1/loop10.test.ts`, `tests/recorded/anthropic-intake-prefs.json` (hand-made readings).
  - **Overlap:** the same intake, validate and engine files as Engineer A's Loop 7 (multi-city), and R61's walkable reading (Engineer C). Build Loop 10 on A after Loop 7 and R61 merge, rebasing the per-city `area` onto Loop 7's `cities`. `app.js` chips overlap with Loop 8 (B, Check your trip chips): Loop 10 adds only the generic pref-chip render; agree the order with the PL (recommend Loop 8 first).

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
| Stay | Walkable to [place] (≤ 15 min walk) · Free cancellation only · Separate beds · Must-haves: parking, pets, crib, accessibility, kitchen, A/C, breakfast · Hotel class [N]★ or more (Loop 1, R16: class listed by the source and ≥ N; not listed counts as a fail) |
| Trip | Budget [amount] |

Intake infers toggles from the text ("hate red-eyes" → No overnight flights; "with my dog" → pets), marked `inferred` and switchable off.

**Overnight fallback:** if no flight passes an *inferred* No overnight flights, ignore that toggle for this route and show the plans with the note "No daytime flights on this route; showing overnight options". A toggle the traveler set themselves stays hard and leads to the R8 relaxations.

**Hotel class fallback (Loop 1):** the same rule for an *inferred* Hotel class toggle: if no stay passes it, ignore it and show the plans with the note "No 4★ or higher stay passed our checks near <anchor>; showing all hotel classes." A traveler-set (`read` or edited) class stays hard; R8 then offers "Allow (N−1)★ and up" and "Any hotel class".

**Soft wishes (Loop 2, R22):** every toggle said with soft wording ("if possible", "ideally", "prefer", "would be nice") falls back the same way as an inferred one, with its own note. A `read` toggle with no soft wording and any toggle the traveler set on the page stay hard. Fallback order and copy: R22.

## 4. Picking and presenting plans

**Stay dates:** a stay runs from the local date the outbound flight lands to the local date the return flight leaves, so an overnight flight never pays for an unused night. The brief keeps the trip dates as typed (e.g. "Oct 4 – 11 · 7 nights"); the plan and stay table show the stay's own nights.

**Total trip cost** = flights incl. bags (known or estimated) + stay incl. taxes and fees. Transfers, food and activities are excluded, and the plan says so.

**Named plans** (a plan is one good round-trip flight + one good stay):

| Plan | Rule | Shown only if |
|---|---|---|
| **Cheapest good** | Lowest total trip cost; ties go to the shorter journey | Any good plan exists |
| **Fastest** | The good flight with the shortest total journey (both ways), with the Cheapest good stay | It saves ≥ 2 h in total |
| **Best located** | The Cheapest good flight, with the good stay closest to the anchor (ties go to the cheaper) | It is ≥ 10 min closer one-way |
| **More comfort** (Loop 1, R18) | The Cheapest good flight, with the good stay that has the most stars, then the best reviews, then the lower price | More stars than the Cheapest good stay, or the same stars and reviews ≥ 0.5 higher |

- **Cost cap:** Fastest and Best located must be ≤ 1.3 × Cheapest good and within budget. **More comfort (Loop 1):** within the budget when one is given (that headroom is what the traveler can spend), otherwise ≤ 1.3 × Cheapest good. If the best candidate breaks its cap, use the best that fits. Which alternatives show: R19. Never pad to 3.
- **Budget is not a filter:** an over-budget Cheapest good is marked "over your budget by $X". Only Cheapest good can be over budget; every alternative must fit within it (so an over-budget Cheapest good gets no alternatives, and R20 says so).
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
- **Stay:** id, name, type, lat/long; hotel class (stars as listed by the source, Loop 1); review score, scale, count; room type, max occupancy, beds, bathroom (private/shared); nightly rate, taxes, mandatory fees, total; cancellation policy and deadline; amenities; check-in/out times.
- **Derived (our code):** stay-to-anchor minutes, ground times, fastest journey per route, bag estimates.

## 6. Metrics

- **Cost:** model calls, tokens, time per stage; time to first plans (target p50 ≤ 60 s, pending Engineer).
- **Quality:** critic score; ≥ 90% of test briefs get ≥ 1 plan; drops per check; zero shown plans failing a check; share of flights with estimated bags.
- **Friction:** clarifications per run (median 0, max 3); brief edits and refines per run.
- **Value:** rating per plan set (1–5); hand-off click-through (primary) and which plan gets it; price change at hand-off.
- **Loop 1:** plans shown per run (target: 3 when the data allows; scorecard per test trip T1–T3); share of runs with ≥ 2 plans; which alternative types qualified vs were shown; share of good stays with a listed class (if low, the class toggle drops too much); drops under the class check; R17 notes per run and their words (what to support next).
- **Loop 2:** soft toggles per run and how often each is set aside; runs that reach R8 and which row (single, pair, dead-end line) they get; share of T1–T3 with ≥ 1 plan before and after one relaxation tap.
- **Loop 4:** per stay wish, the share of live stays with yes / no / not stated (if "not stated" stays near 100%, §9 Q12 is worth it); how often the "don't say" relaxation is offered and tapped; runs with 3+ adults and their stay counts; times and budget forms read per run; F3 drops per cause.
- **Loop 5:** no-plan runs that show the found-flights section and whether the traveler then taps an R8 row; extra intake reads per run from R34 and their cost (expected ≤ 1 per search, about $0.0005 each).
- **Loop 6:** Book panel opens per plan view and link clicks per part (search vs item links); plans with a non-refundable stay that show a same-hotel refundable fact, and the median +$; phone sessions that open alternatives on the Flight table.
- **Loop 7:** 2-city texts per day and how many reach a search; between-city answers (flight / ground / self) and how often the question is needed; provider calls per 2-city search (target: Ignav 3, LiteAPI ≤ 8); share of 2-city searches with ≥ 1 plan, and which part blocks the rest; how often "Allow journeys up to 2× the fastest" is offered and tapped; texts refused as "2 destinations" (target 0 for a city + date).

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

**Loop 1 (2026-11-19).** Fixtures: model readings are recorded (`tests/recorded/`), so the intake rows test our mapping and the local parser, not the live model; T1–T3 live runs are the loop scorecard (§6), not acceptance rows.

| # | Given | When | Then |
|---|---|---|---|
| AC35 | (a) T1: "From Seattle, a week in Lisbon in late february with my wife. Around $4k all in. Hatel should be luxury and very walkable." (b) "… a 5-star hotel". (c) "… a cheap hotel" | Submitted | (a) Hotel class 4★ or more, `inferred`; walkable `read`; 2 adults, $4,000; nothing about the hotel is lost. (b) 5★ or more, `read`. (c) Stay class budget, `read`, no class check (R16) |
| AC36 | "Lisbon from Seattle, Mar 12–16, 2 adults, boutique hotel, quiet room" | Submitted | The brief shows two notes quoting "boutique" and "quiet" as not checked yet; checks and search are the same as without them (R17) |
| AC37 | Stays: 3★ $600; 4★ $700; class not listed $500; Hotel class 4★ set by the traveler | Plans are built | Only the 4★ stay can appear; the other two are counted under the class check in How we picked (§3.3) |
| AC38 | Every good stay is 3★: (a) Hotel class 4★ `inferred`; (b) set by the traveler | Plans are built | (a) Plans from 3★ stays, with the note "No 4★ or higher stay passed our checks near <anchor>; showing all hotel classes"; How we picked says the toggle was relaxed. (b) No plans; R8 offers "Allow 3★ and up" and "Any hotel class", each with plan count and starting price |
| AC39 | Flight F1 $1,900 (the only good flight); stays L1 4★ 8.6/10 $700, L2 5★ 9.0 $1,600, L3 5★ 9.4 $2,300, L4 4★ 9.3 $900, all 20 min from the anchor; budget $4,000 | Selection runs | Cheapest good F1+L1 $2,600; More comfort F1+L2 $3,500 (L3 would be $4,200, over budget); why: "+$900: 5★, 9.0/10 vs 4★, 8.6/10" (R18) |
| AC40 | AC39 with no budget | Selection runs | Cap $3,380 (1.3×), so L2 and L3 don't fit; More comfort F1+L4 $2,800, why "+$200: 9.3/10 vs 8.6/10, both 4★" |
| AC41 | AC39 with: (a) stay class budget; (b) only L1 and a 4★ 8.9/10 stay; (c) budget $2,400 (Cheapest good over budget); (d) no stay lists a class and none rates ≥ 0.5 higher | Selection runs | No More comfort plan in any case. The R20 line says: (a) "you asked for a budget stay"; (b) "no higher-class or better-rated stay fits your budget"; (c) "over your budget by $200" is shown and no alternatives; (d) "no stay lists its hotel class" |
| AC42 | AC15 flights and stays, with L1 3★ 8.5, L2 3★ 8.4, plus L3 4★ 8.8/10 $1,000 / 20 min; no budget | Selection runs | (a) No class wish: Cheapest good F1+L1, Fastest F3+L1, Best located F1+L2 (More comfort qualifies but isn't shown; no R20 line). (b) With "3-star or better" (`read`): Cheapest good F1+L1, More comfort F1+L3 $1,600, Fastest F3+L1 (R19) |
| AC43 | The closest stay is also the best-class stay, so Best located and More comfort would both be F1 + that stay; Fastest doesn't qualify | Selection runs | That plan is shown once, as Best located (earlier in the R19 order); 2 plans; the R20 line names Fastest only |
| AC44 | (a) T1-shaped fixture: no flight 2 h faster, no stay 10 min closer within budget, a better-class stay within budget. (b) Any run with 3 plans. (c) Only Cheapest good, stay class budget | Plans are shown | (a) 2 plans (Cheapest good, More comfort) and exactly one line: "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer within your budget." (b) No such line. (c) One line naming all three reasons; the old separate "No faster flight…" / "No stay is 10 minutes closer…" notes don't appear (R20) |
| AC45 | (a) `tests/recorded/real-liteapi-hotels.json` mapped. (b) A stay with stars 0 or absent | Stays are normalized and shown | (a) Classes 4, 5, 4. (b) `missing`, shown "Class not listed"; listed classes show "4★ (as listed on LiteAPI)" in the Plan comparison and Stays tables (R21) |
| AC46 | Any run with a More comfort plan, sample or live | Plans are shown | It meets AC18, AC19, AC29 and AC31 like the other plans; it is offered in R11 swaps; sample runs still say "Sample data, not real prices"; no price is changed or estimated by the new rules |

**Loop 2 (2026-11-19).** Same fixture rule as Loop 1. AC54 replays T3's live data (recorded from rev 00014).

| # | Given | When | Then |
|---|---|---|---|
| AC44d | (R20, Loop 2) (a) T1-shaped: anchor Chiado, the closest good stay is 4 min, the Lowest price stay 9 min (so nothing is 10 min closer at any price), no flight 2 h faster, Lowest price $2,627, budget $4,000. (b) No budget; a stay 12 min closer exists but its plan costs more than 1.3 × $2,627. (c) A budget that blocks that stay, and is tighter than 1.3× | Plans are shown | (a) "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer to Chiado." (no cap phrase). (b) "… no stay is 10 min closer to Chiado for under $3,415." (c) "… no stay is 10 min closer to Chiado within your budget." "for up to 30% more" appears in none. AC44a's expected line gains "to <anchor>" the same way |
| AC47 | (a) "… nonstop if possible". (b) "… ideally a 4-star hotel". (c) "… would be nice to have free cancellation". (d) "… nonstop only". (e) "… we prefer a window seat" | Submitted (keyword parser and a recorded Claude reading) | (a) Nonstop only on, `read`, soft, chip "Nonstop if possible". (b) Hotel class 4★, `read`, soft. (c) Free cancellation only, `read`, soft. (d) Nonstop only, `read`, hard. (e) No toggle; an R17 note quoting "window seat" |
| AC48 | Flights: no nonstop; a 1-stop F1 $900 passes every other check. (a) Nonstop soft. (b) Nonstop hard. (c) Nonstop soft, then the traveler picks "Nonstop only" in the chip menu | Plans are built | (a) Plans with F1 and the note "No nonstop flights on this route for your dates; showing flights with 1 stop."; How we picked says "Nonstop if possible was relaxed". (b) and (c) No plans; R8 offers "Allow 1 stop" with plan count and price |
| AC49 | Nonstop soft; one nonstop passes every check, and a cheaper 1-stop also passes | Plans are built | Only the nonstop is in any plan; no set-aside note |
| AC50 | (a) "nonstop if possible, ideally no overnight flights": no nonstop passes; a 1-stop daytime and a 1-stop overnight both pass. (b) "ideally free cancellation": every good stay is non-refundable | Plans are built | (a) Only Nonstop is set aside (fewest needed); plans use the daytime 1-stop; one note. (b) Plans with non-refundable stays and the note "No free-cancellation stays for your dates; showing non-refundable stays too." |
| AC51 | T3-shaped fixture: one flight, 1 stop, return connection 325 min, leaves 02:15; Nonstop soft | Plans are built | Nonstop is set aside with its note; the blocking check is not "Nonstop only" (it is F3 or F4); How we picked counts the flight under F3 and F4 |
| AC52 | One flight with 2 stops (no relaxation lifts F1) | Plans are built | No relaxation table; the line "No one-tap change finds a plan. The 1 flight we found fail: 2 or more stops (1). Try other dates or a nearby airport." (count wording per Designer); no extra search runs |
| AC53 | (a) AC51 fixture. (b) A flight that fails only F3 (330 min) | R8 relaxations are built | (a) No single relaxation gives a plan; one pair row "Allow connections up to 6 h and flights at any hour", 1 plan, its price. Applying it shows the plan with "5 h 25 min connection in Seoul" and "Leaves Osaka at 02:15" in Good to know and the applied note with Undo. (b) "Allow connections up to 6 h" alone, no pair rows |
| AC54 | T3 replay: the rev 00014 Ignav flight and LiteAPI stays for T3 (`tests/recorded/live-t3-bos-kix.json`), brief with Nonstop soft | Plans are built, then R8's first row is applied | ≥ 1 plan; every shown plan passes every check still on; the nonstop note and the relaxed-check warnings are shown |

**Loop 4 (2026-11-19).** Same fixture rule. Provider rows use stubbed `fetch` with recorded or hand-made LiteAPI bodies; no live call.

| # | Given | When | Then |
|---|---|---|---|
| AC55 | LiteAPI rates mapped (stub): board RO, BB, HB, none; rooms "Standard Twin Room", "Deluxe King Room", "Classic Double or Twin Room", "Superior Room", "Deluxe, 1 Twin, City View" | Stays are normalized | Breakfast: no, yes, yes, not stated. Separate beds: yes, no, not stated, not stated, not stated ("1 Twin" is one bed). Parking, pets, crib, accessibility, kitchen, A/C: not stated on every stay (R25) |
| AC56 | AC15 flights; stays L1 and L2 with pets not stated; brief "with our dog", Claude reading pets `read` (hard) | Plans are built, then R8's row is applied | No plans; the blocking line "No stay we found confirms pets are allowed."; How we picked "Stays: LiteAPI doesn't say if they allow pets (2)"; R8 offers "Include stays that don't say if they allow pets", 1+ plans with a price, and "Don't require pets". _(Strings amended for Loop 7, L7-D5 phrase map, `copy-loop-6-7.md` §E1–E2; until Loop 7 merges the Loop 4 strings stand.)_ After applying it: plans, each with "Pets not confirmed: ask the hotel" in Good to know and "Ask <stay> about pets before you book." in the checklist. "missing a must-have" appears nowhere |
| AC57 | (a) "… a kitchen would be nice": kitchen not stated on every stay. (b) (a) plus one stay with kitchen yes. (c) "… we need parking" | Submitted (keyword parser and a recorded Claude reading), then plans are built | (a) Kitchen soft; plans with the note "No stay confirms kitchen for your dates; showing stays that don't say." and the Good to know line. (b) Only the kitchen-yes stay is used; no note. (c) Parking `read`, hard |
| AC58 | Separate beds hard; stays: twin (yes) $700, double (no) $500, not stated $450. Then the same without the twin stay | Plans are built | First: only the twin stay. Second: no plans; R8 offers "Include stays that don't say if there are separate beds" (built on the $450 stay, never the double) and "Any bed setup" _(amended for Loop 7, L7-D5)_ |
| AC59 | Every stay fails S2 | Plans are built | R23 line ends "Try other dates or change a stay wish."; no line about an airport |
| AC60 | (a) 3 adults and a 7-year-old; stub rates return an offer for 2 rooms for hotel H1 and none for H2. (b) 2 adults. (c) "… 2 adults, two rooms" | Stays are searched (stub records the request) and plans built | (a) The request has 2 occupancies, each ≤ 2 adults, the child in one; H1's price is the offer total for both rooms; rooms 2; S3 passes; "2 rooms · <room name>" in the Stays table; H2 is absent. (b) 1 occupancy, as today. (c) An R17 note quoting "two rooms"; search unchanged |
| AC61 | (a) "… leave after 10am, back by 6pm". (b) "… ideally leave after 9". (c) "… no early flights". (d) Same texts through a recorded Claude reading | Submitted | (a) Depart after 10:00 `read`, Arrive before 18:00 `read`; chips "Depart after 10 am (both flights)", "Arrive before 6 pm (both flights)". (b) Depart after 09:00, soft. (c) Depart after 08:00, `inferred`. (d) The same toggles; none of these phrases is an R17 note |
| AC62 | (a) "… 2 adults, $1,500 per person". (b) "… max $300 a night". (c) "… under $2,500" | Submitted (both readers) | (a) Budget $3,000, `inferred`, note `We read "$1,500 per person" as $3,000 for 2.`. (b) No budget; the R17 note quoting "$300 a night". (c) $2,500 `read`, as today |
| AC63 | Flights failing F3: 2 with mixed carriers and fine connections, 1 airport change, 1 with a 45-min domestic connection, 2 with a 6 h connection, 1 with mixed carriers and a 6 h connection | How we picked is shown | One F3 line: "Flights: risky connection: 3 may be on separate tickets (mixed airlines), 1 airport change, 1 too short, 2 over 5 h" _(amended for Loop 7, L7-D6: "on separate tickets")_; counts add up to 7; relaxations unchanged |
| AC64 | (a) `tests/recorded/real-liteapi-hotels.json` mapped. (b) A hotel with a district. (c) One with neither district nor address | Stays are normalized and shown | (a) Lumen Hotel's area is "20 Rua Sousa Martins". (b) The district. (c) "Address not listed". No area equals the city name alone |

**Loop 5 (2026-11-19).** View-model rows are node tests on `present.js` / `labels.js` (or a new pure module). Page rows run in the Playwright check (`scripts/check_prototype.py`, updated by D-25 in Loop 3) against the local backend with fixtures.

| # | Given | When | Then |
|---|---|---|---|
| AC65 | T2-shaped sample: Fastest shares Lowest price's stay; Best located shares its flight | The comparison is shown | Headers: Fastest "Other flight, same stay", Best located "Same flight, other stay", Lowest price none. Fastest's Stay, Hotel class, Reviews, Free cancellation read "Same…". Best located's Flight and Bags read "Same…". Screen-reader text "Same as Lowest price". Total, Why, Prices checked, Per person, Good to know are in full in every column. Fastest's why ends "less travel, both ways combined" (R30) |
| AC66 | T1-shaped: Lowest price and More comfort share the flight | The comparison is shown | More comfort: "Same flight, other stay"; Flight and Bags "Same…" |
| AC67 | 7 good flights; every stay fails a check | The no-plan page is shown | After the R8 rows: "Flights that passed", 3 rows cheapest first, each with a price label and "View on <source>"; "Cheapest 3 of 7 shown."; the word "Book" isn't in the section (R31) |
| AC68 | (a) The Osaka "nonstop only" sample. (b) The T3 replay (1 flight). (c) No flights found | The no-plan page is shown | (a) "Closest flights", 3 rows, each "Misses: Nonstop only". (b) 1 row whose Misses names the F3 and F4 checks; no footer. (c) The section is hidden |
| AC69 | Offers: `cached` 3 h old, `live_quote` 12 min, `live_quote` 90 min, `estimate`; and a sample run | The comparison is shown | "Prices checked" cells "Flight: seen 3 h ago", "Flight: checked live 12 min ago", "… · may have changed", "Flight: our estimate" (Stay likewise); sample: "Sample data", sub "As if: …". The key line holds only the sentences for types on the page. `bannedWords` finds nothing (R32) |
| AC70 | Any stay shown | Comparison, Stay table, Journey and How we pick are shown | Times read "about N min walk / by transit to <anchor>"; the Stay table sub says "our estimate"; How we pick has the "Time to your place" row (R33) |
| AC71 | (a) 3-night trip, full-service carrier, no bag fees from the source. (b) 8 nights, same carrier. (c) A fare with $0 bags. (d) A stay with 1 free day | Plans and plan detail are shown | (a) Bags "Carry-on only, $0 (our estimate)", no "Fare excl. bags". (b) The estimate in $ and "Fare excl. bags". (c) No "Fare $X" sub-line equal to the main amount. (d) "Free day near …" (R33) |
| AC72 | Stub backend that counts `read` calls and returns a recorded Claude reading with the wish "boutique"; the traveler sets the budget by hand on Check your trip | The traveler edits the text 3 times, then taps Find plans | Exactly 1 extra `read` call, made at Find plans; the brief sent to search has the "boutique" note, the new edit's effect and the hand-set budget. With no edit since the last read: 0 extra calls. Sample mode: no network call (R34) |
| AC73 | Check your trip, text box focused, the traveler types, then waits for the re-read | The keyword re-read runs | The caret and selection are where they were (the PM-5 checks pass); Cmd/Ctrl+Z undoes the last typing; if the traveler focused a chip during the wait, it keeps focus (R34) |
| AC74 | Every Loop 5 screen (Plans with 2 and 3 plans, no-plan stays-blocked and flights-blocked) at 400 px and 1280 px | Opened | `scrollWidth` equals the viewport width; every new link has a 44 px target; no console errors |

**Loop 6 (2026-11-19).** Page rows run in the Playwright check against the local backend.

| # | Given | When | Then |
|---|---|---|---|
| AC75 | Home loads (a) while the sample is still animating, (b) after it has finished, (c) with reduced motion | The traveler clicks the box and types "Boston to Osaka in April" | In every case the box's value is exactly "Boston to Osaka in April". The chips and the brief read Boston → Osaka only, with nothing from Seattle, Lisbon, "my wife" or "$4k". Before any typing, `value` is "" and "Plan it" is disabled |
| AC76 | Home after the sample finished; the traveler typed "Boston to Osaka" | Cmd/Ctrl+A, then Delete | The box is empty; the sample shows again only as a placeholder (not as value); "Plan it" is disabled |
| AC77 | Home | The traveler taps an example button, or pastes a trip | The box holds exactly that text; chips read it; nothing of the sample is added |

**Loop 5 P0, R36 (2026-11-19, decision #51).** Design `docs/design/plan-table-fix.md`. Unit rows on the comparison view model; page rows in the Playwright check.

| # | Given | When | Then |
|---|---|---|---|
| AC78 | T2 sample with 3 plans; then T1-shaped with 2 plans; then a 1-plan run | The comparison is shown | Row ids are exactly `total, why, flight, bags, stay, class, reviews, cancel, warnings, prices`, in that order. No `per_person` row; the Total sub reads "$623 each" for 2 and is absent for 1; an over-budget Lowest price adds "Over your budget by $X". The only buttons inside the table are "See this plan →", one per column, in `tfoot` (primary on Lowest price, ghost on the others). No "Details" sub-head |
| AC79 | Offers `cached` 3 h old, `live_quote` 12 min and 90 min old, `estimate`; and a sample run | The Prices checked row is shown | Cells read "Flight price: seen 3 h ago", "Flight price: checked live 12 min ago", "… · may have changed", "Flight price: our estimate", and the same with "Stay price:". Sample: "Sample data", sub "As if: flight seen 3 h ago, stay seen 2 h ago". No cell outside this row starts with "Flight price" or "Stay price". "Price source", "Details", "live check" and "Simulates:" appear nowhere on Plans. The key line sits right under the table. (Replaces AC69's comparison strings; the rest of AC69 holds) |
| AC80 | Plans with 1, 2 and 3 plans at 400 px and 1280 px; the plan page | Opened | Each "See this plan →" is ≥ 44 px tall and sits under its own column; `scrollWidth` equals the viewport width. Plan page: Flight cell subs start with the direction ("Out · TP 202 · UA 65"), and the Flight and Stay tables' header reads "Price checked", not "Source". With R30 built, "Same…" cells appear only in rows `flight`…`cancel` |

**Loop 6b (2026-11-19, in build).**

| # | Given | When | Then |
|---|---|---|---|
| AC81 | (a) T2-shaped sample: trip Feb 24 – 27 (3 nights), the Lowest price flight lands Thu Feb 25. (b) A plan whose stay has the trip's nights | Plans are shown | (a) One note line after the other notes: "You land on Thu Feb 25, so the stay is 2 nights (Feb 25 – 27)." (b) No such line (R37) |
| AC82 | Searching with (a) every stay failing a check; (b) flights passing; (c) a soft wish set aside so stays pass | Each step finishes | (a) The Stays row adds "None passed. Next we'll show why, and any change that would work." (b) and (c) No such line on that row. No row promises a fix (R38) |
| AC83 | Stub stay source: 2 stay windows, Feb 25 – 27 rejects after the retry, Feb 24 – 27 returns stays. Then both reject | The search runs | First: plans from the working window only; the Stays step and How we picked say "LiteAPI didn't respond for stays Feb 25 – 27, so flights landing that day aren't in any plan."; the run's stays step lists the failed window key. Second: the source is named and the search stops, as R5 today (R39) |

**Loop 6, UI (2026-11-19; R40–R43).** View models in `tests/loop6.test.js`; page rows in the Playwright check against the local backend.

| # | Given | When | Then |
|---|---|---|---|
| AC84 | T2 sample, Fastest plan, Book panel opened | Shown | The lead "You book two parts on two sites: the flight first, then the stay. Itinera doesn't take payment or hold a price."; a table with rows "1 · Flight" and "2 · Stay" and the columns What, We saw, Link. Flight What: airline · outbound flight numbers, sub "Out … · back …". Stay What: name, sub dates · room. We saw: price for the party with its age line. Stay Link: "Search on StaySite ↗", sub "Opens a search for your dates; look for Miradouro Suites". The note "Prices on each site can differ from what we saw. …" (R40) |
| AC85 | Plans with: (a) a `live_quote` flight with an item page; (b) a `cached` flight with only a search link; (c) an `estimate` stay; (d) estimated bags $140; (e) a test-mode stay with no link; (f) one-way; (g) AC56's applied pets plan; (h) PM-10's child-at-adult-fare plan; (i) a 2-room stay (AC60a) | The Book panel is shown | (a) "Book on <source> ↗", sub "Opens this flight". (b) "Search on <source> ↗", sub "… look for <flight no> at <time>". (c) "Our estimate, not a live price". (d) "Includes about $140 for bags, paid to the airline". (e) "No booking link (test mode)". (f) Flight sub "Out …" only. (g) "Ask <stay> about pets before you book." in the Stay row. (h) The child-fare line is shown. (i) A 2-room stay: the link cell has the sub line "Choose 2 rooms on the site; the link doesn't set the room count." _(amended, L7-D3)_ "Book on" appears on no row but (a). "package" and "bundle" appear nowhere (R40, R12, R13) |
| AC86 | The Book panel at 400 px and 1280 px | Opened | At 400 px each row stacks with the labels What, We saw, Link; nothing is clipped; `scrollWidth` equals the viewport; each link has a 44 px target (R40) |
| AC87 | Plan page for (a) Lowest price, (b) Fastest; (c) after "Change stay" | Shown | (a) and (b) Under the R13 line, the plan's `whyText`, identical to its comparison cell. (c) The line is gone (R41) |
| AC88 | Plan page with 1-stop out and nonstop back, at (a) 400 px and (b) 1280 px; (c) a one-way plan at 400 px | Shown | (a) Above the Flight table: "Out · Wed Feb 24 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m" and a "Back · …" line in the same pattern; the table is still there; the hint "Swipe the table to compare flights →" shows only when alternatives are open. (b) No summary lines. (c) The Out line only (R42) |
| AC89 | Fixture hotel H, one window: non-refundable $500 and refundable $550 (free until Feb 18), both passing every check; the Lowest price plan uses the $500 offer | Comparison and Plan page are shown | The Free cancellation cell reads "No", sub "+$50 for a refundable rate here, free to cancel until Feb 18"; the Plan page Stay table's cancellation cell reads "Non-refundable" with the same sub. Without a known deadline the sub is "+$50 for a refundable rate here". _(amended, L7-D1)_ Totals, plan order, the R20 line and How we picked are identical to a run without the $550 offer (R43) |
| AC90 | AC89 changed: (a) the $550 offer fails a check still on (e.g. its room name gives Separate beds "no" with Separate beds on); (b) only a different hotel is refundable (+$10); (c) the plan's stay is refundable; (d) Free cancellation only on; (e) the refundable offer is in another stay window; (f) the real recording `tests/recorded/real-liteapi-rates.json` mapped | Shown | (a)–(e) The cell is plain "No" (or "Yes, until …" in (c) and (d)); no "+$" text. (f) Every mapped stay carries `hotel_id`, and a hotel with both an NRFN and an RFN offer, if the recording has one, gives the fact; no new provider call is made (R43) |

**Loop 7 (2026-11-19).** Multi-city rows run with `ITINERA_MULTI_CITY` on in the test settings, on fixtures and a hand-made Ignav one-way stub; no live call. Every earlier AC still passes with the switch off and on.

| # | Given | When | Then |
|---|---|---|---|
| AC91 | (a) "Seattle to Lisbon March 3-10, 2 adults". (b) "Seattle to Lisbon Feb 24 to Feb 27, 2 adults". (c) "Boston to Osaka April 10-20, 2 adults". (d) "Seattle to Lisbon Mar 3-10, 1 adult, $3000". (e) "Lisbon and Rome …", "lisbon and rome …" | Submitted (keyword parser) | (a)–(d) One destination, dates read (Mar 3 – 10, Feb 24 – 27, Apr 10 – 20), `unsupported` null, no "2 destinations" note; (d) budget $3,000. (e) As AC4 and the PM-4 test today: Rome flagged, "not supported yet" (R44) |
| AC92 | T3-shaped fixture: 4 flights, all 1 stop and every F3/F4 check passes; the fastest is 14 h each way; the others take 22–26 h (fail only F2 at 1.5×); plus one at 28 h 40 m (over 2× = 28 h) | Plans are built | No plans; R8 offers "Allow journeys up to 2× the fastest" with its plan count and price. Applied: plans built only from the 22–26 h flights (never the 28 h 40 m one); Good to know has one "Long journey out: … (our usual limit is 21 h 00 m)" / "Long journey back: …" item per direction over the limit; the applied note "Showing plans with journeys up to 2× the fastest · Undo". With F2 and F3 both failing on every flight: one pair row "Allow journeys up to 2× the fastest and connections up to 6 h". The default F2 is still 1.5 (R45) |
| AC93 | (a) "Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between". (b) "… Lisbon then Porto, Mar 3 – 10, 2 adults" (no split). (c) (b) answered "4 in Lisbon, 3 in Porto". (d) The same texts through a recorded Claude reading | Submitted | (a) `cities` [Lisbon 4, Porto 3], both `read`; `between` [flight, `read`]; `destination` Lisbon; no questions. (b) Questions "How many nights in Lisbon and in Porto?" (≤ 4 answers, the even split first, each adding up to 7, each city ≥ 1) and "How will you get from Lisbon to Porto?". (c) Nights set; the between question remains. (d) The same `cities` and `between` (R46) |
| AC94 | (a) "… Lisbon and Porto … take the train between". (b) "… Lisbon and Porto … we'll drive". (c) "… we'll make our own way to Porto". (d) No transport words. (e) (d) with each of the three answers | Submitted, then the brief is validated | (a), (b) `between` ground, `read`, no between question. (c) self, `read`. (d) The between question "How will you get from Lisbon to Porto?" with the helper line and exactly "Add a flight" · "Train or bus" · "We'll arrange it" (2 travelers; "I'll arrange it" for 1), none pre-selected; `validateBrief` refuses the brief until it is answered. The stored modes are only `flight`, `ground` and `self`. (e) flight / ground / self. Never a mode no one said or picked (R47) |
| AC95 | (a) "Lisbon, Porto and Paris …". (b) 2 cities with 0 nights in one. (c) 2 cities, 22 nights. (d) A one-way 2-city trip. (e) "Lisbon and Rome …". (f) Any 2-city text with the switch off | Submitted | (a) "Up to 2 cities for now. Plan two of them here, or plan each part as its own trip." (d) "Two-city trips start and end at home for now." (b), (c) "Not supported yet" with the reason. No search in (a)–(d). (e) Rome named as not in the prototype, "not supported yet". (f) Exactly today's AC4 result; `/api/search` refuses a 2-city brief with a 400 (R48, R49) |
| AC96 | AC93 (a) brief, stub sources counting calls; then the same with `between` ground | The search runs | Flights: 3 one-way searches, Seattle → Lisbon Mar 3, Lisbon → Porto Mar 7, Porto → Seattle Mar 10; then 2 (no Lisbon → Porto). Stays: Lisbon from the first flight's landing date to Mar 7, Porto from the second flight's landing date (or Mar 7 for ground) to Mar 10. Every call passes the cost guard; with Ignav's daily cap at 2 calls left, the search stops before any call and says so, as the single-city cap does. Build notes state the calls per search (R49) |
| AC97 | Fixture: per leg, 3 good flights at different prices; Lisbon and Porto with 3 good stays each; one Lisbon stay cheaper only for a window that the cheapest first flight doesn't give | Plans are built | One plan, Lowest price = the lowest total over every valid combination (checked by brute force in the test); each part passes its checks; the R20 line "Fastest, Best located and More comfort aren't built for two-city trips yet."; the note "Priced as 3 one-way flights. One ticket for the whole trip can cost less; we didn't search for one." once ("2 one-way flights" for ground). A first flight landing on Mar 7 with 1 night in Lisbon gives no plan with that flight (R50) |
| AC98 | (a) Nonstop soft; Seattle → Lisbon has a nonstop, Lisbon → Porto has none. (b) Walkable on; anchors differ per city | Plans are built | (a) Nonstop kept for the first flight and the return; set aside for Lisbon → Porto only, with "No nonstop flights from Lisbon to Porto for your dates; showing flights with 1 stop." (b) Each stay's minutes are to its own city's anchor (R50) |
| AC99 | (a) Nonstop hard; no nonstop Lisbon → Porto. (b) Every Porto stay fails S2 | Plans are built | (a) No plans; "Nonstop only ruled out every flight from Lisbon to Porto."; R8 offers "Allow 1 stop" with plan count and price; applied, it applies to every flight. (b) "No stay in Porto passed our checks." and the R23 line names Porto (R51) |
| AC100 | AC96's runs | The run record is read | Each flight leg (route, date, calls, looked, passed) and each city's stay windows are in it; a single-city run's record has the same fields as before (R52) |
| AC101 | (a) AC56's brief and stays (pets not stated). (b) The same with every stay saying pets "no". (c) AC58's second case. (d) AC57 (a) | Plans are built | (a) Blocking line "No stay we found confirms pets are allowed."; R8 row "Include stays that don't say if they allow pets"; How we picked "Stays: LiteAPI doesn't say if they allow pets (2)". (b) "Every stay we found says no to pets."; no "Include…" row. (c) "Include stays that don't say if there are separate beds". (d) How we picked "No stay confirms a kitchen, so we included stays that don't say." "Requiring pets", "if they have pets" and "confirms kitchen" appear nowhere (R53) |
| AC102 | AC63's flights, plus 2 flights the source marks as separate tickets | How we picked and How we pick are shown | "Flights: risky connection: 3 may be on separate tickets (mixed airlines), 2 on separate tickets, 1 airport change, 1 too short, 2 over 5 h"; the Connections row has the separate-tickets sentence (R53) |
| AC103 | A PM-10 plan with (a) 1 child; (b) 2 children | Comparison and Book panel are shown | Good to know (a) "Child priced as an adult (may cost less)" (b) "Children priced as adults (may cost less)". The Book panel Flight row has the matching full sentence. The comparison has no full sentence (R53) |
| AC104 | Any search where a step finishes with 0 passed | Searching is shown | The line reads exactly "None passed. Next we'll show why, and any change that would work."; "changes that would work" alone appears nowhere (R53, R38) |

**Loop 8 (2026-11-19).** With `ITINERA_MULTI_CITY` on in the local backend, sample data for Seattle ⇄ Lisbon ⇄ Porto. Example: "From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3–10 2027, me and my wife". View models in `tests/loop8.test.js`; page rows in the Playwright check.

| # | Given | When | Then |
|---|---|---|---|
| AC105 | The example without transport words; then answered "Add a flight" | Check your trip is shown | Chips in R54 order: "Seattle → Lisbon → Porto → Seattle", "Lisbon · 4 nights, Mar 3 – 7", "Porto · 3 nights, Mar 7 – 10", dates, travelers, "Near Chiado (Lisbon)", "Near Ribeira (Porto)". The between question has exactly "Add a flight →" · "Train or bus →" · "We'll arrange it →", none pre-selected, and "Plan it"/Find plans doesn't run before an answer. The answer starts the search; afterwards the chip reads "Lisbon → Porto: flight" (outline) and tapping it reopens the three answers (R54) |
| AC106 | The example with (a) flight; (b) "we'll make our own way to Porto" | Searching is shown | (a) Rows in order Read your trip, Flight to Lisbon ("Seattle → Lisbon · Wed Mar 3"), Places to stay in Lisbon, Flight to Porto ("Lisbon → Porto · Sun Mar 7"), Places to stay in Porto, Flight home, Build plans. (b) A row "Lisbon to Porto", Checked "—", Passed "Not searched: you arrange it", no pulse (R55) |
| AC107 | (a) flight; (b) self | Plans are shown | (a) Row ids exactly `total, why, flight:0, flight:1, flight:2, bags, stay:0, stay:1, class, reviews, cancel, warnings, prices`; the only buttons are in `tfoot`; class, reviews and cancellation cells have one line per city led by "Lisbon"/"Porto"; the one-way note "Priced as 3 one-way flights. …" shows exactly once on the page. (b) `flight:1` is replaced by `between` with "Not in this plan" / "You arrange it"; the notes have "Priced as 2 one-way flights. …" and the no-transport note; the sub says "two flights and two stays" (R56) |
| AC108 | (a) Every flight `cached`, ages 3 h and 5 h. (b) Flight types differ. (c) Sample mode | Prices checked is shown | (a) One line "Flight prices: seen 5 h ago". (b) One line per flight: "Flight to Lisbon: …", "Flight to Porto: …", "Flight home: …". (c) "Sample data", sub "As if: flights seen …, stays seen …" (R56) |
| AC109 | The plan page for (a) flight; (b) self | Shown | (a) Header "Seattle to Lisbon and Porto, Mar 3 – 10"; the Journey has the Sun Mar 7 change-day row with the Porto flight; the Flights table has 3 row groups with subs "To Lisbon · …", "To Porto · …", "Home · …"; the Stays table has a row per city, led by its name, under "To your place"; the breakdown has a row per part. (b) The change-day row reads "Get to Porto on your own (not in this plan)"; the breakdown has "Lisbon to Porto: Not included (you arrange it)"; no Porto flight row group (R57) |
| AC110 | The Book panel for (a) flight; (b) self; (c) both at 400 px and 1280 px | Opened | (a) 5 rows numbered 1–5: three flights first (to Lisbon, to Porto, home), then the Lisbon and Porto stays; the five-parts lead. (b) 4 rows, the four-parts lead and "Not booked here: Lisbon to Porto on Sun Mar 7 (you arrange it)." (c) No page-wide horizontal scroll; every button and link ≥ 44 px; no row label truncated (R58) |
| AC111 | The switch off | Every single-city screen (Home, Check your trip, Searching, Plans with 1–3 plans, no-plan, Plan, Book) | Identical to before Loop 8: the earlier ACs pass unchanged, and a 2-city text gets AC4's result (R59) |

**R3-3 date panel (decision #55).** D-numbers are `docs/design/dates-fix.md` §5; exact visuals there. Today = 2026-11-19 in every row.

| # | Given | When | Then |
|---|---|---|---|
| AC112 | "From Seattle, a week in Lisbon sometime in late february or early march with my wife" (keyword reader and a recorded Claude reading) | Read | `dates.window` 2027-02-20 → 2027-03-10, `quote` "late february or early march", `label` "late February or early March"; nights 7 `read`; chip "Late February or early March · 7 nights"; question "Which week in late February or early March?" (D1) |
| AC113 | AC112 | The dates question and the chip menu are shown | Both show the header `From "late february or early march" · 7 nights` and exactly 4 weeks: Feb 20 – 27, Feb 24 – Mar 3, Feb 27 – Mar 6, Mar 3 – 10, each with its weekday sub ("Sat to Sat · 7 nights") (D2) |
| AC114 | (a) "a week in late February". (b) "late Feb to early March". (c) "between late February and mid March". (d) No nights said | Read | (a) 2 weeks, Feb 20 – 27 and Feb 24 – Mar 3. (b) Window Feb 20 – Mar 10. (c) Feb 20 – Mar 20. (d) 7 nights, header ends "7 nights (our guess)" (D3, D4) |
| AC115 | AC112, Weeks mode | Tap "Feb 27 – Mar 6" | Dates Feb 27 – Mar 6, 7 nights, mark `set`; the window is kept; panel closed; chip "Feb 27 – Mar 6 · 7 nights" has focus; the dates question is gone; reopening shows that week as current (D5) |
| AC116 | Chip menu, Calendar mode, nights unknown | Tap Feb 20, then Feb 25, then "Use these dates" | One grid; after the first tap "Sat Feb 20 → tap the day you come back."; after the second "Sat Feb 20 – Thu Feb 25 · 5 nights"; "Use these dates" sets them and closes (D6) |
| AC117 | Calendar, nights 7 | Tap Feb 20 | Feb 27 is proposed (dashed), the line reads "Sat Feb 20 – Sat Feb 27 · 7 nights. Tap another day to change the return.", "Use these dates" is enabled (D7) |
| AC118 | Calendar, start Feb 20 | (a) Tap Feb 15. (b) Tap Mar 20 (28 nights). (c) Clear | (a) Start Feb 15, end cleared or re-proposed. (b) No end; "Up to 21 nights for now." (c) Panel cleared; the brief unchanged until "Use these dates" (D8, D9) |
| AC119 | The dates chip menu and the dates question, any trip | Inspected | No `<input type="date">` in either (D10) |
| AC120 | Keyboard only | Open the chip, "Pick exact dates", arrows, Enter twice, Tab, Enter; then reopen and Esc | Dates set without a mouse; day buttons have labels like "Saturday, February 20, 2027, start"; Esc closes with no change and focus returns to the chip (D11) |
| AC121 | (a) 400 px. (b) 1280 px. (c) Dark theme with a range | Calendar shown | (a) One month, day targets ≥ 44 px, `scrollWidth` = 400. (b) Two months side by side. (c) Start, end, band and window shading are all visible through the theme tokens, and none relies on colour alone (D12, D13) |
| AC122 | Any day | Calendar shown | Today and past days are disabled; "‹" can't reach a month before the current one (D14) |
| AC123 | "Seattle to Lisbon, 2 adults" (no window, no dates) | Check your trip | The question "When are you going?" with the Calendar inline; as the last question its button reads "Find plans →", and using it starts the search (D15) |

**R4-1 walkable and R4-2 flight timeline (decision #56).** Fixtures only.

| # | Given | When | Then |
|---|---|---|---|
| AC124 | (a) "… walkable hotel". (b) "… within walking distance of the city center". (c) "… very walkable". (d) "… ideally walkable". (e) "… we love walking" | Submitted, read by the Claude intake (one recorded reading per text). _(Amended per decision #58: the keyword reader is the fallback only and is not held to this AC.)_ | (a)–(c) Walkable on, `read`, hard; (b) the anchor is the city's anchor, `read`; (c) also `prefs.walk_max_min` 10 with `walk_said` "very walkable". (d) `read`, soft. (e) `inferred`. The prompt names these wordings (R61) |
| AC125 | Walkable soft; anchor Chiado; stays A (22 min walk, 10 min transit, $400) and B (40 min walk, 17 min transit, $300); none ≤ 15 min walk | Plans are built | Every plan uses A, never B; the note "No stays within a 15 min walk of Chiado for your dates; showing stays up to a 30 min walk."; A's cells read "about 22 min walk to Chiado", with no "by transit" anywhere in the comparison (R61) |
| AC126 | AC125 with walkable hard; then the second R8 row applied | Plans are built | No plans; R8 rows "Allow up to a 30 min walk from Chiado" (1+ plans, built on A) and "Allow stays up to 30 min by transit from Chiado". After the second: B may appear; its stay reads "about 40 min walk, about 17 min by transit" and Good to know "Not walkable: about 40 min walk to Chiado". `config.version` differs from before R61 (R61) |
| AC126b | A recorded Claude reading of "… very walkable" with `walk_max_min` 10, `walk_said` "very walkable"; stays at 8, 14 and 25 min walk; then the same with walkable soft and only the 14 and 25 min stays | Plans are built | First: only the 8-min stay; chip `Walk to Chiado · up to 10 min (you said "very walkable")`. Second: the fallback ceiling is 20 min, so plans use the 14-min stay and never the 25-min one; the note reads "No stays within a 10 min walk of Chiado for your dates; showing stays up to a 20 min walk." With `walk_max_min` -1 the AC125 numbers (15 / 30) hold. The schema-limits test still passes (R61, decision #57) |
| AC126c | AC126b's brief (walk limit 10, "very walkable") | The traveler opens the walk chip and picks "Up to 20 min walk" | The menu lists 5, 10 (current, "(you said "very walkable")"), 15 (our usual), 20 and 30 min walk, then "Up to 30 min by transit" and "Any distance (no walk check)", each a ≥ 44 px menu item reachable by ↑ ↓ / Enter. After the pick: the chip reads `Walk to Chiado · up to 20 min (you set it)`, solid; the run uses 20 with a fallback ceiling of 40; there's no number input in the menu (R61) |
| AC127 | A plan with out SEA 7:05 am Wed Feb 24 → EWR 3:15 pm (UA 1288), layover 4 h 15 m, EWR 7:30 pm → LIS 8:15 am Thu Feb 25 (UA 64); back nonstop | Plan page | The Out table has exactly 5 rows in order: Depart (Wed Feb 24 · 7:05 am · Seattle (SEA) · United UA 1288 · its flight time), Arrive (Wed Feb 24 · 3:15 pm · Newark (EWR)), Layover (4 h 15 m · Newark (EWR)), Depart (Wed Feb 24 · 7:30 pm · Newark (EWR) · UA 64), Arrive (Thu Feb 25 · 8:15 am · Lisbon (LIS)); caption "Out · Seattle → Lisbon · 17 h 10 m, 1 stop". The Back table has 2 rows. Every Depart/Arrive row shows its day (R62) |
| AC128 | Layovers with (a) a terminal change; (b) an airport change JFK → EWR; (c) a layover past midnight; (d) a 5 h 25 m connection after "Allow connections up to 6 h" | Plan page | The Layover row's details read (a) "change terminals" (b) "change airports: JFK → EWR" (c) "overnight", and the next Depart shows the new day (d) "longer than our usual 5 h" (R62) |
| AC129 | The AC127 plan with 2 other plans; at 400 px and 1280 px | Plan page | Fare for the party, bags, the price-checked label and "View on <source> ↗" are under the timeline; "Flights from your other plans" lists the other flights with Choose, and choosing one updates the total and redraws the timeline (R11); at 400 px every day, time and airport is readable with `scrollWidth` = 400, the R42 summary is above, and every link and button is ≥ 44 px (R62) |
**Loop 10 (2026-11-19, decision #57).** Recorded or hand-made Claude readings only; no live call.

| # | Given | When | Then |
|---|---|---|---|
| AC130 | The request schema; a recorded reading with every `prefs` field "not said" (-1 / "" / false) | Built; read | The `schema-limits` test passes with unions ≤ 12 and optional properties ≤ 24, and `prefs` adds no union and no optional property. The brief's prefs are all unset, and the effective thresholds equal `good-criteria.json`'s, so every earlier AC passes unchanged (R63, R65) |
| AC131 | Readings: (a) "very walkable" → `walk_max_min` 10, `walk_said` "very walkable"; (b) "walkable" with `walk_max_min` -1; (c) `walk_max_min` 90; (d) `walk_max_min` 10 with `walk_said` "" | Read, then plans built (stays at 9 and 12 min walk) | (a) Chip `Walk to Chiado · up to 10 min (you said "very walkable")`, outlined; only the 9-min stay passes. (b) Up to 15 min, no quote; both pass. (c) 15 and the note "We used our usual 15 min walk." (d) Ignored: 15 (R63, R64, R66) |
| AC132 | Lisbon with areas incl. Alfama. Readings: (a) `area` "alfama", `area_said` "near Alfama"; (b) `area` "eiffel tower"; (c) no area | Read, plans built | (a) Chip `Near Alfama (you said "near Alfama")`; distances, the walk check and the R20 phrase use Alfama's coordinates from `places.json`. (b) `area` dropped to the city anchor, with the note `We measure distances to Chiado, not "eiffel tower", for now.` (c) Chiado, no chip quote. No reading field carries coordinates (R63, R65) |
| AC133 | Readings: (a) "affordable luxury" → 4, said "affordable luxury"; (b) "5-star luxury" → 5; (c) Claude off, "luxury" | Read | (a) Chip `Hotel class 4★ or more (you said "affordable luxury")`. (b) 5★. (c) 4★ from the keyword map, chip `(read by keywords)` and the AI-unavailable note once (R66, R67) |
| AC134 | Readings: (a) "a week around Valentine's day" → window 2027-02-10 → 02-18, quote "around Valentine's day"; (b) a 90-day window; (c) a window ending before today | Read | (a) The R60 weeks fit that window; the chip quotes it. (b), (c) Rejected: the keyword reading (or the dates question) is used, with the note "We used our usual reading of your dates." (R64) |
| AC135 | Readings: (a) "long layovers are fine if it's cheaper" → `max_layover_min` 480; (b) "short connections please" → 180; (c) "2 stops is fine" → `max_stops` 2; (d) "fastest route possible" → `journey_ratio` 1.25; (e) "red-eyes and early flights are fine" → `any_hour` true | Plans built on fixture flights | (a) A 7 h layover passes F3; How we picked "Connections up to 8 h (you said …)"; R8 never offers "Allow connections up to 6 h". (b) A 4 h layover fails F3, counted under "connection over 3 h". (c) A 2-stop flight passes F1. (d) A flight 1.4× the fastest fails F2; "Allow journeys up to 2× the fastest" is still offered. (e) F4 off; a 05:30 departure passes. Each value shows on its chip with its quote (R65, R66) |
| AC136 | Readings: (a) "great reviews only" → `min_review` 9.0; (b) "carry-on only" on a 10-night trip; (c) "we're bringing skis" on 4 nights | Plans built | (a) A stay at 8.6/10 fails S2; the review count rule (≥ 50) is unchanged. (b) Checked bags off: no checked-bag estimate, bags "Carry-on only…". (c) Checked bags on (R65) |
| AC137 | (a) "tight connections are fine, 30 min is ok". (b) Any reading that sets every pref to an extreme in bounds | Plans built | (a) F3 minimums stay 60 / 90 min; the R17 note "We keep at least 60 min for connections (90 min if you change terminals or go through immigration)." (b) Prices, bag estimates, price labels and ages, freshness thresholds and the cost-cap settings are byte-identical to a run with no prefs (R64) |
| AC138 | The same text read (a) by a Claude reading with `walk_max_min` 20 and (b) by keywords only (Claude off) | Read | (a) 20, `(you said …)`; the keyword map's 15 is not used. (b) 15 `(read by keywords)` (R67) |
| AC139 | AC131 (a), then the traveler picks "20 min" in the walk chip menu; then edits the text and taps Find plans (R34 re-read) | Plans built | The run uses 20; the chip is solid and reads `… up to 20 min (you set it)`; the re-read keeps 20 (set on the page) and re-reads the other prefs (R66, R67) |
| AC140 | Any Claude reading with prefs; a stub counting Anthropic calls | Read, then searched | Exactly 1 Anthropic call per reading (plus R34's at most 1 per edited search). Input tokens grow by ≤ 1,000 against the recorded pre-Loop-10 request. The run record holds `prefs` (value, quote, source) and the effective thresholds with `config.version` (R68) |


## 8. Out of scope (v0)

- Booking and payments (hand-off only); multi-city, more than one stay, > 6 travelers, > 21 nights; rental cars, trains, buses.
- Packages of any kind (decision #21).
- Activities and restaurants; alerts, saved trips, accounts, sharing, loyalty, visa/insurance advice.
- Affiliate links and the Stay22 fallback (decisions #20, #22); "Compare on …" links (#26).
- Public access and its limits: Kamal is the only user for now (#24).
- Weighted comfort scoring; airline reliability, fare flexibility and airport convenience scores. (Loop 1's More comfort orders by stars, then reviews, then price; it is not a weighted score.)
- Loop 1 cut list: checking "boutique", "quiet", views, rooftop and other unlisted stay wishes (only flagged, R17); amenities from LiteAPI `facilityIds`; a Flexible (free-cancellation) plan type (backlog P1); changing the 2 h / 10 min / 1.3× margins.
- Loop 2 cut list: ranking by a soft wish when it can be met only in part (no weights, decision #8 style); soft cabin, dates or budget; re-searching other dates or airports from the R8 line; relaxations of three or more checks at once; changing F3/F4 defaults.
- Loop 4 cut list: new LiteAPI endpoints (facility names, §9 Q12); amenities from free text or photos; an "Arrive before" that applies to one direction only; per-night price caps; booking a chosen number of rooms; changing S3.
- Loop 5 cut list: the Book panel redesign (L4-D3, next UI loop); the "Stays that passed" mirror when flights block; a re-read on every pause (only once, at search); a Flexible plan type or refundable-rate hint (§9 Q11).
- Loop 6 cut list: a Flexible plan type or a swap to the refundable rate (PM-7, Kamal); a refundable fact from a different hotel; price alerts or re-checking prices from the Book panel; D-17 … D-24 polish.
- Loop 7 cut list: any multi-city UI (Loop 8); alternatives (Fastest, Best located, More comfort) and swaps for 2-city trips (Loop 9); 3+ cities; trains, buses, ferries or car hire between cities (§9 Q13); open-jaw or multi-city tickets; different travelers per city; flexible dates per city; changing the F2 default (§9 Q14); turning the switch on in the deployed service.
- Loop 8 cut list: Fastest / Best located / More comfort columns and swaps for 2-city trips (Loop 9); editing the city order on the page; a per-city budget; searching trains or buses.
- Loop 10 cut list: an AI judge of fit (§9 Q17); AI-set minimum connection times, plan margins, airport buffers, occupancy or bathroom rules (defaults or facts); the model giving coordinates, prices, times of real flights or links (decision #9); per-city areas before Loop 7 merges.
- RL (decision #3). Visuals (Designer); providers and architecture (Engineer).

## 9. Open questions

| # | Question | For | PM recommendation |
|---|---|---|---|
| Q1 | ~~Data sources and platform~~ | Kamal | Resolved at gate #1 (decisions #18–#22) |
| Q2 | Does LiteAPI give mandatory fees, review counts and bathroom type? | Engineer | Bathroom type: often missing (live test dropped 79 of 80 stays); resolved by the S4 default (decision #39). Missing fees → "excl. possible local fees" |
| Q3 | ~~Accept the §3 thresholds, the 1.3× cap and the 2 h / 10 min margins as v0 defaults?~~ | Kamal | Resolved: spec approved at gate #1 (#27) |
| Q4 | ~~Activities in the itinerary?~~ | Kamal | Resolved: later (spec approved at gate #1, #27) |
| Q5 | Which v0 sources give per-item links (`item_url`) and which only pre-filled search? E.g. Aviasales links are fetched only on click and expire after 15 min (architecture §3.1). | Engineer | Use `item_url` where given, `search_url` otherwise; fetch on click where the source requires it. If a source gives neither, its offers can't be shown (AC30c). |
| Q6 | (Loop 1) What does "luxury" mean? (a) 4★ or more, `inferred`; (b) 5★ only | PL (Kamal may override) | (a): common usage spans 4–5★, a 5★-only check plus walkable can empty the results, and More comfort still surfaces a 5★ when the budget allows; the chip is one tap to 5★ |
| Q7 | (Loop 1) Extend decision #8 with a third alternative type, More comfort, capped by the budget (not 1.3×) when a budget is given? Options: (a) yes; (b) yes but with the 1.3× cap; (c) no, keep two types | Kamal | (a): it is the only change that gives T1 a second plan with today's data, and spending headroom is what Kamal's question implies. (b) is the fallback: T1 likely still gets a 4★→5★ or better-rated upgrade within $3,374 |
| Q8 | (Loop 2) R24: add flight-threshold relaxations (connections up to 6 h, any hour) and two-change rows to R8? Options: (a) yes, both; (b) the single relaxations only (T3 still gets no plan); (c) neither, only the R23 line | PL (stands in for gate #1, decision #40) | (a): with today's data it is the only way T3 reaches a plan, defaults stay as they are, the traveler chooses, and the plan says what was relaxed. It follows the existing S1/S2 threshold relaxations |
| Q9 | (Loop 4) R25: add the R8 rows "Include stays that don't say if they have <wish>" and "Don't require <wish>", and let soft wishes accept not-stated stays before being set aside? Options: (a) yes; (b) treat not stated as yes everywhere, with a warning (like decision #39 for bathrooms); (c) no change (live dead end stays) | PL (decision #40) | (a): a hard wish stays hard until the traveler taps, the plan says what isn't confirmed, and no stay with a stated "no" ever appears. (b) is simpler but would show "pet-friendly" plans nobody checked |
| Q10 | (Loop 5) R34: one more intake call (Claude Haiku, about $0.0005) when an edited trip is searched. Options: (a) once at search when the text changed; (b) on every pause while typing; (c) never (keywords after any edit, today) | PL (no cap change; within $2/day) | (a): it fixes the silent loss for about $0.0005 per edited search; (b) costs 10× more for chips that keywords already show |
| Q11 | Free cancellation: live T1's Lowest price stay is non-refundable, but the same hotel is refundable for +$50 (until Feb 18). In T2 all 3 plans are non-refundable, and a 4★ refundable stay costs +$10. Options: (a) PM-7 Flexible plan type (extends decision #8, Kamal); (b) a fact in the Free cancellation cell: "No · refundable at this hotel for +$50" (no new plan or swap); (c) nothing | Kamal for (a); PL for (b) | (b) next UI loop: one true fact about the plan's own hotel, small, no change to #8; (a) later if Kamal wants plans built around flexibility |
| Q12 | LiteAPI already returns `facilityIds` on each hotel. Turning them into parking, pets, kitchen and A/C needs LiteAPI's facility list (`/data/facilities`), fetched once and saved as a fixture. Options: (a) yes, the PL fetches it once (one data call, expected free; confirm); (b) no | Kamal (decision #35: any new call) | (a) after Loop 4, if the Loop 4 metric shows most must-haves "not stated" |
| Q13 | (Loop 7, decision #52) Trains or buses between cities (Lisbon → Porto is usually a train). Searching them needs a new source and maybe a paid account. Options: (a) not now: the traveler picks "Train or bus (we don't search these yet)", the plan leaves that day free and says so; (b) find a rail source (new account, decision #35) | Kamal | **PL (decision #54): goes to Kamal; the PL recommends not now.** (a) for phase 1–2; revisit when 2-city trips are live and the between answers (§6 Loop 7) show how often ground is picked |
| Q14 | (Loop 7, live T3) F2 (journey ≤ 1.5 × the fastest) blocked 15 of 24 T3 flights. Options: (a) a one-tap relaxation only, "Allow journeys up to 2× the fastest" (R45); (b) also change the default, e.g. a floor of 1.5× or fastest + 3 h, whichever is larger; (c) nothing | PL for (a) (a relaxation, like R24 under #45); Kamal for (b) (a gate #1 default) | **Resolved (decision #54): (a) yes; the default stays 1.5×.** (a) now. (b) wouldn't help T3: a floor of fastest + 3 h is only larger than 1.5× when the fastest is under 6 h, so it matters for short hops (e.g. a 1 h Lisbon → Porto flight, where 1.5× = 1 h 30 m). Revisit (b) with the Loop 7 between-city data |
| Q15 | (Loop 7) If Ignav has no one-way search, the per-leg plan can't be priced live. Options: (a) stop and report; the PM re-plans phase 1 (e.g. round trip home ↔ city 1 + a one-way between, if Ignav allows); (b) Travelpayouts one-way cached fares with no Ignav live check | Engineer reports; PL decides; Kamal if it adds calls | (a): don't guess; the code already cites Ignav's one-way docs, so this is likely moot |
| Q16 | RL hooks: ORCHESTRATION "Product facts" says every run logs an arm, its propensity, critic score and rating. None of these is in the code (RL is out of scope, decision #3, which wins). Options: (a) log-only fields in a later backend loop (`team_config: { id: "v0-default", propensity: 1 }`, `critic_score: null`, `rating: null`), no randomization; (b) leave them out until RL starts | PL | **Resolved (decision #54): (a) yes, in a later backend loop (L7-T2).** (a), small and free; it keeps the run log ready for off-policy evaluation. Backlog L7-T2, not scheduled |
| Q17 | (Loop 10) An AI judge of fit: one more Claude Haiku call per search that reads the shortlisted stays against free-text wishes ("quiet", "boutique", R17 notes) and flags or ranks them. About 3–5k tokens, about $0.001–$0.003 per search (≤ about $0.30/day at 100 searches), within the caps. Options: (a) not now; (b) a Loop 11 trial behind a switch, judging only, never changing prices or checks | PL (a new paid call per search: decision #35, Kamal if the PL prefers) | (b) after Loop 10: it turns R17 notes into something the plans use, at a small, capped cost |
