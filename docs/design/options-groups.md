# Many options, easy choice (Kamal round 9, decision #74)

_Owner: PL (PM + design). 2026-11-20._

Kamal: "think how we can increase flight and hotel options, while keeping it organized … keep the fastest, the cheapest, and the recommendation separate … show many options while making the decision easy and not overwhelming."

## Principle
Show **three picks first, everything else one tap away**. The picks are big cards with one plain reason each. The full list is compact rows behind "See all N", with a sort and two or three filters. Nothing is lost, but nothing shouts. Every number comes from offer data (no AI numbers). The AI layout may reorder the picks (#57), but the code builds the labels.

## Flow: one step at a time
The Plans page becomes 3 short steps, with a step line at the top: **1 Flight · 2 Hotel · 3 Review**.
- **Step 1, Flight:** open by default.
- **Step 2, Hotel:** after a flight is chosen, step 1 folds into one summary row ("Delta · 1 stop · Feb 24 – Mar 3 · $1,906 · **Change**"), and step 2 opens and scrolls into view. Its hotels are priced for that flight's dates.
- **Step 3, Review:** the sticky bar (pair + total + Review plan →) stays as it is.
- The "Suggested" pairs chips stay at the top as a shortcut, for people who want a ready-made pair in one tap.
- Back/Change reopens a step with no reload. Keyboard and screen reader: each step is a section with a heading; the folded row is a button with `aria-expanded`.

## Flights
**Picks row:** up to 3 cards side by side (stacked on phones):
- **Recommended:** the best balance for this trip (see "Recommended" below). It carries its reason, e.g. "$118 more than the cheapest, 5 h faster, 1 stop".
- **Cheapest:** the lowest total that passes the checks.
- **Fastest:** the shortest total journey (out + back) that passes.

When two picks are the same flight, the card shows both labels ("Cheapest · Fastest"), and the third slot goes to the next useful one: **Nonstop** when it exists, else **Best times** (no red-eye, departs after 8 am). The cabin control (#73) stays above the picks.

**"See all N flights":** a compact list, one row per flight:
- the row: airline · out times · back times · total journey · stops (via airport) · price, with a radio;
- **sort:** Recommended, Price, Duration, Departure time;
- **filters (chips):** Nonstop only · Max 1 stop · Morning departures · Hide red-eyes;
- 10 rows, then "Show 10 more";
- flights that miss a check sit at the bottom under "Also found (misses a check)", with their caveat in grey.

The list uses every flight the search already returned (result.flights / flight_choices / the chosen cabin's list). This adds no calls.

## Hotels
**Picks row:** up to 3 cards (today's hotel card: photo, map, area line):
- **Recommended:** the best fit to what they asked (walk, class, rating) for the price.
- **Best value:** the cheapest that passes every check.
- **Top rated** (highest review score with at least 100 reviews), or **Closest** when the traveler stressed walkability (prefs.walk said, or the walk emphasis in the layout).

Each card carries one reason line: "9.8/10, 6 min walk, $538 more than Best value".

**"See all N hotels":** compact rows: a 64 px thumbnail · name · stars · rating (count) · walk minutes · area note (if any) · cancellation icon text · price for the stay, with a radio. "Photos and details" opens the existing pop-up, with its map.
- **Sort:** Recommended, Price, Rating, Walk.
- **Filters:** 5★ only · 4★+ · Free cancellation · Under N min walk (N = the traveler's walk limit).
- Show 10, then "Show 10 more".
- Hotels not priced for these dates or missing a check go to the bottom group, as for flights.

The pool is every stay the search priced for the flight's window (staysFor(flight)). With the 200-hotel pool this is often 50+, so the list matters. This adds no calls.

## "Recommended" (no hard rule; #57)
One score, from fields the traveler's reading already sets:
- **Flights:** price, plus the traveler's time value × the extra hours, plus a stop penalty. The weights are defaults that the brief's prefs move:
  - upgrade_interest or a luxury budget → time counts more;
  - a budget trip → price counts more;
  - family → stops count more.
- **Hotels:** price, against how well it fits the asked class, the walk limit and the rating. Each miss costs, each match earns.

The defaults sit in one place (`src/curation/rank.js`) with a comment that the reading sets them. The reason line names the two biggest differences from the Cheapest pick, so the traveler sees why.

## Visual
- Picks: today's cards.
- Lists: rows on `--sheet` with hairline separators, 52 px min row height, numbers tabular and right-aligned, and the selected row with an ink ring.
- No new colors: Recommended uses the existing `.rec` (terra) style, and the other labels use ash.
- At 400 px the rows wrap to 2 lines (times / price).
- Calm motion: folding a step ≤ 200 ms, none with reduced motion.

## Acceptance
1. Flights: Recommended, Cheapest and Fastest show as separate cards, and a flight that holds two labels shows both. "See all" lists every returned flight, with sort and filters working and missed-check flights grouped last.
2. Hotels: Recommended, Best value and Top rated (or Closest when walkability was stressed) show. "See all" lists every priced stay for the window, with sort and filters.
3. The step flow works: choosing a flight folds step 1 and opens step 2, Change reopens it, and the total and Review plan work as before. Suggested chips still set both parts.
4. The reason lines use only offer data; a unit test checks every number in a reason against the offers.
5. 2-city: each leg has its picks plus "See all", and each city's hotels likewise (steps: Flights · Hotels · Review).
6. No new API calls (tests count provider calls = unchanged). Works at 400 and 1280 px, with no sideways scroll, 44 px taps, keyboard use, dark mode and no console errors.
