# Build notes: Loop 3 (intake fixes and plan-screen polish)

_Engineer B · 2026-11-19 · backlog PM-4, PM-3, Designer loop-2 D-3, D-4, D-5, D-25 · spec R1, R2, R4, AC4 · built in parallel with loop 2 (Engineer A)_

## Summary
- **PM-4, a second place in any case:** "lisbon and rome", "lisbon then madrid", "to rome and lisbon" and "lisbon & rome" now give "Not supported yet" plus "We read 2 destinations: Lisbon and Rome.", the same as the capitalized form. A lower-case place we don't have as the only destination ("seattle to rome") or as the origin ("from rome to lisbon") is named and asked about. The Claude intake flags it the same way. The keyword reading is now a floor, so if the model leaves a place out, the place is still flagged.
- **PM-3, "for two":** "for 2" or "for two" through "for six" reads as that many adults, marked `read`, so there's no travelers question. It is not read that way for "for 2 nights", "for 2,500", "for 2 to 3", "for 4-star", or when children are named.
- **D-3, hotel class cell:** it shows "4★" as the main text and "as listed on StaySite" as the small grey subline, in both the Plans comparison and the Plan › Stay table. "Class not listed" stays on one line. `classText` (the full honesty label) is unchanged.
- **D-4, swipe hint:** on phones, "Swipe to see all three plans →" now sits right-aligned directly above the comparison table instead of under Details. The table fades over its last 24 px while it can still scroll right. The fade (class `.more`) goes when you reach the end. Nothing changes on desktop.
- **D-5, Checked bags switch:** it now shows the real state. On a trip of a week or more it reads "On · assumed for a week or more". Turning it off sets `{on:false, mark:'set'}`. The Assumed chip then drops "checked bag", and the bag is no longer priced. The label is now "Checked bag for each traveler".
- **D-25:** `scripts/check_prototype.py` now uses the loop-1 copy and the 2-tap flow, and it checks the loop-3 items.
- **Cost:** none. No deploy, no paid calls, no new packages.
- **Tests:** 157 pass (144 before), also when run the way the image build runs them. `npx tsc --noEmit` and `npx next build` both pass.

## What changed (files)
| Item | Files |
|---|---|
| PM-4 keywords | `src/intake/parse.js`: `findLowercasePlaces` (new), called at the end of `findUnknownPlaces` |
| PM-4 Claude | `lib/intake/index.ts`: `mergePlaces` (new), used by `applyReading`. `lib/intake/schema.ts`: one prompt line about lower-case names |
| PM-3 | `src/intake/parse.js`: `forParty` (new) plus one branch in the Who block. `lib/intake/schema.ts`: one prompt line |
| D-3 | `src/curation/present.js`: `classCell` (new). The class row in the comparison uses it, and `stayRow` adds `class_cell`. `src/ui/app.js`: one line in `stayRowHtml` |
| D-4 | `src/ui/app.js`: hint moved above `#cmpScroll`, `canScrollMore` and `updateScrollFade` (new). `src/ui/styles.css`: one block at the end |
| D-5 | `src/intake/parse.js`: `checkedBagsSwitch` (new), used by `finishBrief`. `src/curation/normalize.js` (`computeBags`): an opt-out by hand drops the assumed bag. `src/ui/app.js`: `switchState` (new), switch label and state |
| D-25 | `scripts/check_prototype.py` |
| Tests | `tests/loop3.test.js` (8), `tests/phase1/loop3.test.ts` (5) |

These edits stay away from Engineer A's areas: `checks.js`, `engine.js`, `pick.js`, `fewerPhrase`, the relaxation rows, the rail and nav, and the 44 px CSS. In `app.js`, `present.js` and `styles.css` they are new functions or single lines. One possible merge point: the hint line now sits right after the `notes` line in `renderPlans`, and B3 may touch that line too.

## How each item is tested
| Item | Test (file › name) |
|---|---|
| PM-4 | `loop3.test.js`: PM-4 lower-case second place (8 phrasings); sole destination or origin; ordinary words (incl. T1–T3) are not places. `phase1/loop3.test.ts`: model leaves "rome" out; lower-case name → Title Case, known second city kept; nothing added when there is none; prompt line; keywords path with paid calls off |
| PM-3 | `loop3.test.js` › "for 2" … "for six"; not-a-party cases |
| D-3 | `loop3.test.js` › D-3 (comparison cell, Stay table cell, honesty label unchanged, page uses the split cell) |
| D-4 | `loop3.test.js` › D-4 (hint before the table in the page, CSS rules, `canScrollMore` on/off/end/no overflow) |
| D-5 | `loop3.test.js` › D-5 (switch state, opt-out → brief and bag price, back on, short trip, asked in text, page label) |
| D-25 | Dry run, below |

**Checked in headless Chrome at 400 px and 1280 px.** I used a throwaway CDP script in my scratchpad, because Playwright isn't installed. On a freshly built `dist` page:
- No console errors, and no page-wide horizontal scroll at 400 px.
- At 400 px the hint is at y=456, above the table at y=469. The fade is on, and off at the end of the table.
- The class cell reads "4★ / as listed on StaySite".
- The switch reads "On · assumed for a week or more", and then "Off", with the chip reading "1 carry-on each".
- The lower-case "lisbon and rome … for two" shows the not-supported note and 2 adults.

## D-25 dry run
- Playwright isn't installed here, and I didn't install it (brief). The script parses (`ast.parse`).
- Every value the script checks was confirmed on the page with the CDP driver, except two: the PM-5 cursor checks (they need real key presses) and the D-11 focus ring (headless focus differed).
- The flow it now follows:
  - Lisbon: 2 taps.
  - Osaka: 1 tap, straight to the search.
  - Denver: 2 taps, "Two ways to go." with $724 and $854.
  - AC28b sets the switch before answering, because the answer starts the search.
- It also finds Google Chrome on a Mac. Failing that, it uses Playwright's own Chromium.
- Run it with: `npm run build:prototype && python3 scripts/check_prototype.py`.
- The R20 "why only 2" line is checked by its start only, because Engineer A is changing its end (D-2).

## Decisions I made
- **Lower-case places are flagged only next to a city we know** ("lisbon and X", "to X and lisbon", "seattle to X", "from X to lisbon"), and only when no word of X is on a stop list ("back", "relax", "the", months, numbers, family words, and so on). Treating every lower-case word as a possible place would flag ordinary sentences. A false positive is recoverable: picking one destination clears it.
- **The Claude reading can't drop a place the keywords found.** `mergePlaces` adds the keyword parser's unknown places and known extra cities to `other_places`, de-duplicated. The model's own origin and destination are never added as extras.
- **"for N" is skipped when children are named** ("for four with 2 kids"), because N could be the whole party. The existing rule (kids → 2 adults, guessed) applies. Only 2–6 are read: "for one" is rare, and over 6 is past R4.
- **D-5 opt-out drops the bag from the price, not only from the chip.** If the switch said Off while we still priced a checked bag, that would be the same contradiction. F5 still assumes a bag at 7 nights or more until the traveler says otherwise.
- **`classText` is unchanged**, and `classCell` is added next to it, so the honesty label and AC45 tests stay as they were.
- **`dist/itinera-prototype.html` was not rebuilt in the commit.** The build script doesn't run on its own, and a generated single file would conflict with loop 2's build. The PL should run `npm run build:prototype` after the merge.

## Known gaps
- The stop list in `findLowercasePlaces` is fixed. An unusual word after "lisbon and" (e.g. "lisbon and fado") will be flagged as a place; the traveler clears it by picking a destination.
- The Stay table row on a phone is still tall because of the stay name and room cells, not the class cell.

## For the PM to file
- D-5 changes how F5 is applied: a checked bag is assumed from 7 nights unless the traveler turned it off. Please confirm this in the spec.
- PM-4 wording for a lower-case unknown is the same as PM-1 ("We read 2 destinations: …"). No new copy.
