# Take it with you (roadmap #5)

_Engineer · 2026-11-20 · Not deployed_

## Summary
- The Plan page has two new quiet actions in its action row, next to Copy link and Print: **Add to calendar** and **Send to my partner**. Both are made in the browser from the plan as shown, with swaps included. No server call.
- **Add to calendar** saves `itinera-<cities>-<start>.ics`:
  - one event per flight segment;
  - a "Check in" and a "Check out" event for each stay, in 1-city and 2-city;
  - for a 2-city trip by train, bus or on your own, an all-day "Lisbon to Porto (train or bus, not booked)" event.
- **Send to my partner** opens the phone's share sheet (`navigator.share`) when there is one, and otherwise copies the text. The text has:
  - the dates and the party;
  - each flight with its local times;
  - each hotel with its address or area, its dates and whether it can be cancelled for free;
  - the total and "Not booked yet.";
  - "Prices checked …" and the share link.
  It has no offer ids and no source names.
- **Cost:** none. **For Kamal:** nothing to decide.

## How it works (`src/ui/takeaway.js`)
- **Flight times.** Flights carry a local clock time plus a UTC offset (`dep_tz` / `arr_tz`), so each event is written in UTC (`DTSTART:20271004T140500Z`). That is exact in every calendar, shows in the viewer's own zone, and needs no `VTIMEZONE` blocks, which we couldn't generate correctly from offsets alone. The description repeats the local times and their offsets: "Departs Seattle (SEA) Mon Oct 4, 7:05 am local time (UTC−07:00)".
- **Stays.** Check-in and check-out are all-day events (`VALUE=DATE`), so they never move with the viewer's zone. The hotel's own time is in the title when the source lists it: "Check in: Casa Graça (from 2:00 pm)".
- **RFC 5545 basics:**
  - CRLF line endings;
  - lines folded at 75 octets, never inside a UTF-8 character;
  - TEXT values escaped (`\\ \; \, \n`);
  - `VERSION`, `PRODID`, `CALSCALE`, `METHOD:PUBLISH`;
  - per event: `UID`, `DTSTAMP` and the share link as `URL`.
  UIDs are a hash of the plan and the event, so importing the same plan again updates its events instead of duplicating them.
- **Cached fares** whose flight number is unknown ("UA ?") show the airline only. Flights whose connections aren't known say "Connecting flights not confirmed".
- **Address.** LiteAPI's `hotel.address` now passes through to the normalized stay as `address`; this is the only change in `lib/providers/liteapi.ts` and `src/curation/normalize.js`. The summary and the calendar use the address when there is one, and the area otherwise. `area` itself is unchanged.
- **Browser side.**
  - `downloadIcs` saves the file through a Blob link with `download`; phones open it in Calendar.
  - `sendSummary` uses `navigator.share`. A closed share sheet does nothing; any other error falls back to `copyText` from share.js.
  - The status line beside the button says "Copied. Paste it in a message." or "Sent.".
- **`app.js`, kept small.** It has one import, the two buttons in `planHeadActs`, two lines in `wireShare`, and one `takeAway()` function. That function finds the plan with `currentPlan` (swaps included), builds the share link with `planHash`, and reads the checked time from `S.checkedAt`. It doesn't touch `present.js`.
- **`styles.css`.** `.takelink` matches Copy link: meta size, ash colour and a 44 px target. It is hidden in print, like the other actions.
- **`scripts/build.mjs`.** `src/ui/takeaway.js` is in MODULES after `share.js`, and `dist/itinera-prototype.html` is rebuilt.

## Tests
`tests/takeaway.test.js` has 9 tests, using sample data and hand-made 2-city offers. A small in-test RFC 5545 checker covers:
- CRLF only and lines of 75 octets or fewer;
- BEGIN/END nesting, VERSION and PRODID;
- per event: one UID, DTSTAMP and DTSTART, a DTEND after DTSTART, UTC or DATE values;
- no unescaped `,` or `;` in TEXT values.

The tests:
- (a) 1-city: one event per segment plus 2 stay events. The UTC times are right across Seattle −07:00, Newark −04:00 and Lisbon +01:00, including a flight that lands the next day. The output is stable.
- Escaping and folding: a hotel name with `,` and `;`, and a long UTF-8 line that unfolds to the original.
- (b) The exact 1-city summary text, with no offer ids or source names. An address wins over the area.
- The party line, with children's ages.
- (c) 2-city calendar (3 legs across zones and 4 stay events) and the exact 2-city summary. A train or bus day between the cities is in both the summary and the calendar.
- The share sheet, a closed sheet, the copy fallback and a failure. The Blob download, with type `text/calendar`.

`npm test`: 431 pass. Also run the image-build way (without `.git`, `docs`, `agents`, `dist`): 431 pass. `npx tsc --noEmit -p .` is clean. `node scripts/build.mjs` builds 20 modules.

## Open points
- Check (a) also asks for "opens in Apple Calendar". That needs a real device or the Mac app, which I didn't do here. The file uses only the most widely supported parts of RFC 5545 (UTC times, DATE values, no VTIMEZONE).
- I didn't try the two buttons in a browser; the tests cover the module, not the page.
- When a run has no id (local sample, no backend), the text and the calendar have no link; Copy link isn't shown there either.
