# PM acceptance review: Loop 1 (live, revision 00014)

_PM · 2026-11-19 · Build `20dda9c` · Spec R16–R21, AC35–AC46 · Evidence: live search outputs for T1–T3 (rev 00014, run by the PL) and `npm test` (144 pass, 0 fail, run by the PM on 2026-11-19)._

## Summary
- **Verdict: Loop 1 accepted.** 12 of 12 ACs pass. One wording issue on a passing AC (AC44, live T1 line) goes into loop 2 as part of the Designer's D-2 (spec R20 "Loop 2 wording", AC44d).
- **T1:** 2 plans (Lowest price $2,627, 4★ 8.1; More comfort $3,119, 5★ 9.8, "+$492"). The More comfort pick is right: it is the top 5★ stay by reviews among the 25 good stays, and it fits the $4,000 budget. Fastest and Best located correctly don't qualify. The best flight saves 9 min, not 2 h. The closest good stay is 4 min away and the Lowest price stay is 9 min away, so no stay can be 10 min closer.
- **T2:** 3 plans (Lowest price, Fastest −2 h 10 m, Best located 20 min closer). More comfort qualifies but isn't shown, as R19 says.
- **T3: 0 plans.** Making "nonstop if possible" soft (PM-6) is **needed but not enough**. Ignav returned **one** itinerary for BOS–KIX. Without the nonstop check it still fails F3 (5 h 25 min connection in Seoul on the way home) and F4 (leaves KIX at 02:15). The page then names "Nonstop only" as the blocker and offers no relaxations, a dead end. Loop 2 handles it in three parts: PM-6, the R8 dead end (R23–R24), and a check on why only 1 flight came back (PM-8).
- **Engineer's questions answered** (`docs/build-notes/loop-1.md`): (1) No, T1 should **not** say "for up to 30% more". Add a cap phrase only when the cap blocked a stay that would otherwise qualify. With D-2 the phrase becomes "for under $X" or "within your budget". (2) The over-budget sentence is approved as written.

## AC verdicts

| AC | Verdict | Evidence |
|---|---|---|
| AC35 | **Pass** | Tests: `loop1.test.js` › AC35a, AC35b/c; `phase1/loop1.test.ts` › AC35, AC35a. Live T1: `dropped` has "Stays: hotel class not listed, or under 4★" (6), so the 4★ toggle was on. `class_fallback: false`. "more than 15 min walk from Chiado" (42), so walkable was on. `per_person` 1314 = total/2, so 2 adults. Loop log: intake mark for "luxury" was `inferred` |
| AC36 | **Pass** (fixture only) | `loop1.test.js` › AC36, R17; `phase1/loop1.test.ts` › AC36. No test trip has an unchecked wish, so live doesn't exercise it |
| AC37 | **Pass** | `loop1.test.js` › AC37. Live T1: the class check dropped 6 stays and none of the 25 good stays is under 4★ |
| AC38 | **Pass** (fixture only) | `loop1.test.js` › AC38a, AC38b. Live T1 had 4★+ stays, so the fallback wasn't triggered (`class_fallback: false`, correct) |
| AC39 | **Pass** | `loop1.test.js` › AC39. Live T1 matches the rule. The good stays for the Lowest price flight, sorted by stars then reviews, start with Corpo Santo 5★ 9.8 $1,014. The plan is $3,119 ≤ $4,000. `why` = "+$492: 5★, 9.8/10 vs 4★, 8.1/10" |
| AC40 | **Pass** (fixture only) | `loop1.test.js` › AC40, AC40 (config) |
| AC41 | **Pass** (fixture only) | `loop1.test.js` › AC41 (a)–(d) |
| AC42 | **Pass** | `loop1.test.js` › AC42. Live T2: `qualified` = fastest, best_located, more_comfort. Shown: Lowest price, Fastest, Best located. `fewer` = [] and there's no R20 line |
| AC43 | **Pass** (fixture only) | `loop1.test.js` › AC43 |
| AC44 | **Pass**, with a wording issue (L2-2) | `loop1.test.js` › AC44a/b/c. Live T2: no line (3 plans). Live T1: 2 plans and one line, but it reads "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer **for up to 30% more**." `fewer[best_located].capped` is `false`, and the closest good stay is 4 min, so no stay is 10 min closer at any price. The suffix suggests spending more would help, which is false. Cause: `fewerPhrase` in `src/curation/present.js` adds the suffix to `no_closer` whether or not `capped` is set |
| AC45 | **Pass** | `phase1/loop1.test.ts` › AC45a; `loop1.test.js` › AC45b. Live: all 78 T1 stays and 81 T2 stays have `stars` 3–5, so the listed share is 100%. `classText` gives "5★ (as listed on LiteAPI)" |
| AC46 | **Pass** | `loop1.test.js` › AC46. Live T1 More comfort: `live_quote` prices, in the comparison and swaps (same flight id as Lowest price). The stay has no link because of test mode (`unlinked_test_mode: true`, decision #38), the same as every live stay, so this isn't a Loop 1 defect |
| Flow | **Pass** | `loop1.test.js` › Flow. Live T2 went straight to search (loop log) |

## Issues

| # | Issue | Evidence | Filed as |
|---|---|---|---|
| 1 | R20 adds "for up to 30% more" / "within your budget" to Best located even when no cap blocked anything (T1 live) | `fewer[1].capped = false`; line above | **D-2** (loop 2; spec R20 "Loop 2 wording", AC44d) |
| 2 | T3: "nonstop if possible" read as a hard toggle (`read`) by the Claude intake. The keyword parser would say `inferred`, but no inferred-nonstop fallback exists either | loop log; `src/intake/parse.js` l.348; `engine.js` only falls back for no_overnight and hotel_class | **PM-6, P0, M** (spec R22, AC47–AC50) |
| 3 | T3: R8 dead end. `blocking` = "Nonstop only" and `relaxations: []`, even though the only flight also fails F3 and F4. "Nonstop only ruled out every flight" is not the whole truth, and the traveler has nothing to tap | t3 `flights[0].failures` = F3, F4, T_nonstop | **L2-3** (loop 2; spec R23–R24, AC51–AC53; the same bug the Designer reported) |
| 4 | T3: Ignav returned 1 itinerary for BOS→KIX, Apr 10–20, 2 adults + 1 child, ≤ 1 stop (T1: 43, T2: 45). The request fields match Ignav's docs (`children` is a count, ages 2–11). One possible cause: we send `KIX`, not the metro code `OSA` (adds ITM, for example via Tokyo). Not verified | t3 `counts.flights.looked = 1`; `lib/providers/ignav.ts`; ignav.com/docs/one-way | **PM-8, P0, S** (Engineer diagnosis, ≤ 2 live searches) |
| 5 | `scripts/check_prototype.py` still expects the old copy and the 3-tap flow | build notes, known gaps | D-25, P2 |

## Engineer's questions (build notes, "For the PM to file")
1. **"for up to 30% more" for T1:** no. Best located gets a cap phrase only when a stay that is ≥ 10 min closer exists but costs more than its cap, the same rule Fastest follows now. I confirm the Designer's D-2 wording ("to <place>", "for under $X", where X = 1.3 × Lowest price rounded down to $5) with one change. D-2's T1 example "for under $3,415" would be false: nothing is 10 min closer at any price. So T1 reads "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer to Chiado." Spec R20 "Loop 2 wording" and AC44d are updated.
2. **Over-budget sentence** "Only 1 plan: it is over your budget by $X, so no other plan fits within it.": approved. It is plain and true, and AC41c already checks it. The Designer may still change the placement.
3. **`scripts/check_prototype.py`:** filed as D-25 (P2).
