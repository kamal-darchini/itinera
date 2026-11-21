# Mix and match (decision #72, Kamal round 7)

## What changed
- **Plans page:** context line, then "Choose your flight" (3–5 cards), then "Choose your hotel" (3–6 cards), then a sticky bar with the pair, its total for the party and "Review plan →".
  - The suggested plans (Lowest price, More comfort …) are one-tap "Suggested:" chips.
  - Plan 0's flight and stay are preselected and marked "Recommended". The plan order follows the AI layout when there is one.
  - 2-city trips show flights per leg, then hotels per city.
  - The #15 comparison table is unchanged. It now sits in a fold: "Compare the suggested plans side by side".
- **Hotels are cards, not table rows.** Each has one photo, its facts, the price for the stay, "Open in Google Maps" and "Photos and details". **This supersedes #15 for hotels** (Kamal asked for room for images). Flights are compact cards.
- **Re-pricing:** a hotel's price depends on the stay window that the flight's landing day sets.
  - When the chosen flight moves the window, each hotel is re-priced from the windows already fetched (`staysFor` for 1-city; `cities[i].stays` by check-in and check-out for 2-city).
  - A hotel with no price for those dates is grayed out with "Not available for these dates." or "We didn't search hotels for these dates." Nothing is guessed.
- **Review plan →** opens the matching suggested plan. Otherwise it opens the nearest plan with the chosen parts swapped in, using the existing swaps; that plan reads "Your plan". For 2-city it opens a "Your plan" with a code-built line against Lowest price.
- **Google Maps:** a plain search URL with no API or key (`https://www.google.com/maps/search/?api=1&query=<name, address or area and city>`). It opens in a new tab with `rel=noopener` and appears on the cards, the Plan page and the pop-up. `stays[].address` now comes from LiteAPI (`address`, `city`). `www.google.com` is allowed in `scripts/build.mjs`.
- **Flight line:** at a connection airport the order is Arrive → Layover → Depart, top to bottom. Outbound and return are separate blocks headed "Outbound · Fri Oct 1" and "Return · Fri Oct 8".

## Code
- `src/curation/mix.js`: pure functions (`mixOneCity`, `mixTwoCity`, `hotelPrice`, `flightCard`, `hotelCard`, `mapsUrl`).
  - They use the server's `result.hotels` / `result.flight_choices` (2-city: `cities[i].hotels` / `legs[i].flight_choices`) when present, after the plan items.
  - Otherwise they build a varied list: plan items, then cheapest, best rated and closest in turn.
- `src/ui/app.js`: `mixHtml`, `wireMix` and `reviewMix`. Tests are in `tests/mix.test.js`.
