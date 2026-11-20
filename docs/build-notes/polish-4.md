# Polish 4: build notes

_Engineer · 2026-11-20 · From `docs/design/polish-4.md` (top 10), decision #68 · Not deployed_

## Summary
- All 10 checklist items are built.
- **Decision #68:** Total is always the first comparison row and Journey always leads the Plan page (after the why line under the title). The AI layout still orders everything else.
- **P4-1:** the keyword parser was **not** widened (#58, #68). Only the plan bar changed: one traveler now reads "for one", with no "· $X each". In the prototype, which has no Claude reading, the 2-city sample "me and my wife" still reads as 1 adult. Live, the Claude intake reads it.
- No new API cost, no new cloud resources. `npm test` passes: 385/385, normally and the image-build way. `tsc` is clean.

## What changed
| Item | Where |
|---|---|
| P4-1 "for one" | `present.js` `partyTotalLine`; both plan bars |
| P4-2 trip strip (When / Who / Stay / Getting there; 2-city: Stays / Flights) and the Plans context line | `app.js` `stripCells`, `multiStripCells`, `tripStripHtml`, `plansContext`; CSS `.tripstrip`. The Stay cell never shows `stay.area`, because live sources put a street there (R62). |
| P4-3 pins | `layout.js` `layoutRows`, `layoutSections` |
| P4-4 lead "Lowest price · Trade-off: …" | `present.js` `leadParts` |
| P4-5 2-city column subs and "Same" bags | `present-multi.js` `multiDiffers` and the bags row |
| P4-6 16 px phone gutter | CSS |
| P4-7 desktop rail as a summary list ("guessed" right-aligned, terra dot kept) | CSS |
| P4-8 Closest flights full width, flight numbers in `.nw` | CSS; `nearFlightsHtml` |
| P4-9 "Book in N steps" title, left-aligned links, numbered ink ring | `app.js` `bookStepHtml`; CSS |
| P4-10 six glyphs (`ICONS`) on Journey rows (`icon` field from `journey.js` and `multiJourneyRows`) and Book steps only | `app.js`, `journey.js`, `present-multi.js` |
| P4-11 "Print or save as PDF" (hidden on phones) and `@media print` | `app.js` header; CSS. Print hides the nav, rail, buttons, swap toggles, Copy link and footer; the Book drawer prints open; link URLs print after each link. |

## Tests
- New: `tests/polish4.test.js`, plus one test in `tests/loop8.test.js` (P4-5).
- Updated:
  - `tests/phase1/ai-pages.test.ts` (AP2: Total first, Journey pinned).
  - `tests/r62.test.js` (the header is now the strip).
  - `scripts/check_prototype.py` (the AC32 check reads `.tripstrip`).
- `tests/polish3.test.js` needed no change for P4-3, since it checks source only. The share-link build updated its late-layout guard check.
- `scripts/check_prototype.py` wasn't run, because Playwright for Python isn't installed here.
- Headless CDP runs at 400 and 1280 px, light and dark, covered Lisbon with `?latelayout=1`, 2-city and Osaka:
  - Total is the first row after the late layout, and Journey is the first section.
  - Titles start at 16 px on phones, the same as "Your trip".
  - Closest flights has no wrapped cell.
  - The Book drawer opens on its title, with focus on the lead.
  - Print emulation and `printToPDF` show the plan, journey, stay, flights and both booking steps, with no chrome.
  - No console errors, and no sideways scroll on screen or in print.

## Known issues / next
- P4-12 and P4-13 are left for later, as the doc says.
- The 2-city "2 adults" outcome depends on the Claude reading and wasn't checked live, to avoid paid calls.
