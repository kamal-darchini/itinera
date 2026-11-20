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

## Phase 2: the AI picks the questions (Check your trip)
**Goal:** ask only what matters for this trip, in the traveler's terms, and show Claude's reading of their limits as chips they can change.
- **No extra call.** The intake reading (one Haiku call) also returns `questions`: up to 3 items, each `{id, ask}`. `id` comes from a fixed list of question types we can act on: `dates`, `travelers`, `children_ages`, `nights_split`, `between`, `budget`, `walk`, `connections`, `cabin`, `hotel_class`. `ask` is the wording, in the traveler's terms (≤ 90 chars, no numbers that aren't in their words or the brief). The answers are still our fixed answer sets for that id, so the code can apply them.
- **Merge rule:** required questions from the code (missing dates, origin or destination, unsupported) always stay and come first. The model's questions fill the remaining slots, up to 3 in total. An unknown id or a duplicate is dropped. If the reading came from the keyword fallback, today's questions are used, unchanged.
- **Skip rule (unchanged):** with no questions and no guesses, the search starts straight away.
- **Pref chips (Loop 10 R66, finish):** draw the chips already built in `present.js`/`prefs.js` (e.g. "Connections up to 3 h (you said "short connections")"), with their menus via `setBriefField('pref:…')`. Prefs set on the page survive the re-read (`reapplySet`, AC139).
- **Schema:** stays within the size guard (≤ 12 unions, ≤ 24 optional, and under rev 00023's grammar numbers). The questions list is a plain array of `{id (enum of 10), ask (string)}`.

**Acceptance**
- **AQ1:** for a family trip with no ages, the model's question asks for the children's ages in plain words, and the answer applies.
- **AQ2:** for "luxury, walkable" with known dates, nothing is asked: no questions, so the search starts straight away.
- **AQ3:** required questions always win, and unknown or duplicate ids are dropped. With the keyword fallback, the questions are exactly as before.
- **AQ4:** the schema-limits test passes, and the live reading is source=claude (PL check).
- **AQ5:** the pref chips render with the traveler's quote, and a menu pick sets "(you set it)" and survives the re-read.
- **AQ6:** at 400 and 1280 px: no sideways scroll, 44 px taps, no console errors.
