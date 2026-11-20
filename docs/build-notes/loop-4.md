# Build notes: Loop 4 (stay wishes, rooms, times and budgets, honest reasons, address)

_Engineer · 2026-11-20 · Spec §2.3 R25–R29, AC55–AC64 · Decision #49 (Q9 yes; Q10's re-read is loop 5, not built here)_

## Summary
- **L4-1 Stay wishes the source can't confirm (R25).** Each stay now carries a yes / no / not stated value for every wish (breakfast, separate beds, parking, pets, crib, accessibility, kitchen, A/C).
  - **LiteAPI, no new call:** breakfast comes from the board type (BB/HB/FB/AI = yes, RO = no) and separate beds from the room name ("Twin" = yes, "King"/"Double" = no, "Double or Twin" and "1 Twin" = not stated). Everything else is not stated. The sample data keeps its own yes/no.
  - **Checks:** a wish passes only on yes. How we picked counts "Stays: no pets" apart from "Stays: LiteAPI doesn't say if they have pets", and "missing a must-have" is gone.
  - **R8 rows (§9 Q9):** "Include stays that don't say if they have <wish>" and, for must-haves, "Don't require <wish>". Both apply through the existing `set_toggle` path.
  - **Soft wishes:** the fallback first lets in stays that don't say ("No stay confirms kitchen for your dates; showing stays that don't say."), and only then sets the wish aside.
  - **A plan with an unconfirmed wish says so:** "Pets not confirmed: ask the hotel" in Good to know, and "Ask <stay> about pets before you book." in the Book row.
  - **The R23 line for stays** now ends "Try other dates or change a stay wish."
  - **Must-haves have per-item strength:** "a kitchen would be nice" = soft, "we need parking" = hard, "with our dog" = pets, guessed (soft).
- **L4-2 Rooms (R26).** LiteAPI is asked for ceil(adults ÷ 2) rooms in the same rates call, one occupancy each. Adults are spread evenly and each child goes to the emptiest room.
  - The price is the offer's total for all rooms; one room's price is never multiplied.
  - A hotel with no offer for the full set of rooms is not shown.
  - The room reads "2 rooms · <name>".
  - "two rooms" for a party that fits one room becomes an R17 note.
- **L4-3 Times and budget forms (R27), in both readers:**
  - "leave after 10am" / "no flights before 8am" → Depart after (read); "back by 6pm" / "arrive before 6pm" → Arrive before (read); soft wording makes either soft; "no early flights" → 08:00, guessed.
  - Chips read "Depart after 10 am (both flights)", with a hard / soft / off menu.
  - "$1,500 per person" → $3,000 for 2, guessed, with a note. "$300 a night" → no trip budget, and an R17 note quoting it.
  - The Claude schema gains one `loop4` block: times, `budget_kind`, `budget_said` and `soft_must_haves`. Older readings without it keep the keyword values.
- **L4-4 Honest F3 reasons (R28).** The How we picked line is split by cause: "3 may be separate tickets (mixed airlines), 1 airport change, 1 too short, 2 over 5 h". The checks and relaxations are unchanged.
- **L4-5 Address (R29).** The area is the district, else LiteAPI's street address ("20 Rua Sousa Martins"), else "Address not listed"; never the city alone.
- **Cost:** none. No new provider call (board type, room names and address are already in the responses). No deploy, no paid call.
- **Tests:** 173 pass (161 before), both normally and image-build style. `tsc` and `next build` pass. At 400 px the page is never wider than 400 px on any screen.

## How each AC is tested
| AC | Test (file › name) |
|---|---|
| AC55 | `tests/phase1/loop4.test.ts` › AC55 |
| AC56 | `tests/loop4.test.js` › AC56 (count, both rows, applied: Good to know + checklist, no "missing a must-have") |
| AC57 | `loop4.test.js` › AC57 (a)(b)(c) keywords; `phase1/loop4.test.ts` › Claude soft must-haves |
| AC58 | `loop4.test.js` › AC58 |
| AC59 | `loop4.test.js` › AC59 |
| AC60 | `phase1/loop4.test.ts` › AC60a/b (stub records the request: 2 occupancies, H1 priced $900 for both rooms, H2 absent, S3 passes); `loop4.test.js` › AC60c |
| AC61 | `loop4.test.js` › AC61 (keywords, chip text); `phase1/loop4.test.ts` › AC61d (Claude) |
| AC62 | `loop4.test.js` › AC62; `phase1/loop4.test.ts` (Claude per person / per night) |
| AC63 | `loop4.test.js` › AC63 |
| AC64 | `phase1/loop4.test.ts` › AC64 (real LiteAPI recording + stubs) |

**Existing tests changed** (spec changes only):
- AC23's F3 row now reads "Flights: risky connection: 1 separate tickets, 1 too short" (R28).
- The stay-toggle test now expects `T_no:separate_beds` and `T_no:pets` instead of `T_separate_beds` and `T_must_have` (R25).

**Checked by hand** in headless Chrome on the prototype at 400 px:
- `scrollWidth` is 400 on Home, Check your trip, Searching, Plans with 1, 2 and 3 plans, Plan, the no-plan page, and a Loop 4 trip.
- The chips read "Must have: pets if possible, kitchen if possible", "Depart after 10 am (both flights)" and "Arrive before 6 pm (both flights)".
- There are no console errors.

## Decisions I made
- **A "separate tickets" cause:** a flight whose source says it is on separate tickets (sample data) is labelled "separate tickets", placed just after the spec's "may be separate tickets (mixed airlines)". The spec's four causes only cover tickets that aren't stated.
- **Wish failures are named per wish** (`T_no:<wish>`, `T_unstated:<wish>`). The blocking sentence reads "Requiring pets ruled out every stay."
- **The R8 rows reuse `set_toggle`** (`unstated_ok` and `items` on the toggle), so `app.js` needed no new apply code. The server's relaxation-id filter drops these ids, which is fine: the change travels in the brief.
- **Several rooms:** a wish is yes only if every room's rate says yes, and no if any says no.
- **Reading times:** a time without am/pm reads as pm up to 4 for departures and up to 9 for arrivals ("leave after 9" → 09:00, "back by 6" → 18:00).
- **Per-person budget with an unknown party size:** the budget is left unset rather than guessed.
- **`timeChipText` is exported from `app.js`** so the chip copy can be unit-tested.

## Outside the files the PL listed (small and additive, for the Loop 5 merge)
- **`present.js`:** besides `planWarnings`, `deadEndLine` and `bookRows`, I added cases to `noteText` (`unstated_ok`), `softAsideText` (a per-wish note), `searchNote` (wish keys), the How we picked rule lines for wish keys, and `relaxedNote` (the dynamic ids). These were needed for AC57's note and the applied-note text. No function was restructured.
- **`app.js`:** only `chipsHtml`, the chip menu and the helpers next to them (`MUST_WORDS`, `clockWords`, `timeChipText`).
- **Intake:** new functions (`readMustHaves`, `readTimesAndBudgetForms` in `parse.js`; `applyLoop4Reading` and `LOOP4_SCHEMA` in `lib/intake`). The only edit inside existing code is replacing the old must-haves block with the `readMustHaves` call, which Engineer B (PM-3, PM-4) should merge around.

## Known gaps
- **LiteAPI field names to verify on the next live run:**
  - `occupancyNumber` and `offerRetailRate` for several rooms. The single-room real recording has them; a 2-room response has not been seen live.
  - `boardType` / `boardName` values beyond RO.
  - `district` (absent in the recording, so the street address is used).
- **The R8 row ids for wishes** (`unstated:pets`, `drop:pets`) are not in `config.relaxations`, so the server ignores them in `relaxations`. That's harmless because the brief carries the change; the "Showing plans with …" note still works on the page.
- **"two rooms" for 3+ adults** gives no note: rooms are already ceil(adults ÷ 2).

## For the PM to file
- Copy review (Designer): "Requiring pets ruled out every stay.", the "separate tickets" cause label, and the How we picked line for a wish let in as not stated ("Kitchen: stays that don't say were let in (no stay confirms it).").
- PL, live check after the next deploy: one T1 search, confirming area shows street addresses and How we picked shows the split F3 line. One 3-adult search, confirming LiteAPI returns offers for 2 rooms.
