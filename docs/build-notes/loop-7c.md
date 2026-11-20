# Build notes: Loop 7c (L7-2 journey relaxation, L7-T3 multi-room rates)

_Engineer C · 2026-11-19 · branch `worktree-agent-a96f32b2cdd47950f`, on top of `integration` (loops 1–5, 6a, 6b, table fix)_

## Summary
- **L7-2 (R45, AC92):** there is a new one-tap row, "Allow journeys up to 2× the fastest" (`f2_200`, F2 1.5 → 2.0). It is offered alone, and in R24 pairs with the other flight relaxations through the existing pair code: "Allow journeys up to 2× the fastest and connections up to 6 h". The default F2 is still 1.5×.
  - A plan built with it says so in Good to know: "Journey 22 h 00 m, longer than our usual limit (1.5 × the fastest, 21 h 00 m)".
  - The applied note reads "Showing plans with journeys up to 2× the fastest".
- **L7-T3:** when LiteAPI's multi-room rates lack `occupancyNumber`, a 3–6 adult search no longer drops every hotel silently. Fallback rules:
  - (b) Rooms are matched to rates by `adultCount` / `childCount` (fields the real sandbox answer carries). Each rate is used once, within one board and cancellation type. The price is the sum of those rates.
  - (c) With no occupancy info at all, a hotel is kept only when it has exactly one rate per room and the room type's `offerRetailRate` equals their sum, so we know the price covers all the rooms.
  - Any other hotel is dropped and counted as `multi_room_missing`.
  - If every stay drops this way, the Stays step reads "LiteAPI had rates at N hotels, but none for 2 rooms together."
- **Cost:** none. This adds no provider calls and made no paid calls.
- **Tests:** 218 pass, both normally and in a copy without `.git`, `docs`, `agents` and `dist`. `npx tsc --noEmit` and `npx next build` pass.

## What changed (all additive)
- `config/good-criteria.json`: one new `relaxations` entry, `f2_200`, placed before `f3_360` so pair labels read "journeys … and connections …". `version` is unchanged, to avoid a conflict with Engineer A's config edits. The PM may bump it.
- `src/curation/engine.js`: one line in `evaluate` stores `fastest_journey_min` on each flight, so the plan can name the usual limit.
- `src/curation/present.js`:
  - one Good to know rule in `planWarnings`, measured against the default config (the same pattern as the R24 F3 and F4 lines);
  - one `RELAXED_TEXT` entry.
- `lib/providers/liteapi.ts`:
  - new `multiRoomOptions` and `multiRoomCounts`;
  - `roomOptions` is now exported and tags each option's `via`;
  - the search adds `rooms`, `multi_room_missing` and `multi_room_fallback` to the window stats when more than one room is asked for.
- `lib/providers/types.ts`: three optional `StayStats` fields.
- `lib/stay-notes.ts` (new): `multiRoomNote` and `multiRoomMissing`.
- `lib/orchestrator.ts`:
  - the log line gets `rooms= multi_room_missing= multi_room_fallback=`;
  - the stays run-log step gets `details.multi_room_missing` and the line in its note;
  - both Stays `done` events carry the line when it is the reason for 0 stays. A soft-wish note (`searchNote`) still wins on the final event.

## Tests
- `tests/loop7c.test.js` (L7-2). Only one T3 flight was recorded (rev 00014), so the fixture rebuilds the 24 live itineraries in the recorded shape (BOS → ICN → KIX, Korean Air) and prices them against the 59 recorded T3 stays:
  - 9 flights fail F3 with a 45 min connection, including the fastest (14 h each way).
  - 14 flights take 22–26 h and fail only F2.
  - 1 flight comes back in 28 h 40 m, over 2×.
  - Result: 0 plans, F2 blocks, one row "Allow journeys up to 2× the fastest" (3 plans). Applying it gives plans from the 22–26 h flights only, never the cheaper over-2× one, along with the Good to know line and the applied note.
  - In the pair shape, the slow flights also have a 5 h 30 min connection, which gives exactly one pair row.
- `tests/phase1/loop7c.test.ts` (L7-T3):
  - rules (a), (b) and (c), including the cases that must drop: an offer equal to one room's price, one rate for two rooms, and no offer total;
  - a 3-adult search with no `occupancyNumber` gives a stay priced for both rooms and `multi_room_fallback: 1`;
  - in a 6-adult orchestrator run where every hotel drops, the Stays step note, the run-log `multi_room_missing: 2` and the log line are checked.

## Known issues / for the PM
- **AC92's numbers don't add up:** with the fastest at 14 h, 2× is 28 h, so a 27 h 40 m flight is under 2× and would pass. The fixture uses 28 h 40 m instead. Please fix the AC: either 28 h 40 m, or a fastest of 13 h 30 m.
- **Live T3 isn't recorded:** the 24-itinerary live T3 (rev 00018) isn't in `tests/recorded`, so the fixture is T3-shaped, not the live answer. Recording it during the PL's next live check would let the test replay it.
- **Fallback (b) is an assumption:** it trusts that a rate's `adultCount` describes one room. The sandbox data (`real-liteapi-rates.json`) supports this: one room, 2 adults, `adultCount: 2`. A live 4-adult answer would confirm it.
- **The "N hotels" count:** the page line uses the largest count across stay windows, not a sum, because windows mostly ask about the same hotels. The run log keeps the sum.

## Next
- PL: one live 4-adult search (Lisbon, 2 rooms). Check `multi_room_missing` / `multi_room_fallback` in the log line. If `occupancyNumber` is present, both should be 0 and stays should appear as before.
- PM: fix AC92's 27 h 40 m. Optionally bump the config `version`.
