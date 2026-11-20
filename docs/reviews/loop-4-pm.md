# PM review: Loop 4 (stay wishes, rooms, times and budgets, honest F3 reasons, address)

_PM · 2026-11-19 · Spec §2.3 R25–R29, AC55–AC64 · Build notes `docs/build-notes/loop-4.md` · Tests `tests/loop4.test.js`, `tests/phase1/loop4.test.ts`_

## Summary
- **Verdict: accepted. 10 of 10 ACs pass.** Each one is tested, and the tests match the spec's Given/When/Then. Two pass partly on code reading: AC60a (the "2 rooms ·" text in the Stays table) and AC61d (only the hard time case checks that no R17 note appears).
- **Method:** I read both test files line by line against §7. I read the code for the risky paths: `lib/providers/liteapi.ts` (`separateBedsState`, `roomOptions`, `mapLiteapiHotel`), `lib/intake/index.ts` (`applyLoop4Reading`), `lib/intake/schema.ts`, `lib/validate.ts` and `lib/orchestrator.ts`. I also ran the keyword parser locally on 30 plain phrasings (free, no provider calls). The Loop 4 tests pass locally (12 of 12; see Evidence).
- **Not verified live:** the multi-room LiteAPI answer, other board types, and `district`. The Engineer flagged all three. The PL's next live check covers them: one T1 and one 3-adult search.
- **Found outside the Loop 4 ACs:**
  - **P0:** "Seattle to Lisbon March 3-10" is refused as "2 destinations". Filed as L7-1 (spec R44, AC91), in Loop 7.
  - Five intake gaps (party words, budget forms, flight words, airport codes, the anchor note's "Sample data" wording), filed as L7-T1.
  - If the 2-room answer lacks `occupancyNumber`, 3–6 adult searches get 0 stays with no word why. Filed as L7-T3.
  - The run trace can't answer the §6 metrics. Filed as L7-T2.

## Acceptance table

| AC | Result | Evidence |
|---|---|---|
| AC55 | Pass | `phase1/loop4.test.ts` › AC55: board RO/BB/HB/none → no/yes/yes/unknown; the five room names → yes/no/unknown/unknown/unknown ("1 Twin" is one bed). The normalized stay's `wish_states` has parking, pets, crib, accessibility, kitchen and A/C `unknown`. The code (`separateBedsState`) gives "Double or Twin" = unknown and "2 doubles" = yes, as R25 says |
| AC56 | Pass | `loop4.test.js` › AC56: 0 plans; the row reads "Stays: LiteAPI doesn't say if they have pets" (2). Both R8 rows are there ("Include…" with ≥ 1 plan and a $ price, and "Don't require pets"). After applying through `setBriefField`, every plan has "Pets not confirmed: ask the hotel" in `planWarnings` and in the comparison's Good to know, and "Ask <stay> about pets before you book." in `bookRows`. "missing a must-have" appears nowhere (the test checks all the run's words; `grep` finds it in no file under `src`/`lib`). The test uses a hand-built `read` must-have, which is the same brief state the Claude reading produces |
| AC57 | Pass | `loop4.test.js` › AC57: (a) "a kitchen would be nice" → kitchen soft; plans; the exact note "No stay confirms kitchen for your dates; showing stays that don't say."; the Good to know line. (b) Only the kitchen-yes stay; no notes. (c) "we need parking" → `read`, hard. Claude path: `phase1/loop4.test.ts` maps `soft_must_haves: ['kitchen']` to kitchen soft and parking hard |
| AC58 | Pass | `loop4.test.js` › AC58: only the twin stay. Without it: 0 plans, and the row `unstated:separate_beds` "Include stays that don't say if they have separate beds" is 1 plan from $1,050 (built on the $450 not-stated stay). "Any bed setup" is there. Applied, plans use only the not-stated stay, never the double |
| AC59 | Pass | `loop4.test.js` › AC59: the R23 line ends "Try other dates or change a stay wish." and doesn't mention an airport |
| AC60 | Pass (a: room text by code reading) | `phase1/loop4.test.ts` › AC60a/b: one rates call with occupancies `[{2, []}, {1, [7]}]`. H1 is priced at the offer total ($900, not one room × 2), H2 (no offer for room 2) is absent, `room.rooms` is 2, `room.type` is "2 rooms · Family Room", and S3 passes. (b) 2 adults → 1 occupancy. (c) `loop4.test.js` › AC60c: `wishes` is ["two rooms"], and travelers are unchanged. The Stays table cell is `room.type` (`present.js` `stayRow`), so "2 rooms · …" shows there; no test renders that table for a 2-room stay |
| AC61 | Pass (d: partly) | `loop4.test.js` › AC61: (a) Depart after 10:00 and Arrive before 18:00, both `read`, with chips "Depart after 10 am (both flights)" / "Arrive before 6 pm (both flights)". (b) 09:00 soft. (c) 08:00 `inferred`. No R17 notes for any of the three. (d) `phase1/loop4.test.ts`: the Claude reading gives the same toggles; `wishes` is checked empty only for (a). The stub sets `unchecked_wishes: []`, so this proves the mapping, not the model; the prompt line (`schema.ts` loop4 rules) covers it |
| AC62 | Pass | `loop4.test.js` › AC62 (keywords): $3,000 `inferred` with the exact note; "$300 a night" → no budget and the R17 note; "under $2,500" `read`. Claude: per person and per night are mapped in `phase1/loop4.test.ts`. A Claude total budget is covered by `phase1/intake.test.ts` (budget 4000) |
| AC63 | Pass | `loop4.test.js` › AC63: 7 flights, each failing F3 first; the exact line "Flights: risky connection: 3 may be separate tickets (mixed airlines), 1 airport change, 1 too short, 2 over 5 h"; dropped 7; relaxations only `f3_360` / `f4_off`. The Engineer added a "separate tickets" cause for sources that say so (sample data). This is outside the four in R28, and accepted: it is true and comes before "may be". The Designer reviews the label |
| AC64 | Pass | `phase1/loop4.test.ts` › AC64: in the real recording, Lumen Hotel's area is "20 Rua Sousa Martins", and no area equals "Lisbon". `stayArea` gives the district first and "Address not listed" last |

## Evidence: test run
- `node --test tests/loop4.test.js tests/phase1/loop4.test.ts` on the working tree (2026-11-19): **12 of 12 pass**, 0 fail.
- The full `npm test` didn't finish in 12 minutes on this Mac while other agents' test runs were going at the same time, so I stopped it. The build notes report 173 of 173 both ways; the PL's merge run is the full check.

## Findings (filed in `backlog.md`)
1. **P0, L7-1: a city + month is read as a second city.** Seen in the local probe:
   - Wrong: "Seattle to Lisbon March 3-10, 2 adults" → "We read 2 destinations: Lisbon and Lisbon March". `unsupported: destinations`, so no search runs.
   - Same: "… Lisbon Feb 24 to Feb 27", "Osaka April 10-20", "… Lisbon Mar 3-10, 1 adult, $3000".
   - Fine: "Seattle to Lisbon, Mar 3-10" (with a comma) and "on Mar 3-10" work.
   - Likely from the lower-case second-place reading (PM-4). Spec R44, AC91. It is the first item in Loop 7, or a hotfix if the PL prefers.
2. **P1, L7-T3: several rooms can fail silently.**
   - The cause: `roomOptions` matches room N by `(r.occupancyNumber ?? 1) === N`. If a live 2-room response has no `occupancyNumber`, no room type covers room 2. Every hotel is then dropped, and the page shows 0 stays with no reason.
   - The fix: count `multi_room_missing` and say "LiteAPI had rates at N hotels, but none for 2 rooms together." The PL's 3-adult live search will tell whether it is needed.
3. **P1, L7-T1: intake gaps (keyword reader).** These matter in live mode too: the reader is the fallback and reads every edit until L5-1.
   - Party: "me and my son (6)" → 1 adult, the child dropped. "me and my two kids (5 and 8)" → 2 adults. "a baby", "an infant", "toddler" → dropped. "a couple", "me and my husband" → no travelers.
   - Budget: "3000 dollars", "4000 USD", "budget of 3k", "3k" and "2500 euros" are all dropped with no note. This breaks the "nothing silently dropped" rule (R17).
   - Flight words: "direct" and "no layovers" are dropped.
   - Codes: "SEA to LIS" → "We don't have LIS in this prototype yet".
   - Anchor note: it says "Sample data measures distances to Chiado, not "Alfama"" in live mode too. Live distances also use the one anchor, so "Sample data" is wrong.
   - Dates the reader doesn't take ("24-27 Feb", "3/3 to 3/10", "March 3, returning March 10", "April 10 for 10 nights") lead to a question, not a silent drop, so they are P2.
4. **P1, L7-T2: the run trace can't answer §6.**
   - The run record doesn't say who read the trip (Claude or keywords) or what that cost. It also lacks which soft wishes were set aside, which R8 row was applied, drops per check, the Loop 4 yes / no / not-stated shares, and rooms requested.
   - The server's relaxation filter drops the Loop 4 wish ids (`unstated:pets`), so the trace can't see that row being tapped. The change itself still reaches the search through the brief.
   - The RL fields named in ORCHESTRATION (arm, propensity, critic score, rating) are not in the code. Decision #3 (RL later) wins. Spec §9 Q16 recommends log-only fields.
5. **P2: an inferred must-have through Claude depends on the model.** "with our dog" is soft only if Claude lists pets in `soft_must_haves`. The keyword reader always makes it soft. There is no code fallback, and the risk is low: the hard case still offers the R8 rows.
6. **P1, in Loop 6 R40: the Book link for 2 rooms.** The LiteAPI link carries the party size but not the room count. The Book panel now adds "Pick 2 rooms there" (AC85 (i)).
7. **For the Designer** (from the build notes): review the copy "Requiring pets ruled out every stay.", the "separate tickets" label, and "Kitchen: stays that don't say were let in (no stay confirms it)."

## Handoff
- Status: done
- Produced: `docs/reviews/loop-4-pm.md`
- Decisions I made:
  - The "separate tickets" cause is accepted: it is true and ordered before "may be".
  - AC60a and AC61d pass on code reading for the parts no test renders. The risk is low, and their mapping is tested.
- Decisions I need: none for Loop 4.
- Next: PL, live check T1 and one 3-adult search after the next deploy (finding 2). Engineer A, L7-1 first in Loop 7.
