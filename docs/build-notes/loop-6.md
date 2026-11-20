# Build notes: Loop 6 (UI: book and decide)

_Engineer B · 2026-11-19 · spec §2.8 R40–R43, AC84–AC90 · design `docs/design/loops-4-5.md` (L4-D3, L4-D8, L4-D12) · PM-9 (decision #49, Q11 (b))_

## Summary
- **R40, Book panel (L4-D3):** the panel is now a table, one row per part in booking order: Step ("1 · Flight", "2 · Stay") · What · We saw · Link. The "Book →" button keeps its label.
  - It opens with the lead "You book two parts on two sites: …".
  - We saw: the price for the party with its age ("Seen 3 h ago · may have changed" / "Checked live 12 min ago" / "Our estimate, not a live price"), plus "Includes about $X for bags, paid to the airline" when bags are estimated above $0.
  - Each link says what it opens: "Opens this flight", or "Opens a search for your dates; look for UA 1288 at 7:05 am" / "… look for Casa Graça". A 2-room stay adds "Pick 2 rooms there".
  - Kept from today: Loop 4's "Ask <stay> about pets before you book." (under the Stay), PM-10's child-fare line (under the flight's price) and "No booking link (test mode)".
  - The new note sits under the table. On phones the rows stack (What / We saw / Link) and the panel shows whole.
- **R41, why on the Plan page (L4-D8):** the plan's "Why this one" text sits under the R13 line, identical to its comparison cell, and is hidden after a swap ("Your plan").
- **R42, phone flight summary (L4-D12):** at ≤ 640 px, one line per direction above the Flight table, e.g. "Out · Mon Oct 4 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m". The table stays. The swipe hint reads "Swipe the table to compare flights →" and shows only while alternatives are open. Above 640 px there are no summary lines.
- **R43, a refundable rate at the same hotel (PM-9):** when a plan's stay is non-refundable, its Free cancellation cell reads "No · refundable at this hotel for +$50", with the sub "Free until Feb 18", and the Plan page Stay table shows the same sub line. This happens only when a refundable offer exists that matches on all of these:
  - same source and `hotel_id`
  - same stay window, and it passed every check still on
  - same number of rooms
  - costs more

  Nothing else changes: plans, totals, ranking and the R20 line are the same. A "Same" cell stays "Same". No new call: LiteAPI already returns both offers, and `mapLiteapiHotel` now carries `hotel_id`.
- **Cost:** none. No deploy and no paid calls. The LiteAPI call count is unchanged (asserted in `tests/phase1/loop6.test.ts`).
- **Tests:** 221 pass, also the image-build way. `npx tsc --noEmit` and `npx next build` pass. `dist` is rebuilt.

## What changed (files)
| Item | Files |
|---|---|
| R40 | `src/curation/present.js`: `bookPanel`, `BOOK_LEAD`, `BOOK_PANEL_NOTE` (`bookRows` kept for older callers and tests). `src/ui/app.js`: the Book panel render. `src/ui/styles.css` |
| R41 | `src/ui/app.js`: `.pwhy` under the R13 line. `src/ui/styles.css` |
| R42 | `src/curation/present.js`: `flightSummaryLines`. `src/ui/app.js`: `.fsum` and the hint toggle. `src/ui/styles.css` |
| R43 | `src/curation/present.js`: `refundableAtSameHotel`, `cancelCell` (comparison cancel cell, Stay table `cancellation_sub`). `src/curation/normalize.js`: `hotel_id`. `lib/providers/liteapi.ts`: one line, `hotel_id: hotel.id`. `src/ui/app.js`: one line in `stayRowHtml` |
| Tests | `tests/loop6.test.js` (10), `tests/phase1/loop6.test.ts` (1) |

I didn't touch the intake files (Engineer A's multi-city). In `lib/` there is one additive line in `liteapi.ts`, as the spec lists. The Plan detail headers and the "Out · …" order are Engineer A's (`f20c98d`), and I kept them.

## How each AC is tested
| AC | Test |
|---|---|
| AC84 | `loop6.test.js` › AC84 (T2 sample, Fastest, "look for Miradouro Suites") |
| AC85 | `loop6.test.js` › AC85 (a)–(i), "Book on" only on (a), no "package"/"bundle"; L4-D3 tests |
| AC86 | `loop6.test.js` › AC86 (labels, CSS). Headless Chrome at 400 px: the panel is 708 px of 708 (nothing cut), no sideways scroll, nothing under 44 px |
| AC87 | `loop6.test.js` › AC87, L4-D8. Browser: shown for Lowest price and Fastest, gone after a swap |
| AC88 | `loop6.test.js` › L4-D12 (lines, one way, CSS). Browser: summary visible at 400 px and hidden at 1280 px; the hint appears only after "Swap in…" opens |
| AC89 | `loop6.test.js` › AC89 (+$50, "Free until Feb 18", Stay table sub, plans/totals/R20 unchanged) |
| AC90 | `loop6.test.js` › AC90 (a)–(e), plus different rooms and no `hotel_id`. `phase1/loop6.test.ts` › AC90f (real recording: every stay has `hotel_id`, still 3 calls) |

## Decisions I made
- **"Same window and passed every check" = the plan flight's good stays** (`staysFor(plan.flight)`). That list is exactly the stays priced for that window that passed every check still on, so no new check code is needed.
- **The cheapest matching refundable offer** gives X. X is shown only when it is above $0.
- **"Pick N rooms there"** is appended to the link hint, after a period.
- **PM-10's child-fare line** is placed under the flight's "We saw" price, because it is about that price.
- **No sample fixture for PM-9.** Every sample plan stay is refundable today, and a non-refundable one would change several sample-route results and their tests. AC89/AC90 use test-built offers; live LiteAPI data carries both offers.

## Known gaps
- AC90f's "a hotel with both, if the recording has one": the recording has none (two hotels are NRFN only, one RFN only). The test says so and checks the fact on a pair built from a recorded offer.
- `scripts/check_prototype.py` doesn't check the loop-6 panel yet.

## After loop 6: P0 hotfix, the date panel, two copy fixes

**Find plans P0 (Kamal, rev 00019), commit `371ffef`:**
- Values the traveler set by hand survive the re-read at Find plans.
- A field that already had an answer isn't asked again just because the new reading missed it (`keepAnswered`).
- Only a genuinely new question or limit stops the search. When one does, the page says "One more thing before we search:", scrolls to it and focuses it.
- A failed read, or one slower than 3 s, searches with the current brief.
- Tests: `tests/find-plans.test.js`.

**Date panel (P0, decision #55, R60, AC112–AC123), `src/ui/dates.js` + `app.js` + `styles.css`:**
- One component, used both as the dates chip popover and inline in the dates question.
- **Weeks mode:** up to 4 weeks across the window, under the header From “<their words>” · 7 nights.
- **Calendar mode:** one range calendar. The traveler taps the start, the end is proposed when the stay length is known, nights show live, 21 nights is the cap, and past days are disabled.
- Both native date inputs are gone.
- **Keyboard:** a single tab stop in the grid. Arrows move by day and week, Home/End to the week's edges, Page Up/Down by month. Enter or Space taps a day. Esc closes and gives focus back to the chip.
- **Layout:** one month under 700 px, two above. Colours are theme tokens only (checked in dark).
- **Where the window comes from:** the panel reads `dates.window` and `nights` from the brief. It does no date parsing of its own (decisions #57, #58), and a window without real dates means Calendar mode.
- **Edits outside my files:** one line in `src/intake/parse.js` (`setBriefField` 'dates' keeps the window, AC115). `scripts/check_prototype.py` now picks dates through the panel.
- **Tests:** `tests/date-panel.test.js`.
- **Headless Chrome, 400 and 1280 px:** checked D1–D15. 44 px days, no sideways scroll, a keyboard-only pick and search, Esc returning focus to the chip, and the dark theme with a range drawn.

**L7-D3 / L7-D1 copy:**
- A 2+ room stay's Book link gets its own sub line: "Choose 2 rooms on the site; the link doesn't set the room count."
- The same-hotel refundable fact is now main "No" with the sub "+$50 for a refundable rate here, free to cancel until Feb 18". The Plan page Stay table shows "Non-refundable" with the same sub.
