# Build notes: Loop 6a (merge, PM-10 T3 root cause, PM-11 LiteAPI retry)

_Engineer · 2026-11-20 · main after `integration` (loop 2 + loop 3 + L6-1 hotfix) and loop 4_

## Summary
- **Merge:** `integration` merged into main twice: loop 3 first, then L6-1 (7bc0ab0, e9c4240). Neither merge had a textual conflict. Loop 4's intake code is in its own functions, apart from B's PM-3/PM-4 code. `dist` was rebuilt, and the rebuild matched the merged file. 189 tests pass after the merges.
- **PM-10 (T3, 1 Ignav itinerary with a child, 19 without):**
  - **Docs:** our request already matched Ignav's documented shape. `adults` and `children` are flat integer counts, `children` = ages 2–11, there is no ages field, and the docs' own family example is `"adults":2,"children":1`. So the documents offer no "right" child format to switch to: Ignav's child-fare search itself is the thin one.
  - **Fix:** every traveler with a seat is searched as an adult (`adults: 3`, no `children`). Each child's fare is then the adult fare, an upper bound that is never lower than the real price. The flight is flagged `children_priced_as_adults`, and the plan says so in Good to know: "Child priced at the adult fare: the airline's child fare may be lower" (draft copy, for the Designer).
  - **Going back:** one constant, `CHILDREN_AS_ADULTS` in `lib/providers/ignav.ts`.
  - **Logging:** the Ignav log line now shows `adults=… children=…`.
- **PM-11:** a LiteAPI hotels or rates call that times out is retried once, within a per-window budget of two provider timeouts. The retry goes through the cost guard and is counted (`retries=` in the run log and stay stats). If the retry also times out, the error reads "LiteAPI timed out twice (rates)". Non-timeout errors are not retried.
- **Cost:** none here. Live, PM-11 can add at most one LiteAPI call per timed-out call, inside the existing caps. PM-10 adds no call.
- **Tests:** 193 pass (189 after the merge), also image-build style. `tsc` and `next build` pass.

## PL: verify live (1 search)
T3 as typed ("Boston to Osaka in April, 2 adults and a 9 year old, 10 nights, nonstop if possible", with Apr 10–20 picked):
1. The log line reads `[ignav] BOS→OSA 2027-04-10/2027-04-20 adults=3 children=0: itineraries=N`, with N close to the 19 seen for 2 adults (expected more than 5).
2. The page shows plans, each with "Child priced at the adult fare: the airline's child fare may be lower" in Good to know.
3. Totals are for 3 seats: per person = total ÷ 3.
4. If `itineraries` is still about 1, the cause is not the child field. Send me the log line and I'll look next at `max_stops` and the dates.

## Tests
- `tests/phase1/loop6a.test.ts`:
  - **PM-10, request body:** the exact JSON sent for T3 (`adults: 3`, no `children`); a 14-year-old and a 1-year-old with a seat count as seats; adults-only requests are unchanged.
  - **PM-10, flag and copy:** the flights carry the flag, and the Good to know line appears.
  - **PM-11, retry then success:** two rates calls, `retries: 1`, four LiteAPI calls counted by the cost guard.
  - **PM-11, failures:** two timeouts give an error naming LiteAPI; an HTTP 500 is not retried.
- **Changed:** `tests/phase1/loop2.test.ts` › PM-8 now expects 3 adults and no `children` (PM-10).

## Decisions I made
- **Children are priced as adults rather than given a second Ignav call.** A second call would double the Ignav calls per search for families, and that cost needs your OK. Pricing high is the honest direction, and the plan says so.
- **The retry budget is per window, two provider timeouts** (30 s live). The retry only runs if at least min(1 s, half a timeout) of that budget is left.

## Known gaps
- The child-as-adult price can be higher than what the airline charges. The Book step still says to confirm the final price with the provider.
- The orchestrator still says "LiteAPI didn't respond." only when every window fails. A single failed window is logged, but the page doesn't mention it (unchanged).
