# Build notes: Phase 0 prototype

_Owner: Software Engineer · 2026-11-15, revised 2026-11-16 (review fixes, then the P1 backlog) · Status: P1 items done, ready for review_

## Summary
- **What:** `dist/itinera-prototype.html` is one self-contained page (inline JS/CSS, Google Fonts only, no other network calls). The full flow runs on sample data: describe → read-back brief with chips → searching → plan comparison → plan detail (journey, flight and stay tables, swaps, Book).
- **Engine:** the curation code in `src/curation/` runs in the page on `fixtures/sample-offers.json`. Rules come from `config/good-criteria.json`, and no LLM is involved.
- **Sample routes:** Seattle → Lisbon gives 3 plans, $2,492 / $2,598 / $2,900, with the stay Oct 5 – 11 (6 nights, from the landing date). Denver → Mexico City gives 1 plan, $724. Boston → Osaka gives no plan; "Allow 1 stop" then gives 3 plans from $4,610.
- **Tests:** 62 unit tests (`node --test`), **62 passed, 0 failed**, named by acceptance criterion or backlog item. Headless Chrome check at 1280 and 400 px: **94 passed, 0 failed**, with no console errors.
- **P1 backlog (2026-11-16):** PM-1, D-10, D-07, D-09, D-11, D-13, D-14, D-23 and D-16 are fixed, plus the journey wording "Check-in from 2:00 pm · 6 nights." See "P1 fixes" below.
- **Review fixes (2026-11-16):** D-01 / PM-2 (stay dates, AC32), D-02, D-03, D-04, D-05, D-06, D-08 and D-12 are fixed; D-15 was fixed along with D-02. See "Review fixes" below.
- **For the PM, still open:** the international-layover rule when the source gives no flag, and the stay-date details listed under Known issues. F4 is settled by decision #29.
- **For the Designer:** three copy deviations (Deviations).

## How to run
```
node --test tests/*.test.js           # or: npm test   (Node 22, no dependencies)
node scripts/build.mjs                # rebuilds dist/itinera-prototype.html
python3 scripts/check_prototype.py --shots /tmp/shots   # headless Chrome check (playwright + Chrome)
```
To try it, open `dist/itinera-prototype.html` in a browser and tap one of the three starters. Edit `src/`, `config/` or `fixtures/` and rebuild; never edit `dist/` by hand. The build fails in four cases: two modules declare the same top-level name, the page makes a network call, it links to any host other than Google Fonts and `*.example`, or the UI uses the words "package" or "bundle".

## What's where
| Path | What |
|---|---|
| `src/curation/` | Engine (normalize → checks → pick → live check → drops → relaxations) and the table view models in `present.js`. Pure functions. |
| `src/intake/parse.js` | Keyword parser (Phase 0 stand-in for the intake LLM). Each field is marked read / inferred / default / set. |
| `src/search/sample-adapter.js` | Stands in for a provider adapter. It dates the fixtures for the brief, sets time-zone offsets per date (so DST is right) and builds pre-filled links. |
| `src/ui/` | `app.js` (renderer and wiring only), `styles.css` (from v3-studio), `template.html` |
| `fixtures/sample-offers.json` | 3 routes, 17 flights, 19 stays. Each offer has a `_why` naming the rule it exercises. |
| `fixtures/airports.json` | Cities, countries and IANA time zones |
| `tests/` | `intake`, `flight-checks`, `stay-checks`, `picking`, `presentation`, `sample-routes` |

## Fixture cases (brief deliverable 1)
| Case | Where |
|---|---|
| Cheapest good + Fastest + Best located | Seattle → Lisbon, travel Oct 4 – 11, stay Oct 5 – 11, 2 adults, $4,000, walk to Chiado |
| Fare with missing bags (estimated, "Fare excl. bags") | `lis-ua` (in the Cheapest good plan) and `mex-y4` (low-cost carrier-table rate) |
| International connection under 90 min fails | `lis-fi`: 65 min in Reykjavík. It is also the fastest offer on the route and sets the F2 yardstick. |
| No good plan | Boston → Osaka, "nonstop only" (said by the traveler). Lisbon also gives none if the traveler sets No overnight flights by hand (AC28b). |
| Inferred "no overnight flights" fallback (AC28a) | Lisbon: "No red-eyes" is inferred, every flight lands the next day, and the note is shown |
| Others | 2 stops, separate tickets, 05:30 departure, unknown fare, expired cached fare, no link (one flight and one stay), 7.9 rating, 12 reviews, 4.2 / 5, shared bathroom, 35 min by transit, a 25-min climb on foot (fails walkable), unknown fees, a stay that sleeps 3 for a party of 4 |

## Done
- ACs covered by unit tests: AC1–AC30 except AC24's on-screen behavior and AC31's "new tab", which the browser check covers. AC20 and AC24 are tested in the engine only, because the page has no live source in Phase 0.
- Every price reads "Sample data, not real prices", with the simulated §4 label as a subline. Every link is labeled "Sample link" and points to `faresite.example` / `staysite.example`. There are no affiliate parameters and no "Compare on" links.
- Hash routes, so Back works. Light and dark follow the system setting. Reduced motion is respected. Tables use `<caption>` and `scope`. Chips open menus (Esc closes them). Swaps are announced in a live region.

### Fixes to the interrupted run's code
- `normalize.js` now uses source-given per-layover `international` / `terminal_change` (spec §5) and falls back to derivation only when they're absent.
- `present.js`: a Cheapest good that gives up nothing still states a number in "why this one" (AC18).
- `labels.js`: `bannedWords` no longer flags the spec's own estimate label ("not a live price").
- `checks.js` / `engine.js`: the no-link and expired rows in "How we picked" are prefixed "Flights:" / "Stays:", so the table no longer shows two identical rows.
- `parse.js`: reads "walkable" without "to", and month windows ("early October", "in March") produce a "Which week…?" tap question.
- New helpers: `present.js` `blockingSentence`, `relaxationRows`. A `package.json` (`"type": "module"`, no dependencies) so Node runs the ES modules.

## Not done (by design or deferred)
- No LLM: intake is the keyword parser and the itinerary text is code templates. There is no planner or critic yet, and no live-check step or "agent notes" link on the Searching screen.
- No "Cheapest week" option in the week question, because the sample data has no flexible-date search.
- Only the three sample routes have data. Other routes are read back, but "Find plans" stays disabled with a note.
- The limited-visitor state (design §4.7), the stale-price confirm at hand-off, and "Opening…" for on-click links are not built; Phase 0 has none of those sources.
- The prototype is not published; publishing is the PL's step after review.

## Known issues and spec questions
1. **F4 "lands by 23:59" (settled, decision #29: no landing 00:00–05:59).** Read literally against a clock time it never fails. The code reads it as "doesn't land between 00:00 and 06:00" (config `F4_earliest_arrival: "06:00"`), which satisfies AC9 (00:20 fails). The PM confirmed this reading in decision #29.
2. **International layover without a source flag (PM).** The derived rule counts any connection on a cross-border journey as international. That is conservative: an outbound US→Europe connection in Newark gets the 90-min rule even though there's no immigration there. Real sources should send the flag.
3. **Stay dates (fixed, AC32).** Stays now run from the outbound flight's local landing date to the return's departure date. Open choices for the PM:
   - The checked-bag rule ("≥ 7 nights") still counts the trip's nights (7 for Lisbon), not the stay's 6.
   - The plan title keeps the travel dates ("Seattle to Lisbon, Oct 4 – 11"), and the meta line gives the stay dates ("6 nights in Graça, Oct 5 – 11").
   - The brief's date chip still reads "Oct 4 – 11 · 7 nights" (the trip as typed).
4. The search animation is cosmetic (about 2 s); the engine finishes immediately.
5. Brief state lives in memory only. Reloading on `#/plans` returns to Home.
6. The config is JSON, not the YAML the architecture names (logged as decision #28).
7. PM-1 detection relies on capital letters: "lisbon and rome" in lower case is still read as Lisbon only. A Phase 1 LLM intake will handle this properly.

## Review fixes (2026-11-16)
| Item | Fix | Where |
|---|---|---|
| D-01 / PM-2 (AC32) | Each flight implies a stay window (landing date → return departure). The engine searches and prices stays per window (`searchStays(window)`) and picks plans flight × stays-for-that-flight. Fastest re-prices the Cheapest good stay for its own window. Swaps re-price the stay. Nights, totals, the stay column head, the journey landing row ("Check-in from 2:00 pm for 6 nights."), the Book row ("Second, for Oct 5 – 11"), the plan meta line, stay links and cancellation deadlines all follow. | `normalize.js` (`stayWindow`), `engine.js`, `pick.js`, `sample-adapter.js`, `present.js`, `journey.js`, `app.js`; tests in `tests/stay-dates.test.js` |
| D-02 | The source cell is a small "Sample" tag + the simulated label (main) + subline + link. The per-row "Sample link" is gone (the link `title` and the banner say it). Stops, Bags, Cancellation and the stay name don't wrap at ≥ 981 px. | `present.js` (`freshness`), `app.js` (`sourceCell`), `styles.css` |
| D-03 | The header becomes "Your plan" (ink) once either part differs from the opened plan. | `app.js` |
| D-04 | The toggle reads "Show other plans' flight / stay" when the rows come from more than one plan. | `app.js` |
| D-05 | Rules line: "Rules 2026-11-15.1. No overnight flights was relaxed: no daytime flights on this route." | `present.js` |
| D-06 | The stay subline is total ÷ nights incl. taxes ("$121 a night"). | `present.js` |
| D-08 | With no budget: "No stay is 10 minutes closer for up to 30% more." (the percentage comes from the config cap) | `present.js`, `engine.js` |
| D-12 | "Overnight flight" is hidden in Warnings when the fallback note is shown or every plan is overnight. | `present.js` |
| D-15 (bonus) | Prices row: "Simulates: flight live-checked 12 min ago · stay seen 2 h ago" (no double colon). | `present.js` |

## P1 fixes (2026-11-16)
| Item | Fix | Where |
|---|---|---|
| PM-1 | The parser finds capitalized places it doesn't know after travel words ("and", "then", "to", "in", "from", "visit", "&", "→"), ignoring months, days, countries and every city's neighborhoods. Results: "Lisbon and Rome" / "Lisbon then Madrid" → not supported yet, with "We read 2 destinations: Lisbon and Rome." "Seattle to Rome" → origin Seattle, destination asked, "We don't have Rome in this prototype yet." "From Rome to Lisbon" → origin asked, with a note. Notes clear once the traveler picks. | `src/intake/parse.js` (`findUnknownPlaces`); 3 tests in `tests/intake.test.js` |
| D-10 | The defaults chip is a button that opens More options and focuses the first switch. | `app.js` |
| D-07 | Home live chips show only what the words gave (said / guessed), never defaults, so a chip looks the same on Home and Your trip. Also fixed: typing while the demo sentence was still auto-typing glued the two texts together; focusing the sheet mid-demo now clears the half-typed sample. | `app.js` |
| D-09 | After "Try this": "Showing plans with 1 stop allowed · Undo". Undo restores the brief and rules from before and shows the no-plan state again. "Find plans" from the brief starts fresh (relaxations and Undo history reset). | `present.js` (`relaxedNote`), `app.js`; test in `tests/picking.test.js` |
| D-11 | 2 px terra focus ring on the writing sheet while the textarea has focus (`:has(textarea:focus)`). | `styles.css` |
| D-13 | At ≤ 640 px, text links (row links, toggles, Back, Edit trip, summaries, nav, starters) get a 44 px tap area through an invisible `::after`; the look is unchanged. | `styles.css` |
| D-14 | The live region is cleared on every route change. | `app.js` |
| D-23 | Phone journey rows: "Mon Oct 4 · 7:05 am" on top, then the text; no repeated "Time" label. | `app.js`, `styles.css` |
| D-16 | Multi-hour durations always show minutes ("16 h 00 m"), in tables and "why this one". How it works keeps plain hours in prose ("5 h"). | `time.js`; test in `tests/presentation.test.js` |
| Journey copy | Landing row: "Check-in from 2:00 pm · 6 nights." (design spec §8). | `journey.js` |

Still open (P2): PM-3, D-17 – D-22, D-24.

## Deviations from the design (Designer)
- **Starters:** "Somewhere warm from Chicago" and "Boston to Tokyo" have no sample data, so the starters are the three sample routes (Lisbon, Mexico City, Osaka).
- **Red-eye note, second sentence:** "We'll avoid late-night departures and bring you home in daylight" promises a rule the engine doesn't have. It now says what the code does: "If there's no daytime flight, we'll show overnight options and say so."
- **Searching subline:** "About a minute" became "Sample data, so this takes a few seconds."
- **Plan comparison:** the "Overnight flight" warning is now hidden when it would repeat the route note (reworked per D-12).
- **Journey landing row:** it now ends "Check-in from <time> · <n> nights." per design spec §8 (AC32).

## Next
PM checks each AC against the tests and the page. The Designer reviews the build against `design-spec.md`. After that, publish the prototype for Kamal (gate #2).
