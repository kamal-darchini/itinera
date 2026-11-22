# The AI owns the page, phase 1 (approved item 6)

_Owner: engineer, for the PL. 2026-11-22. Kamal: "i really want the AI to own the whole page - eventually even dynamic location of flight cards and hotels." North star: a very easy flow, a clean page, the fewest controls, the AI in charge. Principles #57/#58: the model decides from the traveler's words, code checks. Builds on #59/#62 (the AI layout), #93/#94 (show, act), CALM-3 (a late layout never moves the reader), LAYOUT-1 (the layout call is fast)._

## The idea
Every card grid (a step's flights, each leg's flights, each city's hotels) and the plan are composed from parts with stable ids: cards (`flight:<id>`, `hotel:<id>`), groups (`group:<scope>:<n>`), plan parts (`journey`, `flight`, `stay-<city>`, `costs`, …). One arrangement model (`src/curation/arrange.js`) says how a scope is drawn; the AI layout writes it once per search, the chat changes it on request, and code checks it every time it is drawn.

## What the AI decides (per scope)
- **Groups and their order:** up to 3 titled groups ("Nonstop", "Quiet and close to Chiado", "Apartments and family rooms"), each with a **basis** (what puts a card in it: nonstop, at most one stop, no overnight, a departure time of day, one airline; for hotels the categories' own tests: closest, 5★, 4★, top rated, best value, free cancellation, family, within budget, a story; or any / our picks), the cards in it (or "every card that fits the basis"), and how big it draws (regular, big, compact).
- **What is folded:** a group can fold under "Show N more · <the labels inside>", and so can the picks it left out (rest: show or fold).
- **What stands out:** up to 2 featured cards, each with a short reason in the traveler's terms.
- **Grouping by a fact** instead (group_by: stops, airline, departure time of day; hotel class): code forms the groups and their titles from the data. Neighbourhoods are the model's own groups (titled by the neighbourhood each address is in): the source's "area" is mostly a street address, so code can't group by it honestly.
- **Your plan:** the order of its parts and which are folded.
- Tailored to this traveler from their words: a nonstop-only traveler sees the nonstops first and the rest folded; a family sees family rooms first; a light sleeper's hotels lead with the quiet, close ones.

## What code guarantees (checked every time a scope is drawn; any failure draws the default)
1. **Only real ids:** a card the step can't offer (unknown, unpriced, failing a check) is dropped; a basis is verified per card (a 1-stop flight never sits in "Nonstop"); an empty group is dropped; with nothing left, the default. **First titles (AI-6c):** when a group the arrangement put first found no card, the group now shown first gets a title from its cards' facts or its verified basis ("1 stop", "Connecting flights", "Top rated", "4★ hotels") or none, never the words written to follow the dropped one ("Other connecting options"); code's own catch-all ("Other times") is never first. A nonstop wished (the traveler's toggle, or a nonstop group the arrangement asked for) with none among a grid's flights is said once above it, from the flights: "No nonstop on this leg." (1 city: "on this route", or "both ways" when only one direction has one).
2. **Numbers and claims from data only:** a group title or a reason with a number that is not in its cards' facts (or the traveler's words) is dropped; titles ≤ 40 characters, reasons ≤ 90, checked like the why lines. A title or reason that claims a pick's distinction (cheapest, fastest, nonstop; best value, top rated, closest) stands only when a card in it carries that label or the group's basis is that test (live: "Fastest of the set" on a card that wasn't). A reason that contradicts the card's trade-off line is dropped (code wins). Its own groups win over a group_by sent with them; a group the traveler asked for that no card fits is said in the chat, not drawn around.
3. **Nothing hidden:** every labelled pick (Recommended, Cheapest, Fastest, Nonstop, Best value, Top rated, Closest) stays on the page; at most folded, under a fold that says how many and which labels. "See all" keeps every option.
4. **Book and the total always reachable:** plan parts are ordered or folded, never hidden; the total bar and Book stay pinned; the price breakdown can fold, never go.
5. **The traveler wins:** an arrangement asked in the chat replaces the AI's for that scope (the AI never overrides it); the card they have chosen and a card they asked to see are never folded.
6. **Calm:** a late AI arrangement never moves what the traveler is looking at (CALM-3): a scope already drawn keeps the arrangement it was drawn with until the traveler leaves it; a chat change glides the cards to their new places (220 ms, transform and opacity only, none with reduced motion); no layout shift.

## What stays fixed
The steps themselves (Flights → each city's hotels → Your plan), the summary and status lines, the progress strip, the cards' contents and prices (code-built), the categories row on a hotel step, "See all", the pinned selection bar, the total bar and Book.

## How it runs
- **Flights and the plan:** one short Haiku call (`composeArrangement` in `lib/layout.ts`, thinking off, the instructions and a fixed template cached) starts as soon as the flights are judged, while the hotels are still being searched, so the Flights step is drawn arranged when the plans land; it also orders the plan's parts. Measured: 1.1–3.1 s, ≈ $0.0002 (cache warm) to $0.0005.
- **Hotels:** the same call for each city's hotels right after the plans, beside the layout call (neither waits for the other); they apply when a hotel step is drawn. Measured: 1.7–4.4 s, ≈ $0.0002–0.0007. Both: ≈ $0.0005–0.0012 a search on top of the layout's $0.0008.
- **The chat:** one new free tool, `arrange` (view only, undoable, checked on the server against the results and on the page against what the step can draw): "put the nonstops first", "show me only the 5★ hotels big", "group the hotels by neighbourhood", "move the Porto hotel above the flights on my plan".
- Kept with the trip (`result.arrange`), so a reopened trip draws the same arrangement; a chat arrangement lives in the tab like `show`'s.

## Phase 2 (not built)
The AI places parts across steps (a hotel shortlist beside the flight that suits nap time; the Porto hotels next to the flights), picks which category tab opens first, writes the step headings, and composes the plan's head (which facts lead); a "why it's arranged this way" line on request; live evals of the arrangements.
