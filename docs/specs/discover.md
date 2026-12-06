# Discover: "where should I go?" (phase 1)

_Owner: PM, 2026-11-22. Status: **proposal, waits for Kamal** (questions at the end). Builds on the versions board (`docs/specs/compare-plans.md`, #102), any-city lookup (`lib/places-learned.ts`), free cached fares (`lib/providers/travelpayouts.ts`, month fares), #57/#58, #64._

Kamal: "I describe my ideal setup (somewhere warm, in forests, or whatever), and it suggests. Not necessarily big cities."

## Flow
- **Start.** (COPY-1: the "Not sure where? Describe it." line under the trip box was removed; the title already says it.) Typing a feeling with no destination ("somewhere warm, forests, quiet, 5 nights in March") also starts it.
- **One question at most.** If the words leave out when, how long or who's going, the AI asks one short question. Otherwise it goes straight on. Home comes from the last trip.
- **Suggest.** Haiku fills a template with 3 places (the board's 4-version limit; "others?" swaps in up to 2 fresh ones, asking which to drop): towns, islands, parks and lodges, not only big cities. Each one comes with why it fits, the best time to go, and the month it read.
- **Check.** Code learns each place through `learnCities` (real coordinates, nearest airport) and pulls one cached month fare per place. Places that fail the check are dropped without comment. If fewer than 3 pass, the AI is asked once for replacements.
- **Show.** The suggestions are versions on the existing board: tiles, then Side by side, with a Place row. The chat says the trade-off in 1–2 sentences.
- **Pick.** Clicking a tile or saying "Madeira, let's do it" fills the brief (place, month or dates, party). From there it's today's flow: one typed yes, then the paid search, then the plans. The other suggestions stay as versions and can still be priced.
- **No spend before the pick.** Discovery uses Haiku and free cached fares only.

## Who decides what
| AI decides (#57, shown and editable) | Code checks (facts, hard limits) |
|---|---|
| Which places fit the words; the "why" (≤ 2 lines) | The place is real: valid IATA and country, coordinates in range, a real time zone (`checkCity`) |
| Best season and suggested month | Nearest airport within the transfer cap (Q2). A town with no airport of its own gets one through the transfer line |
| How "warm", "remote", "not too far" read | Flights "about $": a cached Aviasales fare (≤ 48 h, economy, per adult × party). If there's none, it reads "Fare on search". Never an AI number |
| Mix (town, nature, coast) | Door to door "about": the cached fare's durations + stops + transfer (road km ÷ 60 km/h, rounded to ½ h). With no fare, it's a distance estimate, labelled as one |
| | Party with children: no cached fare, so "Fare on search" |

The AI writes no prices, durations or distances. Code fills every number and labels it.

## Suggestion card (tile = column head)
Name, region and country · type (town / island / park / lodge area) · **Why it fits** (AI, ≤ 2 lines, echoing the traveler's words) · **Best time** (AI, e.g. "Mar–May, ≈ 22 °C, Itinera's read") · **Getting there:** fly to FNC, 25 min transfer (code) · **Door to door:** about 14 h, 1 stop (code) · **Flights:** about $1,180 for 2, cached (code) · **Stay:** "lodges and cabins on search" where the hotel source has that type, otherwise "hotels on search" · one action: **Plan this →**.

Mock: the board in `docs/design/compare-plans-mock.html`, with these rows in place of the dates rows.

## Cost per discovery
1 Haiku suggestion call (≈ $0.01) + up to 5 new places learned (3 + up to 2 replacements) (≈ $0.002 each, already kept places are free) + ≤ 5 free Travelpayouts calls. **≈ $0.01–0.03, 0 paid searches.** It goes through the existing $ caps and cost guard, so it's refused with 0 calls when they're hit. `MAX_NEW_CITIES` goes from 3 to 5 for discovery only (not a cost cap).

## Acceptance criteria (fixtures, no live spend)
1. "somewhere warm with forests, 5 nights in March, 2 adults" gives 3 cards, each with a why, a best time, an airport and a door-to-door line. 0 paid searches are logged.
2. At least one card in the warm/forest fixture is not a capital or a top-20 city (the template asks for it, and the fixture asserts it).
3. A suggested place that fails `checkCity` (bad coordinates, or the airport past the cap) is dropped, and the replacement round keeps the count at 3.
4. Every $ on a card comes from a cached fare and says "about … cached". A stubbed empty fare shows "Fare on search". No $ appears in the AI's text (tested).
5. A party with a child shows "Fare on search" on every card, with no Travelpayouts call.
6. When the $ cap is hit: 0 Haiku calls, one plain line in the chat, and Home still works.
7. Picking a card fills the brief (place, month, party) and stops at the usual yes. The paid search runs only after the typed yes.
8. The suggestions are one trip in Your trips. Reopening it shows the same cards without a new Haiku call (kept).

## Questions for Kamal
1. **Home airport:** take it from the last trip and show it as "from Seattle · change"? *Recommend yes.* It goes into the phase-4 profile later.
2. **Transfer cap for small places:** what's the furthest drive from the airport? *Recommend 3 h* (today's lookup allows 150 km. For discovery that becomes about 3 h by road, and anything further is dropped).
3. **How many suggestions:** 3 per round, "others?" for a fresh round? *Recommend yes.* 3 keeps the board calm and fits the 4-version limit.

## Kamal's answers (2026-11-23)
1. Home airport: if there is a previous search, assume that airport but confirm it with the traveler ("from Seattle? · change").
2. Drive from the airport: ask how comfortable the traveler is with driving; the AI turns the answer into a limit (no fixed 3 h).
3. Suggestions: 3 per round, plus "others?" for up to 2 fresh ones.
Status: approved; build after HOTEL-1 and the queued small build.
