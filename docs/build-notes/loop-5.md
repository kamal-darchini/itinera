# Build notes: Loop 5 (what differs, what we found, plain labels, estimates, the edited trip)

_Engineer B · 2026-11-19 · spec §2.4 R30–R34, AC65–AC74 · design `docs/design/loops-4-5.md` (L4-D2, D4, D5, D7, D9, D10, D11) · backlog L5-1 · decision #49 (Q10) · plus the P0 hotfix L6-1 (R35, AC75–AC77)_

## Summary
- **L6-1 (P0 hotfix, shipped first as commit `7bc0ab0`, live as rev 00017):** the Home sample sentence is now only an animated placeholder. It is never the box's value, so it is never read and never glued onto what the traveler types. The first focus, click, tap or key leaves an empty box. "Plan it" stays disabled until there is real text. Example buttons and paste still fill the box. With reduced motion, the placeholder is static.
- **R30, what differs:** each alternative's column header says what it changes ("Other flight, same stay" / "Same flight, other stay" / "Other flight and stay").
  - A part shared with Lowest price reads "Same flight" / "Same stay" / "Same" in ash, and screen readers hear "Same as Lowest price".
  - Total, Why, Prices checked, Per person and Good to know are always shown in full.
  - Fastest's why now ends "less travel, both ways combined".
  - This is done per cell and keyed by row id, so it doesn't depend on the row order (see "Table fix" below).
- **R31, the no-plan page shows what we found:** after the "Try this" rows (or the dead-end line), "Flights that passed" when stays block, or "Closest flights" with "Misses: …" when flights block.
  - 3 rows, each with the fare, its price label and "View on …" (never "Book").
  - "Cheapest / Closest 3 of N shown." when there are more.
  - Hidden when no flight was found.
- **R32, price labels in plain words:** the row is renamed "Prices checked" and reads:
  - "Flight: seen 3 h ago" / "Flight: checked live 12 min ago" (+ " · may have changed") / "Flight: our estimate"
  - Sample mode: "Sample data", with the sub "As if: flight seen 3 h ago, stay seen 2 h ago".
  - A key line under the table explains only the types on the page.
  - "Live check on X" is now "Checked live on X, 12 min ago" everywhere.
- **R33, estimates say so:** "about 14 min walk to Chiado".
  - The Stay table sub says "our estimate" (plus a real terrain note).
  - How we pick has a "Time to your place" row.
  - $0 estimated bags read "Carry-on only, $0 (our estimate)" with no "Fare excl. bags".
  - The fare cell drops a "Fare $X" line that repeats the total.
  - One free day reads "Free day near …".
- **R34 (L5-1), the edited trip is read by the same reader:**
  - Typing still updates the chips by keywords, at no cost.
  - At Find plans (or the last answer), if the text changed since the backend last read it, it is read once more through `BACKEND.read`: Claude in live mode, about $0.0005 (decision #49), or keywords in sample mode. Fields set by hand are then re-applied.
  - If the new reading adds a question, a limit or a wish we can't check, Check your trip is shown again before searching.
  - The keyword re-read no longer replaces the text box, so the caret, selection, Cmd/Ctrl+Z history and the focus of a chip the traveler moved to all survive.
- **Cost:** no deploys and no paid calls during the build. In live use, R34 adds at most 1 intake call per edited search.
- **Tests:** 189 pass (174 after the loop-3 merge), also the image-build way. `npx tsc --noEmit` and `npx next build` pass.

## What changed (files)
| Item | Files |
|---|---|
| L6-1 | `src/ui/app.js` (`renderHome` only), `tests/home-sample.test.js` |
| R30 | `src/curation/present.js`: `differsText`, `same`/`sameOr` in `comparisonTable`, `whyText` (fastest). `src/ui/app.js`: `cmpCell` (same) and the header `<small class="differs">`. `src/ui/styles.css` |
| R31 | `src/curation/present.js`: `nearFlightsTable` (uses `failName` from `checks.js`, not changed). `src/ui/app.js`: `nearFlightsHtml` in the no-plan branch. `src/ui/styles.css` |
| R32 | `src/curation/labels.js`: `priceLabel` compact/short/live main, `priceKeyLine`. `src/curation/present.js`: `shortFreshness`, `comparisonKeyLine`, "Prices checked". `src/ui/app.js`: key line, How we pick prices copy |
| R33 | `src/curation/present.js`: `stayDistanceText`, `terrainNote`, `TIME_TO_PLACE_TEXT`, `isZeroBagEstimate`, `bagsText`, comparison bags cell, fare sub, `breakdownRows`, and one line in `planWarnings` (no "Fare excl. bags" at $0). `src/curation/journey.js`: free day(s), "about". `src/ui/app.js`: How we pick row |
| R34 | `src/ui/app.js`: `readForSearch`, `reapplySet`, `readThenSearch`, `focusSelector`, `swapAroundTextBox`, `renderTrip` keeps the box, `findPlans`, `submitHome` (`S.readText`) |
| Tests | `tests/loop5.test.js` (11), `tests/home-sample.test.js` (3). Copy updates in `tests/presentation.test.js` and `tests/sample-routes.test.js` |

The loop-4 overlap is kept small. In `present.js` the only shared function I touched is `planWarnings`, and that is one line. I didn't touch `deadEndLine`, `bookRows`, `chipsHtml`, the chip menu, `checks.js`, `engine.js`, `normalize.js`, the intake or config.

## How each AC is tested
| AC | Test |
|---|---|
| AC65–AC66 | `loop5.test.js` › AC65 (Lisbon sample: headers, "Same…" cells, full decision rows, sr text, Fastest why), AC66 (Denver: Lowest price + More comfort share the flight) |
| AC67–AC68 | `loop5.test.js` › AC67 (7 good flights, stays fail), AC68 (Osaka sample, T3 live replay `tests/recorded/live-t3-bos-kix.json`, no flights, with plans) |
| AC69 | `loop5.test.js` › AC69 (the four label forms, sample "As if", key line per type, `bannedWords`) |
| AC70–AC71 | `loop5.test.js` › AC70, AC71 (a)–(d) |
| AC72 | `loop5.test.js` › AC72 (stub backend that counts reads: 3 edits → exactly 1 more read; the read-only wish, the latest edit and the hand-set budget all kept; 0 reads with no edit) and AC72 sample mode (no fetch) |
| AC73 | `loop5.test.js` › AC73 (the box is kept, listeners wired once, focus key). In the browser: type → 1.3 s re-read → typing continues at the caret; Cmd+Z undoes across the re-read; a chip focused during the wait keeps focus |
| AC74 | Headless Chrome at 400 and 1280 px: Plans (Lisbon 3, Denver 2), no-plan flights-blocked (Osaka) and stays-blocked (Lisbon with 5★ set by hand). `scrollWidth` = viewport, nothing under 44 px at 400 px, no console errors |
| AC75–AC77 | `home-sample.test.js`, plus headless Chrome with real input: mid-animation, after it, reduced motion, Cmd+A + Delete, example button, paste |

I used a throwaway CDP driver in my scratchpad for the browser checks. Playwright isn't installed and I added no packages.

## Decisions I made
- **The re-read at search stops on news:** if the backend's reading brings a question, a v0 limit or a new unchecked wish, Check your trip shows it first, with an announcement, instead of searching. This keeps "nothing dropped unseen" (loop 1). Otherwise the search starts straight away.
- **A failed backend read at search** keeps the keyword brief and still searches. It is retried at most once per text.
- **Near-flights fare sub** is the full price label ("Seen on FareSite 3 h ago — not a quote, may have changed"), or "Sample data" in sample mode.
- **Misses** lists every failed check, de-duplicated and capitalized ("Risky connection · Leaves or lands at night · Nonstop only").
- **A terrain note that only says it is an estimate** (LiteAPI's "Itinera estimate from the map") isn't repeated after "our estimate".
- **The Home sample** is the placeholder from the start, so later visits and reduced motion show it static.

## Table fix (Kamal's P0, decision #51, `docs/design/plan-table-fix.md`, comparison part)
- **One reading order:** Total for N (sub "$X each", plus "Over your budget by $X"), Why this one, Flight, Bags, Stay, Hotel class, Reviews, Free cancellation, Good to know, Prices checked.
- **"See this plan →"** is in a `<tfoot>` row under each column, 44 px at every width.
- **Removed:** the mid-table button row, the "Details" sub-head, the Per person row, `detailsFrom` and the split, plus the `tr.subh` CSS.
- **Prices checked** is the last fact row: "Flight price: seen 3 h ago" / "Stay price: checked live 12 min ago" (" · may have changed" when stale) / "… our estimate". Sample mode reads "Sample data" / "As if: …". The key line sits right under the table.
- **"Same…" cells** fall in the flight and stay rows only (rows 3–8).
- **Not mine:** the Plan detail part of the doc ("Price checked" headers, the "Out · …" order in `flightTable`/`stayTable`) is Engineer A's, so I left it untouched.
- **Tests:** `loop5.test.js` › "Table fix" (row ids and labels, Total sub, no "Flight price"/"Stay price" outside the last row, "Same" rows, the tfoot and no Details in the page). Also updated `presentation.test.js` AC29 and `loop1.test.js` AC41 (the over-budget line is now `sub2`).
- **Browser (headless Chrome, sample data):**
  - At 400 and 1280 px, every "See this plan →" is 44 px tall, sits at the left of its own column, and none is in `tbody`. There is no "Details" or "Price source" on the page, and no sideways scroll.
  - At 400 px, nothing on the Plans or no-plan pages is under 44 px.
  - At 1280 px only the desktop text links are under 44 px, as before. The B2 rule is ≤ 980 px or touch.
  - Two style fixes: header cells align to the top, so names line up when only some have a sub-line, and the foot's label cell has no rule.

## Known gaps
- `scripts/check_prototype.py` gained L6-1, R30 header, R32 key line and R31 checks; it still needs Playwright to run (not installed here).
- The live-mode re-read was tested with a stub backend, not with Claude (no paid calls).
