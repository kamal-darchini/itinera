# Build notes: AI-composed pages, phase 1 (decision #59, spec `docs/specs/ai-pages.md`)

## What works now
- **Server:** after the plans are built, one Claude Haiku call returns a layout plan (`lib/layout.ts`). It sits behind `ITINERA_AI_LAYOUT` (off unless exactly `"true"`, in `lib/settings.ts`), or `layout: 'ai'` in the `/api/search` body. Both need paid calls on: with the kill switch off, or on sample data, there is no call.
- **Cost guard:** the call works like the intake call. It reserves the worst case (prompt estimate + 600 output tokens) and then settles to the real `usage`. It counts in the daily and monthly Anthropic caps and in the run's own cost (`cost.calls.anthropic`). There is no retry, and the timeout is 4 s. About $0.0002–0.0005 a search at Haiku 5.5 prices (≈1.5k tokens in, ≤600 out), well under the spec's $0.001–0.003.
- **Validation** (`src/curation/layout.js`, `checkLayout`, shared with the page):
  - Unknown ids are dropped.
  - Required blocks are put back in their default places: Total first and Prices checked last in the compare rows; notes, compare table (with the honesty note under it) and How we picked on the Plans page; breakdown and book on the Plan page.
  - At most 3 emphasis ids.
  - A why line is dropped if it contains a number that isn't in the plan summary the model saw, or if it runs over 140 characters.
- **Result and log:** `result.layout` is attached only on success. When a layout was asked for, the run record gets `layout: {source: 'ai'|'default', plan, ms, usd, reason?, dropped?}`. When it wasn't asked for, nothing is added (AP1).
- **Page (`src/ui/app.js`):**
  - The Plans page orders its sections (`lead`, `notes`, `compare_table`, `how_we_picked`) and its compare rows from the layout. Unlisted rows go in a "More details" fold under the table, with the same columns.
  - Emphasized rows get the existing `.strong` style on the row label. `walk` highlights the Stay row; `stops` and `layover` highlight the Flight row.
  - The `lead` block uses the existing `.whyfew .lead` style ("Lowest price: <why line>").
  - Why lines replace the "Why this one" cells and the Plan page's `.pwhy` line.
  - The Plan page orders why / journey / flight / stays / breakdown. Unlisted sections follow; nothing on that page is hidden.
  - With no layout, both pages build the exact same HTML as before.
- **Client override:** `?layout=ai` on the page URL makes `backend-remote.js` send `layout: 'ai'` (for the PL's AP7 check).
- **Prompt:** the meaning sits in the schema's field descriptions and a three-line system prompt (#58), with these examples: luxury/walkable → stay first; family/connections → flight first; budget → total and bags. The model's input is the trip (the traveler's words, travelers, toggles that are on, the area, prefs, wishes) plus a compact plan summary: key, label, total, airline, stops, journey out and back, longest layover, overnight, stay name, stars, walk minutes, minutes to the area, reviews, free cancellation. It sees no links, no raw provider data and no prices beyond the totals.

## Left for phase 2 / not done
- `cards` is in the library but dropped in validation for now; `found_flights` too (the no-plan page keeps its fixed layout).
- `book` is required but stays in its fixed drawer and bar; it is not reordered.
- **The 2-city search makes no layout call.** I stayed out of `runMultiSearch`. The renderer already handles the 2-city row ids (`flight` covers `flight:0/1`, `stay` covers `stay:0/1`), so adding the call later is a few lines.
- The layout schema has no `maxItems` (structured-output support is unclear), so the limits are applied in code.

## Tests
- `tests/phase1/ai-pages.test.ts`: 11 tests covering AP1–AP5. The Haiku replies are stubs: an error, bad JSON, a cut-off reply, a real abort timeout and the cap reached all fall back to the default layout. The test also counts the schema size: 0 unions, 7 properties, none optional, ~2.1k chars.
- The existing source-text tests (loop5, loop6, loop8) pass unchanged. To keep them passing, the laid-out rows are still named `table.rows`, the "More details" markup lives in the helper `moreRowsHtml()`, and the old `.pwhy` expression is kept as the fallback.
- `npm test`: 340 pass, 0 fail. It also passes with the image-build layout (no `.git`, `docs`, `agents`, `dist`).
- **AP6, headless (Browser pane, prototype build with a stub layout injected into a scratch copy):**
  - Checked at 400 and 1280 px: T1 Lisbon (Plans and Plan page) and T2 Mexico City. There is no sideways scroll and no console errors. At 400 px the "More details" summary has a 44 px tap area (the same rule as "How we picked").
  - T3 Osaka on sample data is a no-plan page, which keeps its fixed layout.
  - `scripts/check_prototype.py` was not run because Playwright for Python isn't installed.

## Files
`lib/layout.ts` (new), `src/curation/layout.js` (new, added to `scripts/build.mjs`), `lib/orchestrator.ts`, `lib/settings.ts`, `lib/store/types.ts`, `app/api/search/route.ts`, `src/ui/backend-remote.js`, `src/ui/app.js`, `deploy/deploy.sh` (prints `ITINERA_AI_LAYOUT` with the other switches and never sets it), `dist/itinera-prototype.html` (rebuilt).

## For the PL (AP7)
After deploy, open the app with `?layout=ai` (paid calls on) and run T1 and T3. The run log's `layout` field shows what the model chose and anything that was dropped. To turn it on for everyone: `--update-env-vars ITINERA_AI_LAYOUT=true` (Kamal's call).
