# Build notes: Loop 7a (multi-city foundations)

_Engineer · 2026-11-20 · decision #52 · `docs/specs/multi-city-proposal.md` · built before the loop 7 ACs; the search is in loop 7 (L7-3)_

## Summary
- **Brief model.** A 2-city trip keeps the 1-city brief shape and adds two fields:
  - `stops`: `[{city, nights, mark}, {city, nights, mark}]`, in visiting order. `stops[0].city` is `destination.value`, and the nights add up to `dates.nights` once both are known.
  - `between`: `{mode: 'flight' | 'train' | 'self' | null, mark, said}`.
  - A brief without `stops` is a 1-city trip, exactly as before. `isMultiCity(brief)` tells the two apart.
- **Intake, keyword parser:**
  - "Lisbon and Rome" and "4 nights in Lisbon then 3 in Rome" give the 2-city brief.
  - Nights come per city ("4 nights in Lisbon", "then 3 in Rome", "Lisbon for 5 nights"). When one city's nights are given with exact dates, the other city gets the remaining nights.
  - When the split is missing, one question offers splits of the trip ("4 in Lisbon, 3 in Rome" …).
  - 3+ cities, or a second city we don't have, stay "not supported yet" and are named.
- **Intake, Claude:** a new `multi_city` block in the schema (`cities` in order with nights, `between_mode` none / flight / train, `between_said`) gives the same brief. Readings without it keep the keyword result.
- **Kamal's rule (#52):** if the text doesn't say how to travel between the cities, there is ONE question: "Include travel between Lisbon and Rome?", with Flight / Train / I'll arrange it myself. Nothing is assumed. "fly to Rome" and "train to Porto" are recorded as said, quoted, and not asked.
- **Validation:** `lib/validate.ts` accepts a 1-city brief unchanged. It checks a 2-city brief: 2 known, distinct cities, the first being the destination, nights that add up, a known `between` mode. It refuses one whose questions aren't answered.
- **Not built yet:** search, pricing and Plans for two cities.
  - The search route answers "Searching two cities comes in the next build." (400).
  - Both page backends say "Two-city search is coming next", so the page never searches one city of a 2-city trip.
- **UI:**
  - The route chip reads "Seattle → Lisbon 4 → Rome 3", and a chip "Lisbon → Rome: flight" has a menu with the three answers.
  - The split and between questions answer like the others.
  - The "we'll start the search" lead and arrows are shown only when a search can actually start.
- **Data:** Rome is added to `fixtures/places.json`, with FCO in `fixtures/airports.json`. It is Kamal's own example. The alias is "rome" only, because "roma" is Mexico City's Roma Norte.
- **Cost:** none.
- **Tests:** 210 pass, also image-build style. `tsc` passes. At 400 px the page width stays at 400 on every screen, with no console errors.

## Tests
- `tests/loop7a.test.js`:
  - the 2-city brief;
  - the split question and its answer;
  - Kamal's between question;
  - "fly to Rome" / "train to Porto" recorded as said;
  - 3+ cities and an unknown city stay "not supported yet";
  - 1-city briefs are unchanged;
  - the nights must add up after a date change;
  - the sample backend refuses to search one city of a 2-city trip.
- `tests/phase1/loop7a.test.ts`: the Claude schema and readings (2 cities, 3 cities, 1 city, bad nights → keywords), and `validateBrief` on 1-city and 2-city briefs.
- **Changed tests (decision #52):**
  - Rome is now a known city, so the PM-1 / PM-4 tests about an unknown second place use Vienna instead.
  - AC4's "2 destinations" became 3.
  - The loop-3 "lisbon and porto" case now expects a 2-city brief.

## Decisions I made
- The 2-city brief is an additive `stops` / `between` shape, with `destination` = the first city, so every 1-city code path is untouched.
- A between-city answer from the text is quoted from the traveler's own words.
- The not-supported text now reads "one or two destinations".
