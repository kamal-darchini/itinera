# Plan page layout (decision #65, Kamal round 5)

## What changed
- **Flight: horizontal timeline.** Each direction is one line. Airports are nodes (code, time, day, city). Flights are arrows (flight number, flight time). Layovers are gaps (wait, plus warnings: change airports, change terminals, overnight, longer than our usual limit). A same-airport layover node also shows "departs 7:45 pm". Both directions and the fare facts take about 350 px at 1280 px. Under 640 px each line becomes a vertical list, one line per node.
- **2-city Plan page:** the 3-leg flight table is gone. Each leg is a timeline with its own fare, bags and price-checked facts, because each leg is its own ticket.
- **Stay: fact sheet, no table.** The plan's stay is a two-column sheet (label | value) in five groups: Hotel, Location, Room, Cancellation, Price. Stays from the other plans are short rows (name, class, walk, reviews, price, Choose). "Details" opens the full sheet. The 2-city page shows one sheet per city.
- **Flights from your other plans: short rows, no swipe table.** Each row shows airline and stops (Out/Back "1 stop via Toronto"), out and back times, journey, fare for the party with "+$X vs. current", and Choose. "Details" opens that flight's horizontal timeline and its fare facts (bags, price checked). The swipe hint is gone.
- **Labels kept:** price source and age, Sample tag, "our estimate", "as listed on …", refundable-at-same-hotel, possible local fees.
- **Code:** `timelineLine()` and `stayFacts()` in `present.js` (view models). `multiFlightGroups` now carries `line`/`caption`. The HTML lives in `lineHtml`, `timelineHtml`, `stayFactsHtml` and `stayAltHtml` in `app.js`. CSS replaces the `.tbl.tl` block.
- **Fixed:** `styles.css` had an unclosed `@media (max-width:640px)` (2-city block), so the R62 timeline styles were nested in it. It is now closed.

## Checks
- `npm test`: 351 pass (the R62 and loop6 tests are also updated for the flight rows). It also passes without `.git`, `docs`, `agents` and `dist`. The R62 and AC109 tests are updated, and there are 3 new #65 tests: the line's shape, its warnings and the stay sheet's facts and labels.
- Headless prototype (sample data, Lisbon, Lowest price, alternatives and Details open): no element in the plan body extends past the page, and there is no scroller, at 1280 px or at 400 px. At 400 px every Choose, Details and "View on" tap is ≥ 44 px. Choosing the other flight redraws the timeline and the total.

## Not done / open
- The 2-city page could not be reached in the prototype (multi-city is a server flag), so its markup is checked by unit tests only.
