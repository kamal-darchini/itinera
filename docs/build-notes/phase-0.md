# Build notes: Phase 0 prototype

_Owner: Software Engineer · 2026-11-15 · Status: built, ready for PM and Designer review (cycle step 7)_

## Summary
- **What:** `dist/itinera-prototype.html` is one self-contained page (inline JS/CSS, Google Fonts only, no other network calls). The full flow runs on sample data: describe → read-back brief with chips → searching → plan comparison → plan detail (journey, flight and stay tables, swaps, Book).
- **Engine:** the curation code in `src/curation/` runs in the page on `fixtures/sample-offers.json`. Rules come from `config/good-criteria.json`, and no LLM is involved.
- **Sample routes:** Seattle → Lisbon gives 3 plans, $2,613 / $2,719 / $3,089, matching the v3 design. Denver → Mexico City gives 1 plan, $724. Boston → Osaka gives no plan; "Allow 1 stop" then gives 3 plans from $4,775.
- **Tests:** 51 unit tests (`node --test`), **51 passed, 0 failed**, named by acceptance criterion. Headless Chrome check at 1280 and 400 px: **62 passed, 0 failed**, with no console errors.
- **For the PM, not settled by the spec:** the F4 reading of "lands by 23:59", the international-layover rule when the source gives no flag, and a stay's first night after an overnight flight (Known issues).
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
| Cheapest good + Fastest + Best located | Seattle → Lisbon, Oct 4 – 11, 2 adults, $4,000, walk to Chiado |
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
1. **F4 "lands by 23:59" (PM).** Read literally against a clock time it never fails. The code reads it as "doesn't land between 00:00 and 06:00" (config `F4_earliest_arrival: "06:00"`), which satisfies AC9 (00:20 fails). That 06:00 lower bound is my assumption, not the spec's. Please confirm.
2. **International layover without a source flag (PM).** The derived rule counts any connection on a cross-border journey as international. That is conservative: an outbound US→Europe connection in Newark gets the 90-min rule even though there's no immigration there. Real sources should send the flag.
3. **Stay nights vs. landing day (PM).** Stays are priced for the trip dates (Oct 4 – 11), but overnight flights land Oct 5, so the first night goes unused. Phase 1 should search stays from the landing date.
4. The search animation is cosmetic (about 2 s); the engine finishes immediately.
5. Brief state lives in memory only. Reloading on `#/plans` returns to Home.
6. The config is JSON, not the YAML the architecture names (logged as decision #28).

## Deviations from the design (Designer)
- **Starters:** "Somewhere warm from Chicago" and "Boston to Tokyo" have no sample data, so the starters are the three sample routes (Lisbon, Mexico City, Osaka).
- **Red-eye note, second sentence:** "We'll avoid late-night departures and bring you home in daylight" promises a rule the engine doesn't have. It now says what the code does: "If there's no daytime flight, we'll show overnight options and say so."
- **Searching subline:** "About a minute" became "Sample data, so this takes a few seconds."
- **Plan comparison:** the "Overnight flight" warning appears on the Lisbon plans (true for the data), which the v3 mockup didn't show.

## Next
PM checks each AC against the tests and the page. The Designer reviews the build against `design-spec.md`. After that, publish the prototype for Kamal (gate #2).
