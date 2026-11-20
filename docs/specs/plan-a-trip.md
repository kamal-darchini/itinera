# Spec: Plan a trip (v0)

_Owner: PM. Status: approved at gate #1 (decision #27); revised 2026-11-15 for decisions #18–#26 and the Phase 0 review (F3, F4, stay dates); 2026-11-18 for S4 bathroom default and cabin class (decision #39); 2026-11-19 for **Loop 1** (more distinct plans, hotel class, nothing silently dropped: R16–R21, AC35–AC46; decision #42); 2026-11-19 for **Loop 2** (soft "if possible" wishes, R8 dead end, R20 suffix: R22–R24, AC44d, AC47–AC54; review `docs/reviews/loop-1-pm.md`). Data sources, price types and build plan: `docs/architecture/v0-architecture.md`. Design: v3 Studio (decision #17)._

## Summary

- **What we're building:** the traveler types their trip in one box (no chat). Itinera reads it into an editable trip brief, asks at most 3 quick questions, searches flights and stays, and shows **at most 3 complete plans** (flight + stay). The traveler can swap one part, then books each part with the provider. No payments.
- **What "good" means:** a flight passes 5 checks: ≤ 1 stop; journey ≤ 1.5 × the route's fastest; connections 60 min–5 h (90 min minimum if international or changing terminals); departs at or after 06:00 and doesn't land between midnight and 06:00; known fare with bags added (estimated if missing). A stay passes 5 checks: ≤ 30 min from where the traveler wants to be; reviews ≥ 8.0/10 from ≥ 50; fits the party; private bathroom; total incl. taxes and fees.
- **The traveler's own preferences** (e.g. "Nonstop only", "No overnight flights", "Walkable to the old town", "Free cancellation only") are one-tap toggles that add checks. No scores or weights.
- **How plans are picked:** among good options, **Cheapest good** = lowest total trip cost. Up to two alternatives, each changing one part for one reason: **Fastest** (much shorter journey), **Best located** (stay much closer) and, from Loop 1, **More comfort** (a higher-class or better-rated stay, using budget headroom). Fastest and Best located must cost ≤ 30% more; all must stay within the budget.
- **Loop 1 (2026-11-19):** a normal trip should show up to 3 distinct plans when the data allows; fewer → one plain line says why. Hotel class ("luxury", "4-star", "cheap") is read from the text; any wish we can't check ("boutique") is shown as a note, never silently dropped. Needs Kamal: extending decision #8 (§9 Q7).
- **Loop 2 (2026-11-19):** a wish said softly ("nonstop if possible", "ideally 4-star") is a preference. It filters when the data allows. When no option passes it, it is set aside with a note and never blocks the search. When nothing passes, R8 never leaves the traveler at a dead end: it can offer flight-threshold and two-change relaxations, or one plain line saying why nothing fits. Needs the PL's OK: §9 Q8.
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

## 8. Out of scope (v0)

- Booking and payments (hand-off only); multi-city, more than one stay, > 6 travelers, > 21 nights; rental cars, trains, buses.
- Packages of any kind (decision #21).
- Activities and restaurants; alerts, saved trips, accounts, sharing, loyalty, visa/insurance advice.
- Affiliate links and the Stay22 fallback (decisions #20, #22); "Compare on …" links (#26).
- Public access and its limits: Kamal is the only user for now (#24).
- Weighted comfort scoring; airline reliability, fare flexibility and airport convenience scores. (Loop 1's More comfort orders by stars, then reviews, then price; it is not a weighted score.)
- Loop 1 cut list: checking "boutique", "quiet", views, rooftop and other unlisted stay wishes (only flagged, R17); amenities from LiteAPI `facilityIds`; a Flexible (free-cancellation) plan type (backlog P1); changing the 2 h / 10 min / 1.3× margins.
- Loop 2 cut list: ranking by a soft wish when it can be met only in part (no weights, decision #8 style); soft cabin, dates or budget; re-searching other dates or airports from the R8 line; relaxations of three or more checks at once; changing F3/F4 defaults.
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
