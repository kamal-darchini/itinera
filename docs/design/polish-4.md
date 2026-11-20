# Polish 4: audit round 2 (after Polish 1–3)

_Owner: Product Designer · 2026-11-20 · Status: for one engineer build · Goal: decision #67 (professional planner, Apple-grade UI)_

I audited the built prototype (`npm run build:prototype`, `dist/itinera-prototype.html`) headless at 400 px and 1280 px, in light and dark. Cases: Lisbon, Osaka (no plan) and `?multicity=1`, all with `?latelayout=1`. I also covered Searching, `?fail=provider` and the Book drawer. There were no console errors and no sideways scroll in any run. Screenshots are in the session scratchpad under `ui-audit/r2/` (`<case>-<width>-<theme>-<screen>.png`).

## 1. Summary
- **Polish 1–3 landed well.** The type, the spacing, dark mode, the Book drawer, the failure blocks and the calm Searching steps all read as one system now.
- **One trust bug:** the 2-city sample "… me and my wife" is read as **1 adult**. Every price then says "Total for 1" and "for one · $1,910 each" (P4-1).
- **The late AI layout buries the total:** after it lands, "Total" is the 4th row on Plans, and on the Plan page Stay moves above Journey. The 2-city page keeps Journey first (P4-3).
- **Copy stutter:** the Plans lead reads "Lowest price: Lowest total. Trade-off: …" (P4-4).
- **The 2-city comparison is less finished than the 1-city one.** Its columns have no "what differs" line, and Bags repeats one identical line three times (P4-5).
- **Phone edges don't line up:** the stage is inset 24 px while the header and rail are inset 16 px (P4-6).
- **The desktop rail looks unfinished:** two-line pills become lozenges, and plain-text defaults sit between them (P4-7).
- **The no-plan table is squeezed into 720 px,** so airline, stops, "Nonstop only" and "Sample data" all wrap (P4-8).
- **Does it read as a professional planner?** Almost. It lacks the three things travelers expect from one: an at-a-glance **trip summary** (P4-2), a small **icon** vocabulary for the day-by-day (P4-10), and a **print/save** view (P4-11).
- **Unchanged:** honesty labels, the #15 tables, 44 px taps, screen order, and Searching and failure copy.

## 2. Findings, ranked

**P4-1 · Travelers misread, and "each" shown for one person.** _2-city sample; any brief that says "me and my wife" or "my wife and I"._ `src/intake/parse.js:719` matches only "with my wife|husband|partner…". The sample sentence gets 1 adult, so the price lines say "Total for 1" and "$1,910 for one · $1,910 each".
Fix:
- In `parse.js:719`, widen the pattern to `/(?:with|me and) my (wife|husband|partner|girlfriend|boyfriend)\b|\bmy (wife|husband|partner|girlfriend|boyfriend) and (?:i|me)\b/`, still `adults = 2`, `mark = 'inferred'`. Add 3 cases to the intake tests.
- In the plan bar (`app.js` ~1664 and ~1777), when `n === 1`, render `for one` with no `· $X each` part. Do the same in `present-multi.js:128`, which already does it, and check the 1-city twin for the same rule.

**P4-2 · There's no trip summary.** _Plan page, both widths; Plans on phones._ The Plan header is a kicker, a title, a grey `meta` line, the R13 caption and a why line. That's five lines of similar grey with no structure. Who, when, where you sleep and how you get there are what a planner shows first.
Fix: replace the `.meta` line with a 4-cell summary strip under the title.
```html
<dl class="tripstrip">
  <div><dt>When</dt><dd>Oct 1 – 8 <small>6 nights at the stay</small></dd></div>
  <div><dt>Who</dt><dd>2 adults</dd></div>
  <div><dt>Stay</dt><dd>Casa Graça <small>Graça · 14 min walk to Chiado</small></dd></div>
  <div><dt>Getting there</dt><dd>United, 1 stop each way <small>17 h 10 m out · 17 h 10 m back</small></dd></div>
</dl>
```
- 2-city trips use "Stays" with the value "Lisbon 3 nights · Porto 3 nights", and "Flights" with "3 one-way flights".
- Keep the existing helpers for the text (`travelersText`, `staySubline`, the duration formatter). It adds no new data.
```css
.tripstrip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--s-5);margin-top:var(--s-5);padding:var(--s-4) 0;border-top:1px solid var(--mist);border-bottom:1px solid var(--mist)}
.tripstrip dt{font-size:var(--fs-micro);color:var(--ash)}
.tripstrip dd{margin:var(--s-1) 0 0;font-size:var(--fs-body);font-variant-numeric:tabular-nums}
.tripstrip dd small{display:block;font-size:var(--fs-meta);color:var(--ash)}
@media (max-width:640px){.tripstrip{grid-template-columns:1fr 1fr;row-gap:var(--s-4)}}
```
- The R13 caption and the why line follow the strip, unchanged.
- On Plans, the sub-line becomes "Seattle → Lisbon · Oct 1 – 8 · 2 adults. Each plan is one flight and one stay, lowest price first." This matters on phones, where the rail is a sideways chip row.
- `scripts/check_prototype.py` (AC32 `.pbody .meta`) and any test that reads `.meta` must read `.tripstrip` instead.

**P4-3 · The AI layout can bury the total and reorder the Plan page.** _Plans after `?latelayout=1`; Plan page 1-city._ The rows become Stay / Hotel class / Reviews / **Total** / Flight…, and the Plan page goes Stay → Journey → Flight. The 2-city page goes Journey → Flights → Stays. The total is the comparison's anchor, and the journey is the plan's spine.
Fix:
- In `src/curation/layout.js` `layoutRows` (line 144), after `order` is built, move `'total'` to index 0 when present: `const order = pin(['total'], …)`. The AI still orders every other row.
- In `layoutSections` for `plan_page`, pin `'journey'` first in the same way.
- Update `tests/polish3.test.js` (late layout expects "Stay / Hotel class / Reviews / Total") and the layout tests.
- _PL: this narrows decision #59 slightly. The AI orders rows and sections, but never the anchors. Log it._

**P4-4 · The Plans lead says "Lowest price: Lowest total."** _`app.js` ~1381 (`sections.lead`)._
Fix: `const leadText = lead.replace(/^Lowest total[.:]\s*/, '');` then render `<p class="lead"><span class="ash">${label} ·</span> ${leadText}</p>`. The line becomes "Lowest price · Trade-off: 1 stop, 4 h 15 m in Newark; about 14 min walk to Chiado." An AI why line without that prefix is unaffected.

**P4-5 · The 2-city comparison is less finished than the 1-city one.** _`src/curation/present-multi.js`._
- Line 171: `sub: ''`. The 1-city heads say "Other flight, same stay". Fix: compare each plan with plan 0. If the flights are equal and the stays differ: "Same flights, other stays". If the flights differ and the stays are equal: "Other flights, same stays". If both differ: "Other flights and stays". Plan 0 gets no sub.
- Line 150 (Bags): when a column's bags line equals plan 0's, show `Same` (muted), as the 1-city Bags row does. Today "$205 · Our estimate: To Lisbon $70 · To Porto $65 · Home $70" appears three times.

**P4-6 · Phone edges don't line up.** _≤ 640 px: Searching, Plans, no-plan, failures._ The header and rail sit at 16 px, but the stage is inside a ≤ 980 block (`styles.css:261`, `.stage{padding:32px 24px 48px}`). Titles and steps therefore start 8 px right of "Your trip".
Fix: `@media (max-width:640px){.stage{padding:var(--s-5) var(--s-4) var(--s-7)}}`.

**P4-7 · The desktop rail looks unfinished.** _≥ 981 px rail (224 px wide)._
- Long chips wrap into 2-line, 24 px-radius lozenges ("Walk to Chiado · up to 15 min guessed", "Seattle → Lisbon → Porto → Seattle").
- Defaults like "Near Chiado (Lisbon)" and "Near Namba" sit as bare text between pills.
- The trip prose above is 18 px and is the loudest thing on the page.

Fix: on desktop, the rail reads as a quiet summary list, iOS-grouped style. Phones keep the pill row.
```css
@media (min-width:981px){
  .rail > p:first-of-type{font-size:var(--fs-body);line-height:var(--lh-body);color:var(--ash)}   /* the trip in their words */
  .rail .heard{display:block}
  .rail .chip,.rail .chip.said,.rail .chip.guess,.rail .chip.def{display:flex;justify-content:space-between;gap:var(--s-2);width:100%;
    background:none;box-shadow:none;border-radius:0;padding:var(--s-2) 0;border-bottom:1px solid var(--mist);text-align:left;font-size:var(--fs-ui)}
  .rail .chip.guess::after{color:var(--ash);font-size:var(--fs-micro);flex:none}   /* "guessed" right-aligned: the honesty word stays */
  .rail .chip:hover{background:var(--tint)}
}
```
Keep the terra dot on conflicting chips. Every row is still a button with the same menu.

**P4-8 · The Closest flights table is squeezed.** _No-plan page, 1280._ `.nearfl{max-width:720px}` (`styles.css:423`) leaves 160 px unused. As a result, "Korean Air · 1 / stop", "JL 7 · JL 229 · JL / 226", "Nonstop / only" and "Sample / data" all wrap.
Fix: `.nearfl{max-width:none}`, `.nearfl td[data-l="Misses"],.nearfl td.r{white-space:nowrap}`, and in `nearFlightsHtml` (`app.js:1430`) wrap each flight number in `.nw` (`x.flight.sub.split(' · ')`). Phone stack pattern unchanged.

**P4-9 · The Book drawer has no head and right-aligned links.** _Both widths._
- The drawer opens on a body sentence, not a title.
- The Link column is right-aligned, so "Search on FareSite ↗" and its two hint lines rag on the left.
- Phone rows repeat "What / We saw / Link" labels at 13 px with very loose spacing.

Fix (`app.js` ~1655, both renderers; `styles.css`):
- Add `<h3 class="bookh">Book in 2 steps</h3>` ("in 5 steps" for 2-city), using `--fs-h3`, before `p.lead`. Focus stays on `.lead`.
- `.book th.r,.book td.r{text-align:left}`.
- Step cell: a 24 px ink ring with the numeral (the same ring as the Searching marks), then "Flight" / "Stay".
- Phone: `.book .stack td{padding:var(--s-1) 0}`.

**P4-10 · There's no iconography.** _Everywhere except the Searching marks._ A planner's day-by-day is scanned by glyph. Fix: one 16 px, 1.5 px-stroke, `currentColor` set, inline SVG `<symbol>`s in `app.js` (`ICONS`), `aria-hidden="true"`, in `--ash`. Six glyphs only: **depart** (plane up), **arrive** (plane down), **connect** (two arrows), **stay** (bed), **free day** (sun), **leave** (door). Use them in two places only:
- Journey rows, in the first cell before the day (desktop), or before "Fri Oct 1 · 7:05 am" (phone), mapped from the row kind the journey builder already knows.
- The Book step cells (plane, bed).

Don't use them on chips, buttons or tables elsewhere. Restraint is the point.

**P4-11 · There's no print or save view.** Travelers print or PDF a plan, and today that prints the nav, the rail, swap toggles and a sticky bar.
Fix:
- Add a text link "Print or save as PDF" beside "Back to plans" that calls `window.print()`.
- Add to `styles.css`:
```css
@media print{
  :root{--bg:#fff;--sheet:#fff;--ink:#000;--ash:#555;--mist:#ccc}
  .site-head nav,.rail,.ghostrail,.pbar .btn,[data-alts],.fother,.salts,.backlink,.printlink{display:none!important}
  .pbar{position:static;border-top:1px solid #000}
  .book{position:static;max-height:none!important;display:block;box-shadow:none}   /* the 2 booking steps print */
  .panel{box-shadow:none;border-radius:0}
  section,.tline,tr{break-inside:avoid}
  .panel a.ext::after{content:" " attr(href);font-size:10px;color:#555}
}
```
- Keep the sample bar and every honesty label in print.

**P4-12 · Home lede repeats the headline.** "Where to next? Just describe it." is followed by "Describe your trip. We check…". Also, at 1280×900 the starter links sit at y≈892, below the fold.
Fix (`app.js:560`): change the lede to "We check flights and hotels and bring back up to three plans, each one flight and one stay, lowest price first." Change `.home .lede` margin-bottom to `var(--s-6)` so the starters clear the fold.

**P4-13 · Small things (one pass, CSS only).**
- On the Plan page, the flight sub-head "Out · Seattle → Lisbon · 17 h 10 m, 1 stop United" sets the airline at ash micro size on the same baseline. Make it `· United` in the same 16/500 as the rest.
- "departs 7:45 pm" under the layover node is ink, so it competes with the arrival time. Use `--ash`.
- Searching: the "Stop" link floats alone under the steps. Put it on the time-hint line ("Sample data, so this takes a few seconds. · Stop").
- The desktop plan panel runs flush to the right edge with only its top-left corner rounded. That is the intended "opened from the list" sheet. Keep it, but cap the panel's content at `max-width:1136px` so lines don't grow past 1440 px.

## 3. Top 10: buildable checklist (one engineer build)

1. [ ] **P4-1 · Travelers.** Widen the companion pattern and add tests. Drop "each" when there's one traveler. _Files: `src/intake/parse.js:719`, intake tests, `src/ui/app.js` (~1664, ~1777)._
2. [ ] **P4-6 · Phone gutter 16 px.** _Files: `src/ui/styles.css`._
3. [ ] **P4-4 · Plans lead copy.** _Files: `src/ui/app.js` (~1381), any test asserting the lead._
4. [ ] **P4-3 · Pin Total and Journey.** _Files: `src/curation/layout.js` (`layoutRows`, `layoutSections`), `tests/polish3.test.js`, layout tests. Log the #59 note in `docs/decisions.md` (PL)._
5. [ ] **P4-5 · 2-city column subs and "Same" bags.** _Files: `src/curation/present-multi.js` (150, 171), `tests/loop8.test.js` where the heads and bags are asserted._
6. [ ] **P4-2 · Trip summary strip** on the Plan page (1- and 2-city), plus the Plans context sub-line. _Files: `src/ui/app.js` (both plan renderers, `renderPlans` sub), `src/ui/styles.css`, `scripts/check_prototype.py` (AC32 meta check), affected tests._
7. [ ] **P4-7 · Desktop rail as a summary list.** _Files: `src/ui/styles.css`._
8. [ ] **P4-8 · Closest flights full width, no wraps.** _Files: `src/ui/styles.css:423`, `src/ui/app.js` (`nearFlightsHtml`)._
9. [ ] **P4-9 + P4-10 · Book head, steps and left links; the six-glyph icon set in Journey and Book.** _Files: `src/ui/app.js` (Book markup ~1655 and its 2-city twin, journey renderers ~1631 / ~1728, new `ICONS`), `src/ui/styles.css`._
10. [ ] **P4-11 · Print view** and the "Print or save as PDF" link. _Files: `src/ui/styles.css`, `src/ui/app.js` (plan header)._

Left for later: P4-12 and P4-13.

**Done when:**
- `npm test` passes, both normally and the image-build way.
- `scripts/check_prototype.py` passes.
- Screenshots at 400 and 1280 px, light and dark, show all of these:
  - the 2-city sample reads "2 adults";
  - "Total" is the first row after a late layout;
  - no "Lowest price: Lowest total";
  - titles align with "Your trip" on phones;
  - the trip strip sits under each Plan title;
  - Closest flights has no wrapped cell at 1280;
  - the Book drawer opens on a title;
  - Chrome's print preview of a Plan shows the journey, the flights, the stays and both booking steps, with no nav, rail or buttons.

## 4. What not to change
- **Honesty labels:** Sample / Seen / Checked live / our estimate, "Not a quote, may have changed", R13, the price key, "View search on …", and "guessed" (P4-7 moves the word, it doesn't drop it).
- **#15 tables:** one column per plan, other options as rows, phone patterns A and B.
- **44 px taps** at ≤ 980 px and on coarse pointers. The new link (P4-11) and the rail rows (P4-7, desktop only) follow the existing B2 rules.
- The tokens from Polish 1, one accent (terra only for "the one" and "costs you something"; the icons are ash), sentence case, and reduced motion.
