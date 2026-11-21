# Wider hotel pool and a varied short list (Kamal #72, item 2)

_Engineer · 2026-11-20 · Not deployed_

## Why
Kamal asked why "VIP Executive Eden Aparthotel" keeps coming up. The cause: `/data/hotels` was called with `limit=50`, so every search priced the same 50 hotels within 4 km of the anchor.

## Summary
- **The pool is now 200 hotels per stay window** (`ITINERA_HOTELS_PER_SEARCH`, default 200, never below one batch).
  - One content call fetches them; they are sorted nearest the anchor first.
  - Rates are fetched in batches of `ITINERA_HOTELS_PER_RATES_CALL` (50), one call at a time. With 200 hotels that is 4 rates calls.
  - Windows run as before: 2-city windows are still sequential (#66); 1-city windows are unchanged.
- **Caps.**
  - Every batch goes through the LiteAPI daily cap (300).
  - If the cap refuses a later batch, the batches already priced are kept, and the run logs `rates_capped`.
  - If the cap refuses the first batch, the window fails and is named, as before.
- **Logged per window:** `pool`, `hotels`, `rate_calls`, `rate_hotels` and `rates_capped`, in the run trace and the log line.
- **A varied short list for the mix-and-match page.** The result shape was agreed with the UI engineer.
  - 1-city: `result.hotels` holds up to 6 hotels, and `result.flight_choices` up to 5 good flights.
  - 2-city: `result.cities[i].hotels` per city, and `result.legs[i].flight_choices` per leg.
  - `result.flights` is unchanged and stays the full list, because present.js and the run summary need it.
- **Cost.** A LiteAPI window goes from 3 calls to about 5–6 (1 content + 4 rates, plus a hotel-types call on a cold cache).
  - A 1-city search with 2 windows: about 10–12 calls.
  - A 2-city search with up to 4 windows: about 20–24 calls.
  - Inside the 300/day cap, that is roughly 12 to 25 searches a day before LiteAPI pauses.
  - LiteAPI's sandbox doesn't charge per call. **For Kamal:** if the live plan charges per rates call, lower `ITINERA_HOTELS_PER_SEARCH`, for example to 100 (2 rates calls per window).

## The list (`src/curation/hotels.js`)
- **Hotels.** Only stays that passed every check are listed. They are grouped by the source's hotel id, across all searched windows.
- **Pick order:**
  1. Hotels in the plans, in plan order, with `in_plans: [plan keys]`.
  2. The cheapest, the closest to the anchor and the best rated. Each is skipped if that hotel is already listed.
  3. Fill up to 6, preferring a hotel that adds a new price band (4 points), a new area (2) or a new hotel class (1). Ties go to the higher rating, then the lower price, then the id.
- **Price bands** are the tertiles of the nightly price among the good hotels.
- **Fields per hotel:**
  - `hotel_id`, `name`, `type`, `stars`, `area`, `address`, `lat`, `lng`;
  - walk, transit and anchor minutes;
  - `review { score10, count }`, `photo`, `description`;
  - `band`, `picked_for` (`in_plan` | `lowest_price` | `closest` | `top_rated` | `variety`), `in_plans`, `nightly_from`;
  - `windows[key]`, the cheapest good offer for those dates: `offer_id`, dates, nights, total, nightly, refundable, deadline, room type, price type and `item_url`. `offer_id` matches the offer's id in `stays_by_window` / `cities[i].stays`, so the page can swap it in.
  - Values the source marks `missing` are null. Same input gives the same list.
- **`flightChoices`** keeps good flights only, ordered by total, then journey time, then id, and keeps at most 5.

## Tests
`tests/phase1/hotel-pool.test.ts` (8 tests, stubs built from the recorded LiteAPI responses):
- **Pool:** one content call with `limit=200`, then rates batches of 50, 50, 50 and 30, nearest first, each hotel priced once, 5 LiteAPI calls in all.
- **The setting:** a pool of 60 gives batches of 50 and 10; a pool of 10 is raised to one batch of 50.
- **Cap:** a cap of 3 gives 2 batches priced, `rates_capped`, and plans still built. With the first rates call refused, the window fails and names LiteAPI.
- **1-city list:** 6 hotels, plan hotels first with their keys, all three bands, several areas, and every window offer found in `stays_by_window`. `flight_choices` has at most 5 good flights, cheapest first.
- **Variety rules** on hand-made stays, covering failures, two windows and the cap of 6.
- **`flightChoices` order.**
- **2-city:** both cities have hotels, legs have `flight_choices`, and no rates batch is over 50.

`npm test`: 452 pass. Also run the image-build way: 452 pass. `npx tsc --noEmit -p .` is clean.

## Open points
- The list is built on the server, so stored runs from before this change have no `hotels`. The UI's `src/curation/mix.js` falls back to building its own list for those.
- The UI engineer is adding `address` (street + city) in normalize.js; `Hotel.address` takes the stay's `address` as is.
