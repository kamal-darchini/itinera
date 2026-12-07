# Trip model: one structure for any trip shape

## Summary
- **What:** a trip becomes `start → [segments] → end`, where a segment is a **Stay** (place, nights, area) or a **Move** (from, to, mode, airports). 1 city, 2 cities, N cities, open-jaw, flight-only, stay-only, one-way, resort and no-airport are all just different lists. No special paths.
- **Picture:** `Seattle ─Move(flight, SEA→LIS)→ Stay(Lisbon 4n, Alfama) ─Move(train)→ Stay(Porto 3n) ─Move(flight, OPO→SEA)→ Seattle`
- **What it replaces:** `brief.origin/destination/cities/between/gateway`, `multi.js`, `present-multi.js`, the `isMultiCity` branches (about 25 files) and the "up to 2 cities" limit.
- **One pipeline:** turn segments into **bookable units** (a fare covers one or more flight Moves, and each searched Stay is one hotel unit), search each unit, judge it with today's checks, then one composer pairs units into plans. One presenter renders a list of segment blocks, and the 1-city page is simply N = 1.
- **Migration:** 5 phases, each shippable on its own, about 3 L-sized iterations of work in total: adapter (M), 1-city on the pipeline (L), 2-city on it (M), delete the old paths (M), then open the new shapes (M). Today's trips and saved trips keep working throughout.
- **Kamal decides:** (1) approve the model and phases; (2) the trip limit: **4 stays / 5 flights** (recommended); (3) open flight-only, stay-only, one-way and open-jaw in phase 5 (this is new scope); (4) trains and drives stay **unsearched** (a line with the AI's time, nothing booked).

## Problem
Each trip shape has its own code path: 1-city (`engine.js`, `present.js`), 2-city (`multi.js`, `present-multi.js`, `runMultiSearch`), resort (`brief.gateway`, `stay_style`) and no-airport (`airport.js`). Every feature (cabin fallback, picks, versions, closest plans, chat edits) has to be written once per path, or it stays 1-city only (nearby dates is already off for 2 cities). The next shape (3 cities, flight-only) would add another path. The fix: one data shape, one pipeline, one presenter.

## 1. The model
```
Trip {
  start: Point | null          // null = stay-only
  end:   Point | null          // null = one-way; same as start = round trip
  segments: Segment[]          // ordered; Moves between consecutive places are derived by code
  dates: { start, end, window? }   // trip-level (today's dates block, rough windows unchanged)
  travelers, budget, cabin, toggles, prefs, wishes, notes   // trip-level, as today
}
Point   { place: cityKey, airports?: [code] }
Stay    { id, kind:'stay', place, nights, book:'search'|'own', area?, style?, overrides? }
Move    { id, kind:'move', from: Point, to: Point, mode:'flight'|'train'|'drive'|'ferry'|'own'|'ask',
          date (derived), airports: { from:[code], to:[code] }, ground?: { minutes, mode, text } , overrides? }
```
- **Stay.book:** `own` means the place and nights count (dates, trip days) but no hotel is searched. A flight-only trip is just its Stays set to `own`.
- **Stay.area / style:** today's `prefs.area`, stay region and `stay_style` (resort, #113), moved onto the Stay they belong to.
- **Move.airports:** the gateway (#114) and the no-airport pick (NOAIR-1) live here, plus `ground` for the last mile ("Pisa → Cinque Terre, about 1h 15m by train"). Default: the place's own airport.
- **Overrides:** a Stay or Move inherits the trip-level settings (hotel class, walk, must-haves, cabin, stops, times). An override holds only what the traveler said for that one part ("a cheaper hotel in Porto"). Phase 5 sets overrides from chat only.
- **Dates are derived:** Move *i* leaves on `dates.start + nights before it`, and the Stays' nights add up to the trip. An overnight landing moves that Stay's check-in (today's `cityWindows` logic, kept).
- **Derived views:** while the migration runs, `views(trip)` gives old code the `origin`, `destination`, `cities`, `between` and `gateway` it reads today, so files move over one at a time.

### Every shape is a plain list
| Shape | start → segments → end |
|---|---|
| 1 city (today) | SEA → M(flight) S(LIS 7) M(flight) → SEA |
| 2 / N cities | SEA → M S(LIS 4) M(train) S(OPO 3) M → SEA |
| Open-jaw | SEA → M S(LIS 4) M(train) S(OPO 3) M(flight OPO→SEA) → SEA (no return to LIS) |
| Flight-only | SEA → M S(LIS 3, own) M → SEA |
| One-way | SEA → M S(LIS 0, own) → null |
| Stay-only | null → S(LIS 3) → null |
| Resort | S(Maui 7, area Wailea, style resort), Moves `to:[OGG]` |
| No airport | S(Cinque Terre 4), Moves `to:[PSA]`, `ground` 1h 15m train |

### Limits (validated as types and ranges only, `validateTrip`)
1–4 Stays, at most 5 flight Moves, 1–21 nights in total (0 only for a one-way's last stop), 1–6 travelers, places known (learned places included, #88), consecutive places different, and no Move left as `ask` when we search (that becomes a question).

## 2. How the AI fills it (#57, #58)
The reading template replaces `origin`, `destination` and `multi_city` with one plain block. Haiku writes places and nights in order; code only adds the Moves between consecutive places, which is structure, not interpretation:
```
itinerary: {
  start: str        // "" = not said / stay-only
  end:   str        // "same" = back to start, a place (open-jaw), "" = one-way or stay-only
  end_by: enum[flight, train, drive, ferry, own, none]
  stops: [{ place: str, nights: int (-1 = not said), stay: enum[hotel, own],
            arrive_by: enum[flight, train, drive, ferry, own, none], area: str, said: str }]
}
```
- The meaning goes in the field descriptions ("own = they have a place: friends, family, their own flat"; "arrive_by: only if the text says it, else none"). There are no unions and every field is required, so it stays inside `schema-limits.test.ts`.
- Airports are **not** read here. The place lookup (`learnPlace`, `stay-style.ts`) proposes the gateway or closest airport per Move, as today, and shows it.
- Questions become per segment: `QUESTIONS_SCHEMA` items gain `stop: int` (-1 = whole trip), so "how do you get from Lisbon to Porto?", "nights in Porto?" and "is Pisa OK for Cinque Terre?" are one mechanism.
- Every interpretation shows in the trip bar as a chain ("Seattle → Lisbon 4n → Porto 3n → Seattle"), and each link can be edited. The look is for the designer, later.
- The `parse.js` fallback maps its reading into the same block and does not grow.

## 3. How the chat edits it
One pure function, `editTrip(trip, op, places) → trip | error`, used by the chat (`propose_brief_change` ops) and the page's controls alike. Moves and dates are derived again after every op, then the trip is validated.
| Op | Example |
|---|---|
| `stop:add {after, place, nights}` | "add 3 nights in Porto after Lisbon" |
| `stop:remove {id}` / `stop:move {id, to}` | "drop Porto" / "do Porto first" |
| `stop:set {id, nights \| place \| area \| book}` | "5 nights in Lisbon", "we're staying with friends in Rome" |
| `move:set {id, mode \| airport}` | "take the train", "fly into Faro instead" |
| `trip:set {start \| end}` | "fly home from Madrid" (open-jaw), "one-way" |
- Nights keep adding up: changing one Stay's nights moves the trip end, unless the traveler says "keep the dates", in which case the AI takes the nights from a neighbouring Stay and the proposal says so.
- `versions` items carry `stops[]` in place of `cities[2]`, and `undo_last_change` works unchanged (it restores the brief).

## 4. One search pipeline
```
planUnits(trip)  →  run units (scheduler: deps, concurrency, deadline, caps)  →  judge per unit  →  compose plans  →  present
```
1. **planUnits** (pure): flight units first. A closed trip with exactly 2 flight Moves (out and home) gets **one round-trip fare** (cheaper; today's 1-city search). Every other flight Move gets one one-way fare (today's 2-city search). Then hotel units: one per `book:'search'` Stay, with 1–2 stay windows each. Train, drive, ferry and own Moves get no unit, just a line.
2. **Scheduler** (`lib/trip-search.ts`, generalizing SPEED-1 in `runMultiSearch`): all flight units start at once. A Stay's windows wait for its inbound flight unit's landing dates (or start at once after a ground Move). At most 2 hotel searches run at a time. No new paid call starts past the run deadline.
3. **Judge per unit:** flights get F1–F5 and the soft fallback per Move (`judgeCabinFlights` / `evaluateLeg`); stays get S1–S5 against that Stay's area (`evaluateCity`). Relaxations and dead ends are per unit (`findRelaxations` per unit, merged).
4. **Compose:** a plan is one option per unit. Lowest price and Best balance come from a beam over the chain. The state is each Stay's check-in date, since an overnight flight changes it. It keeps a shortlist of 10 per unit and 50 partial plans, so the work grows linearly with N. Alternatives, picks and closest plans run over the composed plans.
5. **Present:** one result shape `{ trip, units, plans: [{ choice: {unitId: optionId}, total, parts }] }`. One renderer draws segment blocks (flight card / stay card / ground line) plus trip totals. Today's 1-city cards and handoff blocks become the blocks, so N = 1 looks exactly as today.

### Cost and time with N (caps unchanged: 100 searches/day, Anthropic $2/day and $50/month)
| Trip | Ignav fare searches | Hotel windows × hotels | Fits 240 s? |
|---|---|---|---|
| 1 stay, round trip | 1 | 2 × 200 | yes (today) |
| 2 stays | 3 (2 with a train) | 4 × 100 | yes (today, rev 00083) |
| 3 stays | 4 | 3 × 130 | expected yes (fewer windows than 2-city) |
| 4 stays | 5 | 4 × 100 | expected yes (same windows as 2-city), confirm in one live run |
- **Rule:** a run prices at most **400 hotels in total** (as both today's shapes do), split across its windows (at least 60 each). Windows per Stay: 2 when N ≤ 2, else 1, plus a second only if the flights land on two different days.
- Each fare search counts against the daily search cap, as the 2-city trip does today, so a 4-stay trip uses 5 of the 100. The cap refusal names the count ("this trip needs 5 flight searches").
- Anthropic: the reading stays 1 call. Per-stay extras (stay notes, city guide) are lazy, made only when a stay is opened. No new paid call types.
- **Cap: 4 stays.** Above that, the windows and Ignav calls would not fit the 240 s limit without lowering the hotels per window below what gives good picks.

## 5. How existing features map in
| Feature | Per unit / segment | Per trip |
|---|---|---|
| Stops question (STOPS-1), times, layover prefs | applied to each flight Move; override per Move | one question, one setting |
| Cabin + economy fallback (#65, `cabin.ts`) | each flight unit searched in its cabin, falling back on its own; the plan says which part flew which cabin | default cabin |
| Compare versions (#97) | a comparison row per segment | totals row; a version = an edited trip |
| Stars | per flight or hotel item, unchanged | n/a |
| Picks first | picks keyed by **unit id** (`{unitId: optionId}`); today's `flight_id`/`hotel_id` map to units `f1`/`s1` | n/a |
| Closest plans (near-miss) | per unit; the caveat names the part ("Porto stay: 18 min walk") | at most 1 caveat shown per plan, as today |
| Nearby dates | cached fares per flight unit | the whole chain shifts ±days together; off if any unit has no cached fare (it works for N > 1 for the first time) |
| Profile ranking | scores each unit's options (airline, hotel likes) | plan score = sum |
| Resort / stay region, no-airport | Stay.area/style, Move.airports/ground | n/a |
| Budget, travelers, wishes | n/a | trip-level |
| Trip days, handoff, before you go | one `tripDays` walking the segments | n/a |
| Result cache, price watch | n/a | keyed on the canonical trip JSON |

## 6. Migration (each phase ships alone; today's trips keep working)
| Phase | What ships | Size | Risk and guard |
|---|---|---|---|
| **P1 Adapter** | `src/trip/model.js` (`toTrip(brief)`, `views(trip)`, derived Moves and dates), `validateTrip`, `editTrip`; fixtures for all 8 shapes. The server computes `brief.trip` and logs it; nothing reads it yet | M | none visible; unit tests per shape |
| **P2 1-city on the pipeline** | `planUnits`, scheduler, unit judges (wrapping `checks.js`), composer; 1-city runs through it behind `ITINERA_TRIP_PIPELINE`. The result goes through an adapter to today's shape, so `present.js` is unchanged | L | golden test: T1–T3 fixtures give the same plans, prices and picks as `runCuration`; release on `next`, one live check |
| **P3 2-city on it** | 2-city runs through the same pipeline; one segment renderer replaces `present-multi.js` and the multi branches in `present.js`/`handoff.js`; chat ops become `stop:*`/`move:*` | M | golden test against `runMultiCuration` fixtures; 1 live 2-city check |
| **P4 Delete special paths** | remove `multi.js`, `present-multi.js`, `runMultiSearch`, `isMultiCity`, `brief.cities/between/gateway`; the Haiku template moves to `itinerary` | M | `readTrip` keeps `toTrip(oldBrief)` and `toPlanResult(oldResult)` for good; tests on stored-shape fixtures (from `tests/fixtures`, never production) |
| **P5 Open the new shapes** (Kamal's go) | up to 4 stays, open-jaw, flight-only, stay-only, one-way; per-segment questions; `unsupportedReason` shrinks to the limits in §1 | M | a fixture plan per shape; 1 live check of a 3-stay trip (timing) |

- **Saved trips:** a snapshot stores its brief and full result, and opening a trip never searches again. `readTrip` runs the two adapters, so every old trip (1-city, 2-city, resort, no-airport) opens. "Search again" on an old trip goes through `toTrip(oldBrief)`. The adapters are small and kept for good.
- **Rollback:** each phase sits behind a flag until its live check passes. The `classic` tag is untouched.
- **Biggest risk:** the renderer (`present.js`, 1,451 lines) in P3. Guard: N = 1 must look the same as today (screenshot comparison on T1–T3), and the UX walkthrough after the deploy (#98).

## Out of scope
Searching or booking trains, drives and ferries; travelers who split up partway; more than 4 stays; multi-city fares from one provider query (see Q2); new providers or caps.

## Open questions (each with a recommendation)
1. **Trip limit?** Recommend **4 stays / 5 flights / 21 nights**: the 400-hotel budget and the 240 s limit are proven at 4 windows. Raise it only after live timings.
2. **One-ways or one multi-city fare query for N > 1?** Recommend **one-ways now** (as today, priced honestly per part). Check Ignav's docs for a multi-city endpoint later (reading docs costs nothing) and add it as a third fare-query kind in `planUnits` if it exists.
3. **Open flight-only, stay-only, one-way, open-jaw?** Recommend **yes, in P5**: they are free once P4 lands, and they answer "just a flight / just a stay". It is new scope, so it is your call.
4. **Search trains and drives?** Recommend **no**: show a ground line with the AI's time estimate (as NOAIR does). A rail provider is a new account and cost.
5. **Per-stay hotel class or area from the first sentence?** Recommend **trip-level from the reading, per-stay overrides from chat only**. That keeps the template small. Revisit if travelers often say "luxury in Lisbon, cheap in Porto".
6. **Should the 1-city page change?** Recommend **no**: N = 1 renders as today (ease of use first). The chain view in the trip bar appears only when there are 2 or more stops.
7. **Daily cap accounting for long trips?** Recommend **keep counting each fare search** (a 4-stay trip = 5 of 100) and keep the cap where it is. Revisit only if the logs show long trips crowding out others.

## P1 notes (built 2026-12-06, src/trip/model.js, flag ITINERA_TRIP_MODEL)
1. A leg's mode, airport and ground time are kept on the Stay it arrives at (plus the way home on the trip) and copied onto the derived Moves, because Moves are rebuilt after every edit. Matches the reading's `stops[].arrive_by`.
2. Mode list adds `ground` (today's 2-city answer doesn't say train or car).
3. Reordering stays keeps the legs in place ("do Porto first" still flies out and goes by land between).
4. Overnight-landing date shifts are search logic, left for P2.
5. The trip is derived and logged, not stored on the brief yet (stored runs and cache keys unchanged).
6. `toPlanResult(oldResult)` moves to P2, with the new result shape.

## P2 notes (built 2026-12-06, src/trip/units.js + lib/trip-search.ts, same flag ITINERA_TRIP_MODEL)
1. One flag for P1 and P2: `ITINERA_TRIP_MODEL` (not `ITINERA_TRIP_PIPELINE`). On, a 1-city trip (resort, gateway, no-airport and the NOAIR-2 ask included) is searched as units; 2 cities stay on `runMultiSearch` (P3). Off, the old `work()` runs untouched.
2. §4 step 1 correction: one round-trip fare only when the way home leaves from the place the way out lands (same place). Out of Lisbon, home from Porto is two one-ways, even with exactly 2 flight Moves.
3. P2's composer for one round-trip fare + one stay is today's `runCuration` (checks, wishes set aside, picks, closest plans, "Try this"); `composePlans` refuses other shapes. The beam over N stays comes with P3, where it has a second stay to prove itself on.
4. Scheduler for N = 1 keeps today's order: fare unit (search, cached-fare fallback, live check, re-check, better-cabin search beside it), then the stay unit's windows side by side, then the per-unit stay judging (RESORT-1). Windows per stay = `ITINERA_STAY_WINDOWS_PER_SEARCH` for 1–2 stays, else 1.
5. `toPlanResult(result, trip)` is the unit view of a 1-city result (`choice: {f1, s1}`, total, parts), derived, never stored; the page still gets today's result. 2-city mapping: P3.
6. The golden test is old path vs new path on recorded fixtures (no paid or Claude call), comparing every event, provider call, stored step and log line, for 9 shapes (tests/phase1/trip-pipeline.test.ts). T1–T3 themselves need a live reading, so they are the P2 live check on `next` when the flag is turned on there.

## P3 notes (built 2026-12-06, same flag ITINERA_TRIP_MODEL; server: src/trip/units.js + lib/trip-search.ts, page: src/trip/blocks.js + src/ui/app.js renderTripPlan)
1. 2 cities run as units: f1 out, f2 between (when flown), f3 home, all one-way fares; s1 after f1, s2 after f2, or after a hop by land / self-arranged (a line, no fare) from the change day (`pipelineShape`, `chainOf`). `chainPlan` runs it only when the derived legs and dates are exactly today's (`multiLegs` / `multiCityDates`); anything else is searched the old way and logged.
2. The scheduler (`runTripChain`) is SPEED-1's read from the units, so calls, events, steps and log lines match `runMultiSearch` exactly; `runMultiSearch` keeps its own copy until P4.
3. §4 step 4 as built: the composer for 2 cities is today's per-part judging, alternatives and closest plans (`runMultiCuration`), with Lowest price from `beamCompose` (width 50; shortlist 10 per fare unit, as today). Today's steps don't constrain each other (each stay's check-in comes from its own inbound flight, its check-out is the next Move's date), so the beam's best equals today's per-part minimum; the beam is where a later shape that does constrain them (an overnight hop moving the next check-in) filters options. Alternatives and closest plans move onto the units in P4/P5.
4. Correction to "each city's gateway / no-airport": today's 2-city search drops `brief.gateway` and flies to each city's own airport, and `toTrip` carries no gateway onto a 2-city Stay. So there is no 2-city gateway shape to keep in parity; the units carry the Move's airports, and searching them for N > 1 is P5.
5. One presenter (§4 step 5): `planBlocks` gives the plan's parts in trip order (a round-trip fare is one flight block; each one-way fare its own; ground hops are blocks with no target), with today's ids and trip-bar targets. `renderTripPlan` draws one shell, one Flights section from the flight blocks, one Stays section from the stay blocks and one set of wiring for any N; the per-part helpers are still `present.js` / `present-multi.js` / `handoff.js` (folded in with P4). The 1-city page keeps the AI layout order; 2 cities keep today's fixed order.
6. Parity: tests/trip-present.test.js draws every plan of the sample trips (1 city, 1 city laid out by the AI, a swapped stay, 2 cities by flight / by land / self) flag off and on and compares the markup (whitespace runs aside), on the classic page and the one page. Chat ops as `stop:*` / `move:*` (§6 P3 row) are not in this phase: the chat still edits the brief, and `editTrip` (P1) is ready for P4.

## P4 notes (built 2026-12-06; the flag is gone: one path)
1. One search path: `pipelinePlan` (a round trip to one place) or `chainPlan` (any other shape) in lib/trip-search.ts; neither → "This trip's shape can't be searched yet." The 1-city `work()`, `runMultiSearch`'s own search, `renderMultiPlan` and the old `renderPlan` body are gone; `settings.tripModel` is gone.
2. `src/curation/multi.js` → `src/trip/compose.js`, `src/curation/present-multi.js` → `src/trip/present.js` (moved, then generalized in P5). Saved trips keep opening: `readTrip` always adds `trip` (toTrip of the stored brief).
3. Parity: the old paths' outputs were recorded before the delete (tests/golden.js, tests/fixtures/trip-golden) and are the regression tests on the one path.
4. Not done from the P4 row: `brief.cities` / `between` / `gateway` stay as the brief's fields (about 130 readers); the Trip is built from them (`toTrip`) and edits go back through `views()`. `isMultiCity` stays as "2+ stops".

## P5 notes (built 2026-12-06)
1. Shapes: up to 4 stops (`MAX_CITIES`), flight-only stops (`brief.own_stays`), stay-only (`brief.trip_start: 'none'`), one-way (`brief.trip_end: 'none'`), open-jaw (`brief.trip_end: <city>`). All but a round trip to one place run as a chain of one-way fares (`briefChain` / `chainOf`); limits are §1's (`validateTrip`, `validateBrief`). A flight-only round trip to one place is two one-way fares (no round-trip fare without a stay yet).
2. Reading: the P0 grammar guard allows no new property, so `multi_city.between_mode` became `multi_city.itinerary`, a string of tokens (`by=…`, `one_way`, `no_flights`, `end=<city>`, `own=<city>`) read in lib/intake/index.ts (shape only; unknown tokens dropped; recordings with `between_mode` still read).
3. Chat: `propose_brief_change.stops` (one page): add / drop / own / hotel / end, each through `editTrip`, back to the brief with `setBriefField(b, 'trip', views(trip) + dates)`; `between_mode` answers the first hop not answered.
4. Airport per stop (NOAIR-3/4): a chain with no plan and a flight with no usable offer → `result.no_flights.for` = that stop; the page sets `brief.airport_for`, the question names the stop, and the gateway (`for` = the stop) flies that stop in and out at the chosen airport (`from_airport` / `to_airport` on the legs).
5. One presenter: `multiParts` walks any shape (legs out / between / betweenN / home, stops with own places); trip bar, day by day, transfers, book panel, breakdown, search rows and the plan page draw from it; a stop at their own place is a quiet card and a "Not booked here" line.

