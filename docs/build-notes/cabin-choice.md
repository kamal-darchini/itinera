# Cabin choice on Plans (decision #73)

**Summary.** A segmented control (Economy / Premium economy / Business, plus First when the brief asked for it) sits above the flight cards of "Choose your flight" on 1-city trips. Each button shows "from $X" (the cheapest fare that passes every check, for the whole party) when the page already has that cabin, else "See price". The search's own cabin (the brief's, Economy by default) is preselected; the better cabin comes with the result when the upgrade search ran (#65). Any other cabin costs **one Ignav call, on tap only**, through `POST /api/cabin`. 2-city trips stay economy-only and hide the control.

## How it works
- `lib/cabin.ts` (`cabinFlights`), route `app/api/cabin/route.ts`. Reuses the run's stored brief, relaxations, set-aside wishes and fastest journeys (F2); flights go through `judgeCabinFlights` (src/curation/engine.js, the same code the #65 upgrade pool uses) and `cabinFlightList` (src/curation/mix.js: passing fares cheapest first, up to 5; near misses with caveats only when none pass).
- Cost rules: refused with `ITINERA_SEARCH_ENABLED` off (503) before anything is read; the Ignav call goes through the cost guard (`ITINERA_IGNAV_CALLS_PER_DAY`, 429 at the cap); cached per (brief hash, cabin, sources, revision) for `ITINERA_RESULT_CACHE_MIN` (180 min), 0 provider calls on a hit; two taps at once share one call. Not counted against the daily search cap. Logged as a `cabin_flights` step on the run.
- No hotel call: each flight carries its stay window, and the page re-prices hotels from the windows the search already fetched (`stays_by_window`). A window the search didn't cover says "We didn't search hotels for these dates."
- Non-search cabins get ids prefixed `<cabin>:` so they never match an economy plan by id.
- Page: `cabinsHtml` / `chooseCabin` / `wireCabins` in src/ui/app.js. Buttons are `role="radio"` in a `radiogroup` (roving tabindex; arrows move focus, Space/Enter or a tap shows a cabin, so an arrow never starts a paid call). Loading shows "Loading…" with `aria-busy`; a failure says "Couldn't load Business prices." with a Try again button; labels update to the real price. The selected flight becomes that cabin's cheapest passing fare, the hotels and the sticky total follow, and Review plan uses the pair. Tokens only, 44 px targets, fits 400 px.
- The prototype (sample data) has no cabin endpoint, so the control is hidden there.

## Tests
`tests/phase1/cabin.test.ts` (1 Ignav call on a miss, 0 on a hit, shared in-flight call, refused at the cap / with the kill switch, bad input / 2-city refused) and `tests/cabin-ui.test.js` (labels, defaults, card lists, re-pricing, page markup). Stubs only.

## Limits / next
- 2-city: per leg would cost 2–3 Ignav calls per tap and the legs' stay windows interlock; left out.
- The Plan page doesn't name the cabin yet beyond the sticky bar ("…, business").
- Not live-checked yet (no deploy from this branch).
