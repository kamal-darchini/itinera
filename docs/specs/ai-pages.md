# AI-composed pages and flow (decision #59)

_Owner: PL (acting as PM). Status: phase 1 in build._

## Summary
After a search, one Claude Haiku call returns a short **layout plan** for this trip. The code renders that plan with our existing, tested blocks. The AI never writes HTML or numbers. Required blocks are always added back. On any failure the page falls back to today's fixed layout. Everything sits behind the switch `ITINERA_AI_LAYOUT` (default off), with a `?layout=ai` override for the PL's live checks.
- **Cost:** 1 extra Haiku call per search (about $0.001–0.003), counted under the existing caps. Approved by Kamal in #59.
- **Phase 1:** Plans page and Plan page.
- **Phase 2:** the AI picks the questions on Check your trip.

## The layout plan (what Claude returns)
A plain JSON object, kept small (≤ 8 unions, ≤ 15 properties; it gets its own schema-size guard test like the intake's):
- `plans_page`: an ordered list of section ids from this library:
  - `lead` (the hero line about the best fit)
  - `compare_table`
  - `cards` (one card per plan, for 1–2 plans or very different plans)
  - `notes`
  - `found_flights` (no-plan only)
  - `how_we_picked`
- `compare_rows`: an ordered list of row ids for `compare_table`, drawn from `total, why, flight, bags, stay, class, reviews, cancel, warnings, prices` (2-city ids included). Rows it doesn't list go under "More details".
- `plan_page`: an ordered list from `why, journey, flight_timeline, stays, breakdown, book`.
- `emphasis`: up to 3 ids to highlight (e.g. `walk`, `class`, `layover`). Rendered as the existing bold or lead styles.
- `why_lines`: one short line per plan key, written in the traveler's terms. Numbers in it must match the data, or the line is dropped (see Validation).

The input to the call is the brief (with its prefs and quotes) plus a compact summary of the plans (keys, totals, stops, walk minutes, class, reviews and cancellation). No raw provider data, no prices beyond the totals.

## Validation and fallback (non-negotiable)
- Unknown ids are dropped. Required items are appended in their default places if missing:
  - Plans page: total, prices (Prices checked) and the honesty note.
  - Plan page: breakdown and book.
- A `why_line` that contains any number not present in the plan summary is dropped (we never show AI-made numbers).
- Timeout 4 s, any error, or switch off → today's layout, with nothing shown to the traveler about it.
- The run log records `layout: {source: 'ai'|'default', plan, ms, usd}` (L7-T2 log).

## Acceptance (phase 1)
- **AP1:** with the switch off, every page is byte-for-byte what it is today (existing tests pass unchanged).
- **AP2:** with a stubbed layout plan, Plans renders the sections and compare rows in the plan's order, with the unlisted rows under "More details". Total and Prices checked are always present.
- **AP3:** a plan that omits required blocks gets them back. Unknown ids are ignored. A `why_line` with a made-up number is dropped.
- **AP4:** timeout or error → default layout; the run log says `source: 'default'`.
- **AP5:** the schema-size guard for the layout call passes; one Haiku call per search, counted by the cost guard.
- **AP6:** at 400 px and 1280 px: no sideways scroll, 44 px taps, no console errors (T1, T2, T3).
- **AP7 (PL, live):** with `?layout=ai` on the deployed build, T1 ("luxury, very walkable") leads with the stay and walk; T3 (family, connections) leads with the flight timeline. Kamal judges whether it reads better.
