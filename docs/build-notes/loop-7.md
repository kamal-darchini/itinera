# Build notes: Loop 7 (multi-city phase 1, backend), plus the P0 intake fix, L7-1 and the date window

_Engineer A · 2026-11-20 · Spec §2.9 R44–R52, AC91–AC100 (AC92 is Engineer C's) · decisions #52, #58 · copy `docs/design/multi-city.md` §A, `docs/design/copy-loop-6-7.md` (L7-D2)_

## Summary
- **Shipped first, each on its own:**
  - `7227e56`, L7-1: "Lisbon March 3-10" is one destination.
  - `643ced4`: the 2-city reading went behind the switch, and main was green again.
  - `85d1039`, the P0 intake fix: the schema has 0 unions, `fromWire`, the API error is logged, and travelers see a plain note.
  - `06b064b`: the date window as real dates.
  - `1d369ab` + `8f1ba68`: the rev 00020 merge and its window follow-up.
- **This commit, multi-city phase 1, behind `ITINERA_MULTI_CITY` (default off; `deploy.sh` sets it false on every deploy).**
  - With the switch off, nothing changes for the traveler. A 2-city text gives AC4 exactly as today, and `validateBrief` (so `/api/search`) refuses a 2-city brief.
  - **Reading (decision #58):** the Claude template `multi_city` (cities in order, nights per city, between mode) carries the meaning in its field descriptions.
    - The keyword fallback only finds the two cities and asks the rest: "How many nights in Lisbon and in Porto?" and "How will you get from Lisbon to Porto?" (Add a flight · Train or bus · I'll / We'll arrange it), with the helper line. It never guesses a mode.
    - Validation refuses a 2-city brief whose mode no one said or picked.
  - **Search:** one Ignav one-way search per leg (`POST /api/fares/one-way`, from the docs, against a hand-made stub), and one LiteAPI search per city window. A daily-cap pre-check stops before any call when the legs don't fit.
  - **Curation (`src/curation/multi.js`, new):**
    - F1–F5 per leg, with F2 against that leg's fastest; S1–S5 per city, against that city's anchor.
    - The soft fallback is per leg and per city.
    - Lowest price is the cheapest valid combination, checked by brute force in the test. A city left with fewer than 1 night is not a plan.
  - **Notes:** "Priced as 3 (2) one-way flights…", the ground/self note with the change day, and "Fastest, Best located and More comfort aren't built for two-city trips yet." The counts line is per flight and per city.
  - **No plan:** the first part with no good option is named ("Nonstop only ruled out every flight from Lisbon to Porto." / "No stay in Porto passed our checks."). The existing R8 rows are tried on the whole trip, and the R23 line names the part.
  - **Run record:** one `flight_leg` step per leg (route, date, calls, looked, passed) and one `stays_city` step per city (windows, failed windows). A 1-city run record is unchanged.
- **Also in this commit:**
  - L7-D2: `ZERO_PASSED_TEXT` now reads "None passed. Next we'll show why, and any change that would work."
  - The between chip reads "Lisbon → Porto: train or bus (not searched)".
- **Tests:** 259 pass (244 before), also image-build style. `tsc` and `next build` pass. At 400 px the page width stays at 400 on every screen, with no console errors.

## Calls per 2-city search (R49)
| Source | 1 city today | 2 cities, flight between | 2 cities, ground / self |
|---|---|---|---|
| Ignav | 1 | **3** (one per leg) | **2** |
| LiteAPI | ≤ 2 windows × 2 (hotel list + rates) = ≤ 4 | ≤ 2 windows per city × 2 cities × 2 = **≤ 8** | ≤ 2 + 2 = **≤ 6** (city 2 has one window: the change day) |
| Anthropic | 1 reading | 1 (unchanged) | 1 |

- **Extra LiteAPI calls, the same as for 1 city:** one hotel-types lookup per server instance per day (cold cache); the city-name fallback list when the radius query is empty; one PM-11 retry per timed-out call.
- **Measured in AC96 (stub):** Ignav 3; LiteAPI 5 (2 windows × 2, plus the types lookup).
- **Caps (unchanged):** Ignav's 200 calls a day stop 2-city searches at about 66 a day. The pre-check refuses a search that wouldn't fit before its first call. Every call still goes through the cost guard, and the kill switch is unchanged. No new source, no cap change.

## How each AC is tested
| AC | Test |
|---|---|
| AC91 | `tests/hotfix-l7-1.test.js` (L7-1) and `tests/loop7.test.js` › AC95a–e (Rome named, not supported) |
| AC93 | `tests/loop7.test.js` › AC93 (keyword fallback asks); `tests/phase1/loop7.test.ts` › AC93d / AC94 (Claude fills nights and mode) |
| AC94 | Claude modes flight / ground / self in `phase1/loop7.test.ts`; the question, its three answers, the helper and "I'll"/"We'll" in `loop7.test.js` › AC93; a refused unanswered brief in `phase1/loop7.test.ts` › AC95f |
| AC95 | `loop7.test.js` › AC95a–e, AC95f; `phase1/loop7.test.ts` › AC95f (Claude block ignored with the switch off; `validateBrief` refuses) |
| AC96 | `phase1/loop7.test.ts` › AC96 (the Ignav bodies, the stay windows, the call counts, ground → 2 calls; the cap leaves 2 calls → blocked before any call) |
| AC97 | `loop7.test.js` › AC97 (brute force, L2 only with flight B, D never used, the notes, ground / self) |
| AC98 | `loop7.test.js` › AC98a, AC98b |
| AC99 | `loop7.test.js` › AC99a (applied to every flight), AC99b |
| AC100 | `phase1/loop7.test.ts` › AC100 |

**Changed tests:**
- `tests/phase1/loop6b.test.ts`: the R38 copy (L7-D2).
- The 7a tests were replaced by the loop 7 ones (spec names: `cities` / `between[]`, `ground`, final copy).
- `tests/find-plans.test.js`: in the merge follow-up, it takes the second offered week instead of a hard-coded date.

## Decisions I made
- **Decision #58 applied to my own 7a code:** the keyword regexes for nights per city and the between mode are gone. Claude fills the template, and the fallback asks. One small fact check stays in code: "one way" with 2 cities → not supported (R48).
- **The between answers use the final copy** (multi-city.md §A1), not the spec's PM draft; that's the PL's instruction. The value is `ground`, not `train`.
- **Engine helpers are exported, not changed**, so Engineer C's `engine.js` work merges cleanly: `countDrops`, `blockingCheck`, `relaxStep`, `expandPerWish`, `pairLabel`, `deadEnd`.
- **Where a source can't do one-way:** with Travelpayouts as the round-trip source, the one-way legs use Ignav when its key is set. Sample data has one-way legs for Seattle → Lisbon → Porto → Seattle, and stays for Porto.
- **Stay windows per city follow the single-city rule:** the most common landing days, up to `ITINERA_STAY_WINDOWS_PER_SEARCH`, built from every searched flight (not only the ones that pass).

## Known gaps
- **The Ignav one-way response shape is assumed** (round-trip itineraries with `outbound` only). It is marked VERIFY and needs one live call when Loop 8 turns the switch on.
- **The page doesn't render 2-city results yet** (Loop 8). With the switch off the page never sees one.
- **Keyword fallback:** "4 nights in Lisbon and 3 in Porto" with no dates reads the trip as 4 nights; the nights question then offers splits of 4. Claude reads it right; per #58 I didn't add a rule.
- **In AC96, the stub's Lisbon hotels stand in for Porto too.** That test counts calls; plan quality is tested in `loop7.test.js`.
