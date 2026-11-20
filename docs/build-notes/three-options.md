# Always 3 options, with caveats (decision #65)

**Summary.** Each search now returns Lowest price plus 2 alternatives whenever the offers give at least 3 different flight + stay combinations. An alternative that misses one of our usual rules still shows up, and says what it misses on a caveat line. The rules that used to block alternatives (≥ 2 h faster, ≥ 10 min closer, the 1.3× cap) are now preferences: plans that meet them come first. The existing per-search Haiku layout call picks the 2 alternatives and can rewrite the caveat lines. That call already existed, so this adds **no new LLM call**. When the call fails, a fixed order is used. One extra Ignav search in a better cabin runs only when the intake reading sets the new `upgrade` pref (#64), so the cost is **+1 Ignav call on those searches only, $0 otherwise**. Two-city trips get a better-hotel plan and a fewer-stops (or faster) plan from offers already found, with no new calls. No deploy, no paid calls in tests. **Kamal to decide:** nothing blocking. See "Known issues" for the 2-city layout call.

## What was built
- `src/curation/options.js` (new): candidates `more_comfort`, `best_located`, `fastest`, `upgrade`, `nonstop`, `free_cancel`, plus runner-ups `other_1..4` (the next lowest totals) so 3 distinct combinations always make 3 plans.
  - **Pools.** Offers that passed every check come first. After them come *near misses*: offers that miss exactly one preference check (F1, F2, F4, S1, S2 or a non-hard toggle). A fact or safety check (link, price, fare, S3 party fit, S4 bathroom, F3 connection) never makes a near miss. A near miss is never Lowest price, and its `misses` and `caveats` name the check it misses.
  - **Caveats.** Each one comes from facts: "Only 40 m faster, both ways combined", "Only 4 min closer to Chiado", "About 18 min walk to Chiado, over the 10 min you asked", "1 stop more than you asked", "$500 over your budget".
  - **Choice.** `chooseOptions`: the keys the layout call asked for, then candidates that meet our rules, then those with caveats, in the R19 order (a better cabin goes first when it was asked for), then runner-ups. A flight + stay already shown is never repeated.
- `engine.js`: builds the candidates in `evaluate` (so the live-check re-pick sees them too). `result.options` holds every candidate, and `result.upgrade` and `result.upgrade_flights` hold the better-cabin search. `pickPlans` is unchanged and still feeds `fewer` (the R20 line, which now shows only when fewer than 3 plans exist).
- `lib/layout.ts` and `src/curation/layout.js`: the template gains `alternatives` (up to 2 option keys) and a `caveat` string on each `why_lines` item. The model sees Lowest price plus every candidate with its `caveats` (runner-ups are left out). `checkLayout` drops unknown keys and `cheapest`. Caveat lines go through the same "no number not in the summary" check as the why lines. The orchestrator then calls `applyLayoutChoice`.
- **Better cabin.** The intake pref list gains `upgrade` ("true" when the traveler's words or budget suggest they would pay for a better seat). It reads into `brief.prefs.upgrade_interest` and shows as a chip, "Also show a better cabin", that the traveler can change. `upgradeCabin()` steps one cabin up (economy → premium economy → business → first). The orchestrator runs that one Ignav search alongside the main search and logs it as the run step `upgrade_flights` (`calls: 1`, cabin). If it fails, only that option is lost.
- `multi.js`: `multiAlternatives` builds:
  - **More comfort:** the most comfortable stay per city for the same dates.
  - **Fewer stops (else Fastest):** per leg, the fewest stops and then the shortest journey that lands on the same day, so each city keeps its dates.
  - **Best located, then runner-ups,** to fill. The same near-miss rules apply, and caveats are prefixed with the city ("Lisbon stay: …").
- Copy: `whyText` and `multiWhy` cover the new keys (a negative difference reads "−$30"). A plan's caveat leads its "Good to know" cell (`planWarnings`, `multiWarnings`). No change to `flightTable`, `stayTable` or `app.js`.

## When nothing passes every check (rev 00044 follow-up)
Live case: SEA→LIS, Feb 24–27, 1 adult. Ignav returned 11 flights and all failed F3: 5 "may be on separate tickets (mixed airlines)", 3 too short, some also F2 or F4. The search ended at the dead-end screen.
- **Mixed airlines becomes a caveat.** When the only F3 problem is mixed airlines with no stated ticketing (`f.f3_mixed_only`, set in `checks.js`), the flight can be an alternative. It carries the caveat "Mixed airlines: may be separate tickets; if one flight is late, the next may not wait. Check with the airline before booking." The check id stays `F3`, so the "How we picked" counts don't change.
- **Closest plans.** When no plan passes every check, `buildClosest` in `options.js` picks up to 3 plans:
  - **Which flights qualify:** only flights whose failures are all F2 (up to the widest "Allow journeys up to N×" row, 2× today), F4 or mixed airlines. The stay must pass every check.
  - **Order:** the fewest failures first, then the lowest total, then a different flight before a different stay.
  - **What the traveler sees:** the first plan is shown as Lowest price, with its caveats at the top of "Good to know". The header line reads "No plan passes every check. These come closest; each says what it misses." It is shown through `fewerLine`, the line under the Plans title.
  - **Still computed:** the blocking check and the "Try this" rows.
- **Still excluded:** too-short connections, airport changes, stated separate tickets, unknown fares, and toggles the traveler set. If nothing else is left, the dead-end screen shows exactly as before.
- **Where it doesn't run:** relaxation trials and set-aside trials. They only count plans that pass every check.
- **2-city trips (Polish 5):** `multiClosest` in `multi.js` uses the same rules per part: up to 5 usable flights per leg (fewest failures, then cheapest) and the 2 cheapest passing stays per city window; other flight sets before other stays. Each caveat names its part ("Flight home: mixed airlines, …"). A leg with no passing flight takes its stay windows from its usable flights. The blocking part and the "Try this" rows are still computed; the dead end shows only when a part has no usable offer. Tests: `tests/phase1/multi-closest.test.ts` (Kamal's Lisbon → Porto shape, the flight home fails F3).
- **Polish 5 (calm closest pages):** a shorter mixed-airlines caveat; "Good to know" puts the caveat on its own line and an "Also close" column with the same caveat says "Same caveat"; "Also close" heads are ash; the Plan page shows the caveats under the why line; the first plan's why line says "Comes closest" (never "Lowest total"); sub-lines say "closest first"; "Mixed airlines" is capitalized at the start of a cell.

## Run and test
- `npm test`: 356 pass. The new tests are in `tests/phase1/three-options.test.ts` and cover 3 plans from 3 combinations, the caveat lines, a failing offer never as Lowest price, the layout choice and its checks, schema sizes, the upgrade search only when warranted (stubbed Ignav, which counts 2 Ignav calls), and Kamal's 2-city text shape.
- Twelve older tests were updated, because they asserted "never padded to 3" (R19) or exact plan counts. Each now asserts the new third plan and its caveat.
- **Schema sizes:**
  - Layout template: 0 unions, 9 properties (was 7), 0 optional, 2,782 characters (guard < 5,538).
  - Intake: 0 unions, 0 optional, 4,978 characters. The `upgrade` pref is one more enum value, not a new property.

## Known issues
- **2-city trips don't use the layout call yet.** The orchestrator never called it for multi-city, so they use the fixed order. Wiring it in is small, but it would add the Haiku call to 2-city searches.
- **Some better-cabin fares are dropped.** A better-cabin fare that lands on a day whose stay window wasn't searched is dropped. Pricing it would cost extra LiteAPI calls.
- **The keyword fallback never sets `upgrade`.** Per #58 it stays simple, so without Claude there is no extra search.
- **Swaps:** they offer parts of the plans that are shown, not all candidates.
- **R20 "Only N plans" line:** it now shows only on thin data (fewer than 3 distinct combinations).

## Next
- Watch a live run's `layout.plan.alternatives` and caveat lines on Kamal's Lisbon → Porto trip.
- Optionally pass `options` to the 2-city layout call.
