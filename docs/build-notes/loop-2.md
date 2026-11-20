# Build notes: Loop 2 (soft wishes, no dead end, phone fixes)

_Engineer · 2026-11-20 · Spec R20 (Loop 2 wording), R22–R24, AC44d, AC47–AC54 · Design `docs/design/loop-2.md` D-1, D-2, B1, B2 · Decision #45 · PM-8 (offline) · L4-D1 fixed_

## Summary
- **Soft wishes (R22):** "if possible", "ideally", "prefer", "would be nice", "if we can", "nice to have" in the same phrase as a toggle give `read` + `strength: 'soft'`. That works in both the keyword parser and the Claude intake (new `"soft"` toggle value, plus `hotel_class.soft`). Guessed toggles are soft too.
  - A soft toggle filters while something passes it. When nothing does, the fewest soft toggles of that kind are set aside: each one alone in §3.3 order, else all of them. Each one set aside gets a note, a How we picked line and a Searching-row note.
  - This one mechanism replaces the old separate overnight and hotel-class fallbacks; their copy is unchanged.
  - The chip reads "Nonstop if possible". Its menu offers hard, soft and off, and the traveler's pick is kept as chosen.
- **R23:** the blocking check is chosen only from checks still on, so a set-aside wish is never named as the blocker. When no change works, one line replaces the table: "No one-tap change finds a plan. The 1 flight we found fails: … Try other dates or a nearby airport."
- **R24:** two new relaxations, "Allow connections up to 6 h" (F3 max 360 min) and "Allow flights at any hour" (F4 off). The defaults are unchanged. When no single change works, pairs are tried: fewest changes first, then most plans, then lowest price, up to 3 rows. A plan that exists only because F3/F4 was relaxed says so in Good to know ("5 h 25 min connection in Seoul", "Leaves Osaka at 02:15"), measured against the default rules.
- **T3 replay (AC54):** the rev 00014 data now gives 0 plans plus one pair row. Tapping it gives ≥ 1 plan, with the nonstop note and both warnings.
- **D-2:** the R20 line names the place ("10 min closer to Chiado"). A cap phrase ("within your budget" / "for under $3,415") appears only when a cap blocked a plan that would otherwise qualify. "for up to 30% more" is gone.
- **D-1:** the hotel-class chip echoes the traveler's word ("Luxury: 4★ or more"). Its menu has the head "Hotel class", the line "We read "luxury" as 4★ or more.", a soft option, and "Budget stay · class not checked".
- **B1:** on phones the rail's chips are one sideways-scrolling 44 px row and "Edit trip" sits beside "Your trip". The nav reads "How we pick · About" at every width; the How page title is "How we pick plans".
- **B2:** every tap target is ≥ 44 px at ≤ 980 px or on touch screens (closes D-13).
- **L4-D1 (PL bug):** the chip row no longer widens the page: `.studio{grid-template-columns:minmax(0,1fr)}` and `.rail,.stage{min-width:0}` at ≤ 980 px.
- **PM-8:** likely cause found offline (below), fixed with tests; to verify live.
- **Cost:** none. No deploy and no paid call; Ignav's public docs were read on the web.
- **Tests:** 161 pass (144 before), also image-build style. `tsc --noEmit` and `next build` pass.

## PM-8: why Ignav returned 1 flight for T3 (offline diagnosis)
- **Likely cause:** we sent `destination: "KIX"`. Ignav's one-way docs say origin/destination take "3-letter IATA airport or metro code". Osaka's metro code `OSA` covers KIX, ITM and UKB. Many 1-stop BOS→Osaka trips land at ITM (Itami) after a domestic hop from Tokyo; with `KIX` none of those can come back.
- **Fix:** `fixtures/places.json` gets an optional `search_code` (Osaka OSA, Tokyo TYO, New York NYC, Chicago CHI, Paris PAR). `lib/providers/ignav.ts` sends `search_code || airport`. ITM and UKB are added to `fixtures/airports.json` so times, cities and border checks work for them. Travelpayouts still sends the airport (unchanged).
- **Also fixed (same docs):** Ignav's `children` means ages 2–11. A 12–17-year-old is now sent as an adult and an under-2 as `infants_in_seat`. T3's 9-year-old was already right.
- **Not the cause, checked:** request fields, `max_stops: 1`, cabin `economy`.
- **Logging:** Ignav searches now log `[ignav] BOS→OSA …: itineraries=N kept=M`, so a thin result can be told apart from our cabin filter.
- **PL, verify live (1 search, T3):**
  - The log line shows `→OSA` and `itineraries` well above 1.
  - Some plans land at ITM.
  - The page shows "Nonstop if possible" (Claude intake) and the nonstop note.
  - If `itineraries` is still about 1, the next suspect is the 2-adults-plus-1-child party: try the same route with 2 adults, as a second search.

## How each AC is tested
| AC | Test (file › name) |
|---|---|
| AC44d | `tests/loop2.test.js` › AC44d (a) no cap phrase, (b) "for under $3,415", (c) "within your budget"; AC44a/c and Denver updated with "to <anchor>" |
| AC47 | `loop2.test.js` › AC47 (keywords); `tests/phase1/loop2.test.ts` › AC47 (Claude intake) |
| AC48 | `loop2.test.js` › AC48a (note, How we picked, Searching note); AC48b/c (hard, and soft then "Nonstop only" picked) |
| AC49 | `loop2.test.js` › AC49 |
| AC50 | `loop2.test.js` › AC50a, AC50b |
| AC51 | `loop2.test.js` › AC51 (T3 recorded flight) |
| AC52 | `loop2.test.js` › AC52 |
| AC53 | `loop2.test.js` › AC53a (pair row, applied: plan, Good to know facts, applied note), AC53b |
| AC54 | `loop2.test.js` › AC54 (full T3 replay from `tests/recorded/live-t3-bos-kix.json`) |
| PM-8 | `phase1/loop2.test.ts` › PM-8 metro code; PM-8 traveler types |

**Checked by hand** in headless Chrome on `dist/itinera-prototype.html`:
- **At 400 px:** `scrollWidth` is 400 on Home, Check your trip, Searching, Plans with 1, 2 and 3 plans, Plan detail and the no-plan page.
  - No visible `a`, `button`, `select`, `summary`, `input` or switch is under 44 px (counting ::before/::after hit areas) on Home, Check your trip (with the class menu open), Plans, Plan (with swap rows), the Osaka soft and hard runs, and How.
- **At 1280 px:** no overflow, desktop rail unchanged.
- **Both widths:** no console errors.

**Existing tests changed** (approved spec or copy only):
- AC44a/AC44c and Denver: the R20 line gains "to <anchor>"; the cap phrase now appears only when capped. AC44a's fixture gains an over-budget closer stay so it still reads "within your budget".
- R20 Fastest: "for under $1,820" replaces "for up to 30% more".
- `hotel_class` now carries `said` (D-1) in the AC35 deep-equals.
- The Claude schema's `hotel_class.required` adds `soft` and `said`.

## Decisions I made
- **One set-aside mechanism.** Overnight and hotel class now use the R22 rule, so a guessed walkable or nonstop also falls back. The spec calls guessed toggles soft, an existing rule. The overnight and class notes keep their §3.3 copy.
- **Soft toggles stay aside when nothing passes** even with all of them aside (R22). Before, an inferred overnight toggle was put back on. AC28b (traveler-set) is unchanged.
- **Relaxations skip set-aside toggles.** "Allow 1 stop" isn't offered when Nonstop is already aside: it would change nothing (R23).
- **Pairs never combine two changes to the same toggle or threshold** (e.g. "3★ and up" + "any class").
- **Dead-end grammar:** "The 1 flight we found fails: …" (singular verb), per AC52's "count wording per Designer".
- **Good to know times are 24 h** ("Leaves Osaka at 02:15"), as the AC quotes, while the itinerary keeps "7:05 am".
- **The keyword parser now reads "a 9 year old" as a child** (T3's wording), with 2 adults guessed if no adults are given.
- **Switches and the class select set a hard toggle**; only the chip menu offers the soft option.
- **D-3, D-4 and D-5 are left out:** the PL moved them to Engineer B (loop 3). My Loop 2 CSS is in one block at the end of `styles.css` ("===== Loop 2 ====="). The only edits outside it remove `.site nav .hide` and the old ≤ 640 px `::after` rule, which B2 replaces.

## Known gaps
- PM-8 is a likely cause, not a proven one; it needs one live T3 search (above).
- `scripts/check_prototype.py` still has the old copy (D-25, Engineer B).
- `hotel_class` soft is only offered from the chip menu (an "N★ or more if possible" item), not the More options select.

## For the PM to file
- Check AC52's wording against the singular "fails".
- PM-8 result after the live check.
