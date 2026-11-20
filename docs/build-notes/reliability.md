# Provider failures never look like "no trips" (roadmap #6)

_Engineer · 2026-11-20 · Not deployed_

## Summary
- **Ignav retries once.** A timeout or a 5xx from Ignav (round trip, one-way legs, live check, better-cabin search) gets one more try, within two provider timeouts. Each try goes through the cost guard, so a retry is counted and is refused at the cap like any other call. A 4xx is not retried.
- **If Ignav still fails** and a Travelpayouts token is set (`ITINERA_FLIGHT_SOURCE=ignav`), the cached Aviasales fares stand in. The Flights row says "Cached fare, up to 48 h old; live check failed (Ignav didn't respond)." The plans carry the existing note "Built from saved prices; Ignav didn't respond." Each fare keeps its cached price label ("Seen 2 days ago · may have changed").
- **Otherwise the failure names its source** ("Ignav didn't respond." or "Ignav and Aviasales didn't respond."). The existing Polish 3 failure block shows it, with Try again.
- **A city whose stays all fail is named** in 1-city too: "Hotels in Lisbon didn't load from LiteAPI. Please try again in a minute." This uses the same wording as 2-city (#66). When only some stay windows fail, the existing `stay_window_failed` note still names their dates.
- **`/api/health` has `failures`:** `{ Ignav: { at, message, count }, LiteAPI: … }`, the last failure per source, kept in memory on each instance. Cap refusals are not counted as failures.
- **Cache:** a run with a failed part, the fallback included, is still never saved for reuse.
- **Cost:** at most 1 extra Ignav call when Ignav fails ($0.002 after the free 1,000), always inside the daily caps. The fallback Travelpayouts call is free. No new cloud resource.
- **For Kamal:** nothing to decide.

## How it works
- `lib/http.ts`: `fetchJsonRetry()` makes one retry for a timeout (status 0) or a 5xx. The retry has to fit in a time budget of two timeouts. `beforeTry` runs the cost guard before each try. If the guard refuses the retry, the first error is thrown ("didn't respond", not "paused") and no second call is made.
- `lib/providers/ignav.ts`: `roundTrip()` (used for search, one-way and live check) calls `fetchJsonRetry`. The booking link on click still gets one try.
- `lib/providers/liteapi.ts` is unchanged. Its PM-11 retry (timeouts only) is inside `search()`, which both the 1-city and 2-city paths call, so it covers both. A test now checks the 2-city path.
- `lib/providers/index.ts`: `Sources.fallbackFlights` is Travelpayouts when Ignav is the flight source and a token is set, and null otherwise.
- `lib/orchestrator.ts`:
  - When the flight source fails, the run logs `flights: failed` and then `flights_fallback: done|failed`. With fallback fares it sets `liveFailed`, so curation gets `liveCheck: failed`.
  - The engine adds `live_failed` only to plans that pass every check. The orchestrator also adds it to closest plans (#65).
  - The all-stays-failed error now names the destination city.
  - Every provider failure goes to `recordFailure()`.
- `lib/provider-health.ts`: an in-memory map holding the last failure per source. The message is trimmed to 200 characters, and anything key-shaped (`api_key=…`, `token: …`) is hidden. HttpError messages only name the status and host.
- `app/api/health/route.ts`: adds `failures`.
- I didn't change `src/curation/*` or `src/ui/app.js`. The failure block already matches "didn't load / didn't respond" messages.

## Tests
`tests/phase1/reliability.test.ts` (stubs only, no network, 9 tests):
- `fetchJsonRetry`: a 5xx is retried, a 4xx is not, two 5xx fail, and when the guard refuses the retry no second call is made.
- An Ignav timeout and then a success gives plans, with 2 Ignav calls counted.
- Ignav failing twice with a Travelpayouts token gives the cached fares, the labelled row and note, no saved result, and Ignav in health. With the real SEA–LIS recording (1-stop fares only), there is no plan and the blocking check is `F3_unknown`, not an empty "no trips".
- Ignav failing twice without a token gives "Ignav didn't respond." and the failure block with Try again. With both down, both are named.
- Caps: with Ignav at its last call, a timeout means no retry and 1 call counted.
- 1-city with LiteAPI down: Lisbon is named, there is Try again, and LiteAPI is in health.
- 2-city: a LiteAPI timeout is retried once and the plans are unchanged. A city whose stays all fail is named. A failed leg names its route after one retry.
- Health: last time, message and count are kept, and a key in a message is hidden.

`npm test`: 405 pass (396 before + 9). Also run the image-build way (without `.git`, `docs`, `agents`, `dist`): 405 pass. `npm run typecheck` is clean.

## Open points
- The cached fallback rarely gives a plan that passes every check. Cached 1-stop fares have no connection times (F3), so most routes show closest plans or no plan, and the page says why. That is honest, but it is thin.
- The cached fallback is 1-city only. Travelpayouts has no one-way search here, so a 2-city trip fails with the leg named.
- `failures` is per instance and is cleared on restart. A durable log would need Firestore writes, which means a cost decision for Kamal.
- The exact copy "Cached fare, up to 48 h old; live check failed" is on the Flights row. The plans show the existing `live_failed` note. Using this wording on Plans would mean a `present.js` change, which is out of scope for this task (another engineer is working there).
