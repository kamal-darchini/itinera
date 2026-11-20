# Build notes: Loop 8 (multi-city screens)

_Engineer B · 2026-11-19 · spec §2.10 R54–R58, AC105–AC111 · design `docs/design/multi-city.md` §B (L8-D1 … L8-D5) · result contract from Engineer A (`src/curation/multi.js`, part events `dd3e045`)_

## Summary
- **The screens for a 2-city trip are built.** They cover Check your trip, Searching, the Plans comparison, the Plan page and the Book panel. They sit behind the existing switch: `ITINERA_MULTI_CITY` stays off (R59 is the PL's). With the switch off, every single-city screen is unchanged (AC111).
- **R54, Check your trip:**
  - Chips run in this order:
    1. the route ("Seattle → Lisbon → Porto → Seattle")
    2. one chip per city ("Lisbon · 4 nights, Mar 3 – 7", or "Lisbon · ? nights" as an outline)
    3. the between chip (solid when read from the text, an outline when tapped)
    4. dates and travelers
    5. one anchor chip per city ("Near Chiado (Lisbon)")
    6. the rest, as today
  - A city chip opens the nights split; the between chip reopens the three answers.
  - Questions run where → when → who → nights split → between, with the A1 helper line. The last answer starts the search.
- **R55, Searching:** "Finding plans for your Lisbon and Porto week.", then one row per part in trip order, each with a route/date or anchor/window sub-line.
  - Rows follow the orchestrator's part events (`step:'part'`, `part:'leg:out' | 'city:<key>' …`). A row with no event is filled from `result.parts` when the result arrives.
  - A hop with no flight is an ash row: "Lisbon to Porto", "—", "Not searched: you arrange it" / "Not searched: train or bus".
- **R56, the comparison:**
  - Row ids are exactly `total, why, flight:0, flight:1|between, flight:2, bags, stay:0, stay:1, class, reviews, cancel, warnings, prices`.
  - Hotel class, reviews and cancellation are two-line cells led by the city; PM-9's sub sits under its own city's line.
  - Bags has a sub line per flight.
  - Good to know items are led by their part.
  - Prices checked shows "Flight prices: seen 5 h ago" (the oldest age) when every flight has the same price type, and one line per flight when the types differ. Sample mode: "As if: flights …, stays …".
  - The sub line reads "three flights" or "two flights". The notes run one-way pricing first, then no-transport, then the rest.
  - "See this plan →" stays in `tfoot`.
- **R57, the Plan page:** a new `renderMultiPlan`; the 1-city page and its R62 timeline are untouched.
  - Header "Seattle to Lisbon and Porto, Mar 3 – 10", with a meta line naming both stays.
  - The Journey includes the change day ("Fly TP 1948 to Porto" / "Get to Porto on your own (not in this plan)").
  - Flights are one table with a row group per flight ("To Lisbon · UA 1288 · UA 64"), and the phone summary has one line per flight.
  - Stays have one row per city, under "To your place".
  - The price breakdown has a row per part.
- **R58, the Book panel:** 5 numbered rows (4 without the between flight): the flights first, then the stays.
  - The lead says five or four parts.
  - Without a between flight, the panel adds "Not booked here: Lisbon to Porto on Sun Mar 7 (you arrange it)." (or "(train or bus)").
  - It has its own note, and `max-height:min(1100px,85vh)` with scrolling.
- **Cost:** none. No deploy and no paid calls. In live use the cost is R49's (Ignav 3 calls, or 2 with train/bus; LiteAPI ≤ 8); this loop adds no call.
- **Tests:** 274 pass, also the image-build way. `npx tsc --noEmit` and `npx next build` pass. `dist` is rebuilt.

## What changed (files)
| Area | Files |
|---|---|
| View models (new) | `src/curation/present-multi.js`: `multiParts`, `multiComparisonTable`, `multiWhy`, `multiWarnings`, `multiPlansSub`, `multiNotesOrder`, `multiPlanHeader`, `multiFlightGroups`, `multiFlightSummary`, `multiStayRows`, `multiBreakdown`, `multiJourneyRows`, `multiBookPanel`, `multiSearchRows`, `multiSearchTitle` |
| Page | `src/ui/app.js`: city/anchor chips (`cityChips`), the city and anchor chip menus, the question helper line, part-keyed progress, Searching rows, `cmpCell` lines, the multi branch of `renderPlans`, `renderMultiPlan` (new). `src/ui/styles.css`: one block at the end |
| Backends | `src/ui/backend-local.js`: the 2-city sample search with the same part events (`searchMulti`), off unless `opts.multiCity`. `src/ui/backend-remote.js`: a 2-city brief may search (the server refuses one while the switch is off) |
| Shared, small | `src/curation/present.js`: `sawText` exported. `src/intake/parse.js`: the 2-city questions moved after "who" (R54 order). `src/curation/multi.js`: `makeWindow` renamed `legWindow`, so the prototype can bundle it (a name clash with `normalize.js`). `scripts/build.mjs`: the two modules, plus a prototype-only dev flag |
| Tests | `tests/loop8.test.js` (7 tests, AC105–AC111) |

**The prototype's dev flag:** `dist/itinera-prototype.html?multicity=1` turns on 2-city reading and the sample search in that page only, so the screens can be checked. Without it, the prototype behaves as before. It doesn't touch the live switch.

## How each AC is tested
| AC | Test (`tests/loop8.test.js`) and browser check |
|---|---|
| AC105 | Between question text, helper and three labels with none pre-selected; question order; chip and menu code. Browser: chips in order, the city chips as outlines until split, "Two things to check." |
| AC106 | Part rows and sub-lines, concurrent part events, rows filled from the result, the self/ground row. Browser: rows pulse per part |
| AC107 | Row ids for flight and self, city-led lines, notes order and count, the sub line, the between row text |
| AC108 | Oldest-age single line, per-flight lines when types differ, sample "As if", part-led Good to know |
| AC109 | Header, meta, change day (flight and self), 3 or 2 flight groups, stay rows per city, "To your place", breakdown rows |
| AC110 | 5 or 4 rows in order, both leads, "Not booked here" for self and ground, the note, the CSS cap |
| AC111 | The switch off: AC4's result and no 2-city read in the local backend; all earlier tests still pass |

**Headless Chrome, `?multicity=1`, sample data, 400 px and 1280 px, flight and self:**
- I clicked through Check your trip → Searching → Plans → Plan → Book.
- No page-wide sideways scroll and no console errors.
- At 400 px nothing is under 44 px. At 1280 px only the usual desktop text links are under 44 px.
- The Book panel scrolls inside its 85vh cap at 400 px, as designed.
- Single-city regression in the browser: Plan page, Book panel, date panel and Find plans are unchanged.

## Decisions I made
- **No new components:** two-line cells are `<span class="mline">` lines inside a normal cell, and Searching sub-lines are a `<small>`.
- **Good to know merges items per part**, e.g. "Flight to Lisbon: fare excl. bags, overnight".
- **The city's stay window in Searching** comes from `result.parts[].windows` once known. Before that it shows the trip dates for that city.
- **The why line** for 2 cities lists each flight's stop and any non-refundable stay ("Lowest total. Trade-off: 1 stop to Lisbon, 4 h 15 m in Newark; …").
- **The keyword fallback** reads the two cities but not the nights split or the hop (decision #58: that is the Claude reader's job), so on the prototype the split question appears even when the text gives it. With Claude in live mode it doesn't.

## Known gaps
- L9 (the alternative columns, "Same" per line, swaps per flight) isn't built. The layouts take it without change.
- The No-plan page for 2 cities uses A's `blockingSentence`/`deadEndLine` part names. Its "Flights that passed" section (R31) is hidden, because the 2-city result has `legs`, not `flights`.
- `scripts/check_prototype.py` has no 2-city pass yet; it runs the single-city flows.
