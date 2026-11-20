# Polish 1: Apple-grade audit and buildable spec

_Owner: Product Designer · 2026-11-20 · Status: for one engineer build · Goal: decision #67 · Keeps the v3 Studio identity (`design-spec.md`)_

Audited on the built prototype at 400 px and 1280 px, light and dark: Home, Check your trip (chips, chip menu, week rows, More options), Searching, Plans, Plan (journey, flight line, other flights, stay facts, breakdown, Book), no-plan, How we pick, About, and a 2-city trip (`?multicity=1`). Screenshots are in the session scratchpad (`ui-audit/`).

## 1. Summary

- **The bones are good.** One type family, one accent, hairline tables, and calm comparison columns. Polish 1 makes the product quieter and more consistent. It doesn't redesign anything.
- **Two blockers come before any polish.** (a) `npm run build:prototype` builds a broken page: `src/curation/options.js` is missing from the module list, so every search ends with "isNearMiss is not defined" (P1-2). (b) On the Plan page, **Book opens off-screen**: the drawer appears 1,100 px below the fold at 1280 px and 2,500 px below at 400 px, and the only visible change is the button label (P1-1).
- **The no-plan page is a dead end with no button** (P1-3).
- **The newest parts are the loudest.** These are the boxed timeline nodes, the ALL-CAPS stay group heads, the duplicated phone flight summary, the stacked fare facts, and the ghost rail on the Plan page. Each is fixed below with exact values.
- **The accent is overused.** Terra shows up on info dots, "Pick exact dates", "In Fastest", the primary-button hover and the sample bar. Terra should mean only two things: "this is the one" and "this costs you something".
- **There are too many sizes.** 14 font sizes, 7 radii and 8 durations, many off the 4/8 grid. Section 2 replaces them with tokens.
- **Rail chips are broken by CSS order.** "Said" chips lose their fill (they're invisible in dark mode), and "guessed" chips wrap with the word floating on the right.
- **Missing states:** no pressed state anywhere, and the "More options" control never changes its label.
- **Unchanged:** honesty labels, tables (#15), 44 px taps, and the content and order of the screens.
- **Top 12 fixes:** section 4. One build, about 2 files of CSS and 4 small JS edits, plus one test update.

## 2. Design tokens

Add these to the top of `src/ui/styles.css`. The existing names stay (`--bg --sheet --ink --ash --mist --tint --terra --f --ease`), so nothing breaks. New rules use only tokens. Old rules move to tokens when they're touched; the top-12 build moves the ones it touches.

```css
:root{
  /* Color roles. Existing names unchanged; new roles alias or extend them. */
  --bg:#F4F3EF;        /* page */
  --sheet:#FFFFFF;     /* writing sheet, plan panel */
  --sheet-2:#FFFFFF;   /* raised: popovers, Book drawer (differs in dark) */
  --ink:#151515;       /* text, primary button */
  --ink-hover:#3A3A38; /* primary button hover (replaces terra hover) */
  --ash:#6E6E6A;       /* secondary text, labels: 4.6:1 on bg */
  --mist:#E7E5DF;      /* hairlines, chip fill */
  --line-strong:#D3D0C8;/* guessed-chip outline, inputs, ghost button rest */
  --tint:#FAF9F6;      /* row hover */
  --terra:#AC4F2A;     /* accent: "the one" + "costs you something" + focus ring */
  --accent:var(--terra);
  --warn:var(--terra); /* same hue; always paired with words */
  --fill:var(--bg);    /* chip / segmented control fill inside a sheet */

  /* Type: Hanken Grotesk 300/400/500/600. Nine sizes; nothing else. */
  --f:"Hanken Grotesk", system-ui, sans-serif;
  --fs-display:clamp(44px,6vw,80px);   /* Home headline (was 48–104) */
  --fs-h1:clamp(34px,4vw,52px);        /* screen titles (Plans, Searching, How) */
  --fs-h2:40px;                        /* Plan title (phone 30px) */
  --fs-h3:24px;                        /* section heads: Journey, Flight, Stay (was 22) */
  --fs-title:20px;                     /* totals in tables, Price L (unchanged) */
  --fs-lead:18px;                      /* lede, rail words */
  --fs-body:16px;                      /* body; sub-heads at weight 500 */
  --fs-ui:14px;                        /* tables, chips, controls, buttons (was 14/15) */
  --fs-meta:13px;                      /* sublines, notes, dt labels */
  --fs-micro:12px;                     /* column heads, fine print, tags (was 10/11/12) */
  --lh-tight:1.04; --lh-snug:1.3; --lh-ui:1.45; --lh-body:1.6;
  --track-display:-.035em; --track-title:-.02em; --track-body:-.005em;
  /* Price XL in the plan bar stays 34px/1, weight 300, -.04em (one-off token): */
  --fs-total:34px;

  /* Spacing: 4/8 grid only. */
  --s-1:4px; --s-2:8px; --s-3:12px; --s-4:16px; --s-5:24px; --s-6:32px; --s-7:48px; --s-8:64px; --s-9:96px;
  --gutter:48px;       /* page side padding: 48 desktop, 24 tablet, 16 phone */
  --row-y:16px;        /* table row padding (was 16/18) */
  --sect-gap:48px;     /* between Plan page sections (was 44) */

  /* Radii: five values. */
  --r-s:12px;          /* inputs, menu rows, date cells hover (was 10/12) */
  --r-m:16px;          /* popovers */
  --r-l:24px;          /* writing sheet (was 22; phone 20, was 18) */
  --r-xl:28px;         /* plan panel */
  --r-pill:999px;      /* chips, buttons, segmented control */

  /* Elevation: three levels. */
  --shadow-1:0 1px 2px rgba(20,16,12,.05);
  --shadow-2:0 1px 2px rgba(20,16,12,.04),0 24px 60px -30px rgba(40,30,20,.22);   /* sheet, panel */
  --shadow-3:0 1px 2px rgba(20,16,12,.06),0 16px 40px -12px rgba(20,16,12,.24);   /* popover, Book drawer */

  /* Motion: four durations and two curves. Reduced motion turns them all off (existing rule). */
  --dur-press:120ms;   /* :active scale */
  --dur-hover:200ms;   /* color, background, underline (was .25s/.3s) */
  --dur-reveal:320ms;  /* fades, folds, switch knob (was .3s) */
  --dur-drawer:480ms;  /* Book drawer (was .5s) */
  --ease:cubic-bezier(.2,.7,.2,1);     /* standard (unchanged) */
  --ease-out:cubic-bezier(.16,1,.3,1); /* drawers and popovers entering */
}
[data-theme="dark"]{
  --bg:#0E0E0D; --sheet:#181817; --sheet-2:#222220;
  --ink:#EEEDE8; --ink-hover:#FFFFFF; --ash:#9A9993;
  --mist:#2A2A28; --line-strong:#3D3C39; --tint:#1E1E1C; --terra:#E08A62;
  --fill:#242422;      /* chip fill on a dark sheet: the old --bg fill was darker than the sheet */
  --shadow-1:0 0 0 1px var(--mist);
  --shadow-2:0 0 0 1px var(--mist);
  --shadow-3:0 0 0 1px var(--line-strong),0 16px 48px -12px rgba(0,0,0,.6);
}
```

**Moving the old values to tokens (when a rule is touched):**

| Old value | Token |
|---|---|
| 10px, 11px, 12px | `--fs-micro` |
| 13px | `--fs-meta` |
| 15px | `--fs-ui` (cells and sub-heads) or `--fs-body` (lead lines) |
| 18px, 19px | `--fs-lead` (the 19px logo mark is exempt) |
| 22px | `--fs-h3` |
| 44px / 32px plan title | `--fs-h2` / 30px |
| padding 6, 7, 9, 14, 18, 22, 28, 34, 36, 44 | the nearest step: 8, 8, 8, 16, 16, 24, 32, 32, 32, 48 |
| radius 10, 18, 22 | `--r-s`, 20 (phone), `--r-l` |
| `.25s`, `.3s`, `.5s` | `--dur-hover`, `--dur-reveal`, `--dur-drawer` |

## 3. Findings, ranked by impact

Each finding gives what's wrong, where it is, and the fix.

**P1-1 · Book opens off-screen.** _Plan page, both widths._ Clicking "Book →" opens `.book` at the end of the panel (y = 2,037 at 1280 px, y = 3,346 at 400 px, viewport 900/860). Nothing moves on screen except the label "Close". The drawer also scrolls inside itself (`max-height:640px; overflow:auto`), which nests a scroll in a scroll.
Fix: make the drawer stick above the plan bar, so it opens upward from the bar wherever the reader is.
```css
.book{position:sticky;bottom:var(--pbar-h,88px);z-index:4;background:var(--sheet-2);transition:max-height var(--dur-drawer) var(--ease-out)}
.book.open{max-height:min(70vh,640px);overflow:auto;box-shadow:var(--shadow-3);border-top:1px solid var(--mist);border-radius:var(--r-m) var(--r-m) 0 0}
@media (max-width:640px){.book.open,.book.multi.open{max-height:72vh}}
```
JS (both `bookBtn` handlers, `app.js` ~1565 and ~1683): after opening, set `--pbar-h` to `document.querySelector('.pbar').offsetHeight + 'px'` on `.panel`, then `document.querySelector('#book .lead')?.focus({preventScroll:true})` (add `tabindex="-1"` to `p.lead`). Esc closes the drawer and returns focus to the button. Labels: "Book →" / "Close".

**P1-2 · The prototype bundle is broken.** _`scripts/build.mjs`._ `src/curation/options.js` isn't in `MODULES`, so `isNearMiss` is undefined and every search shows "We couldn't finish this search. isNearMiss is not defined". Adding it fails the name-clash guard (`starsOf` is declared in both `pick.js` and `options.js`, and possibly other names too).
Fix: add `'src/curation/options.js'` right after `'src/curation/pick.js'`. Rename the clashing private helpers in `options.js` (for example `starsOf` → `optStarsOf`; the build lists each clash). Add a test that runs the build script and fails on a non-zero exit. _(Engineering; listed because it blocks every screen after Check your trip.)_

**P1-3 · The no-plan page has no action.** _`app.js` ~1252 (`dead` line)._ When no relaxation exists, the page ends in grey text: "No one-tap change finds a plan. The 3 flights we found fail: Nonstop only (3). Try other dates or a nearby airport." There's no button; "Edit trip" lives only in the rail, as a small link.
Fix: under the dead-end line, add `<p class="acts"><a class="btn" href="#/trip">Edit trip →</a></p>` (`margin-top:var(--s-5)`). Shorten the copy to: **"Nothing we found fits every check. Change the dates, the airport or a preference and we'll search again."** The blocking sentence above it already names the check ("Nonstop only ruled out every flight."), so the "(3)" count goes.

**P1-4 · Rail chips are broken.** _Searching and Plans rail, all widths; worst in dark._ `.chip.said{background:var(--bg)}` (line 256) overrides `.rail .chip{background:var(--sheet)}`, so said chips sit on the page color and read as plain text. Guessed chips wrap at the 224 px rail width, which pushes "guessed" to the far right of a 2-line pill.
Fix:
```css
.rail .chip,.rail .chip.said{background:var(--sheet);box-shadow:var(--shadow-1)}
[data-theme="dark"] .rail .chip,[data-theme="dark"] .rail .chip.said{background:var(--fill);box-shadow:none}
.rail .chip{font-size:var(--fs-meta);padding:6px 12px;max-width:100%;text-align:left}
.rail .chip.guess{background:transparent;box-shadow:inset 0 0 0 1px var(--line-strong)}
.chip.guess::after{margin-left:2px}               /* "guessed" follows the text, it doesn't float right */
.chip.guess{box-shadow:inset 0 0 0 1px var(--line-strong)}  /* was --ash: too heavy; the word carries the meaning */
```

**P1-5 · The Plan page ghost rail looks like a glitch.** _Plan page ≥ 981 px._ The first 60 characters of the trip sit in a 120 px column at 45 % opacity, one or two words per line ("From / Seattle, a / week in…").
Fix: `.planview{grid-template-columns:var(--s-7) 1fr}` and `.ghostrail{visibility:hidden}`. Keep the element so the panel still reads as "opened from the list". "Back to plans" is the way back.

**P1-6 · The stay fact sheet: ALL CAPS, repeated labels, holes.** _Plan page, Stay section._ `.sg h5` is uppercase with tracking, which breaks design-spec §2.2 ("No all-caps"). Labels repeat their group ("Cancellation / Cancellation", "Hotel / Stay"). At 1280 px, `auto-fit` makes 3 columns and leaves "Room" alone with empty space under it.
Fix (CSS): `.sg h5{text-transform:none;letter-spacing:0;font-size:var(--fs-meta);font-weight:500;color:var(--ink);margin:0 0 var(--s-2)}`. Use `.sfacts{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s-5) var(--s-7)}` from 760 px up and one column below.
Fix (data, `present.js` `stayFacts`): four groups that fill a 2 × 2 grid:
- **Hotel:** Name · Hotel class · Reviews
- **Location:** Area · To Chiado
- **Room and cancellation:** Room and beds · Free cancellation (value "Until Sep 25", or "No" / "Not stated")
- **Price:** 6 nights, incl. taxes · Price checked

Update `tests/r62.test.js:184` to `['Hotel','Location','Room and cancellation','Price']`.

**P1-7 · The phone flight is shown twice.** _Plan page ≤ 640 px._ The `.fsum` lines ("Out · Fri Oct 1 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m") repeat the vertical timeline right below them, and they break inside durations ("4 h / 15 m").
Fix: stop rendering `.fsum` (`app.js` 1534, 1617), since the timeline already is the phone summary (#65). Wherever a duration renders in a table cell or a timeline, wrap it in `<span class="nw">` (`white-space:nowrap`). Don't change `fmtDuration` (tests).

**P1-8 · The timeline nodes look like buttons.** _Plan page, flight line, both widths._ Airports are tinted, outlined 12 px boxes, and layovers are outlined pills. Next to the real "Choose" buttons, they look clickable. On phones each node is a full-width pill.
Fix: quiet nodes, so the hierarchy comes from type:
```css
.tn{background:none;box-shadow:none;padding:0;border-radius:0}
.tn .tnh{font-size:var(--fs-body)} .tn .tnh b,.tn .strong{font-weight:600}   /* "SEA 7:05 am": code 600, time 400 */
.tg{box-shadow:none;padding:0 var(--s-2);font-size:var(--fs-micro)}           /* "Layover 4 h 15 m" as plain ash text */
.tar{border-top-width:1px} .tar::after{border-width:4px 0 4px 6px;top:-4.5px;right:-6px}
.tline{row-gap:var(--s-4)}
@media (max-width:640px){.tn{padding:var(--s-1) 0}.ts,.tg{border-left-width:1px;margin-left:var(--s-2)}}
```
Keep `.tg.warn small` in terra (it costs the traveler something). Add `font-variant-numeric:tabular-nums` to `.tl` (it isn't set today).

**P1-9 · The accent is overused.** _Everywhere._ Terra should mean "the one we recommend" or "this costs you something". Change:
- **Primary button hover:** `.btn:hover{background:var(--ink-hover)}`, not terra. This supersedes design-spec §2.1 "button hover".
- **"Pick exact dates":** make it a text link, `.dp-exact{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line-strong);text-underline-offset:4px}`.
- **Information-only notes** ("You land on Sat Oct 2, so the stay is 6 nights", "Priced as 3 one-way flights…", "Ranked on estimated prices"): use an ash dot. Add class `info` to the `<p>` and `.info .dotnote{background:var(--ash)}`. Notes that cost the traveler something (overnight fallback, over budget, a missed check, a critic line, a set-aside wish) keep the terra dot.
- **"In Fastest" / `.tagc`:** `color:var(--ash)`. Only "Lowest price" (the current or recommended plan) stays terra.
- **Sample bar** "Phase 0 prototype": `color:var(--ink);font-weight:500`.

**P1-10 · Fare facts are heavy on phones; the link runs into the text.** _Plan page, under each flight line._ At 400 px, Fare / Bags / Price checked stack into about 360 px of single values. In an expanded "Details", "Checked live on FareSite, 12 min agoView on FareSite ↗" runs together because `.ext` is inline when there's no subline.
Fix: `@media (max-width:640px){.ffacts{display:grid;grid-template-columns:1fr 1fr;gap:var(--s-4) var(--s-5)} .ffacts > div:last-child{grid-column:1 / -1}}`. Add `.ffacts .ext,.sg .ext{display:flex;width:max-content;margin-top:var(--s-1)}`; this replaces both the inline-block and the coarse-pointer inline-flex rules and keeps `min-height:44px`.

**P1-11 · Type sprawl.** 14 sizes (10–44 px) and 3 weights for sub-heads. Fix: section 2 tokens. Section heads (`.sect-h h4`, `.static h4`) become `--fs-h3` 24/400. Sub-heads ("Flights from your other plans", `.salts h5`, `.nearfl h3`, `.tlcap`) become `--fs-body`/500. `.stag` and `.tagc` go from 10/11 px to `--fs-micro`.

**P1-12 · Off-grid spacing.** Paddings of 7, 9, 14, 18, 22, 34, 36 and 44 px. Fix: section 2 table. The page gutter is 48 / 24 / **16** px (phone was 18 or 20). `.sheetbox` padding becomes `32px 32px 24px` (phone `24px 20px 20px`).

**P1-13 · No pressed state, ad hoc motion.** No `:active` anywhere, and durations of .25, .3 and .5 s.
Fix:
```css
.btn,.choose,button.chip,.seg button,.dp-week,.dp-day{transition:background var(--dur-hover) var(--ease),box-shadow var(--dur-hover) var(--ease),transform var(--dur-press) var(--ease)}
.btn:active,.choose:active,button.chip:active,.seg button:active{transform:scale(.97)}
.dp-week:active,.pop button:active{background:var(--mist)}
.tbl.hover tbody tr:hover td{background:var(--tint)} /* unchanged */
```
Popovers fade in over 160 ms: `opacity 0→1, translateY(-4px→0)` with `var(--ease-out)`. The existing reduced-motion rule already turns all of this off.

**P1-14 · The "More options" control.** _Check your trip._ The label never changes, the button sits below the box it opens (the box appears above it), and each switch shows "On"/"Off" text right next to a switch that already says so. "Hotel class" is a native select that doesn't match anything else.
Fix (`app.js` ~755): the label is "More options" when closed and "Fewer options" when open, followed by a 10 px chevron that rotates 180° (`--dur-reveal`). Move the button to just above `#moreBox`. Render `.st` only when it adds information ("assumed for a week or more"), as a 12 px ash subline under the label, never as plain On/Off. Restyle the select: `appearance:none;border:1px solid var(--line-strong);border-radius:var(--r-s);padding:0 36px 0 12px;min-height:36px;background:var(--sheet) url("data:image/svg+xml,…chevron…") no-repeat right 12px center/10px`.

**P1-15 · The "Assumed" line is centered on phones.** _Check your trip, 400 px._ The defaults chip is a `<button>`, so when it wraps it centers ("Assumed: economy · 1 carry-on + 1 checked bag / each · private bathroom").
Fix: `.chip.def{text-align:left;flex-basis:100%;padding-left:0}`.

**P1-16 · Trip week rows don't line up.** _Check your trip, the dates question._ `.dp-week` has 12 px inner padding, so "Oct 1 – 8" starts 12 px right of the question text.
Fix: `.dp-week{margin:0 calc(-1 * var(--s-3));padding:0 var(--s-3)}` and `.dp-weeks{margin:0}`. The text edge then matches the question, and the hover fill bleeds outside it the way iOS lists do.

**P1-17 · The Plans foot is busy.** Under the comparison: 2 paragraphs of 12 px ash (about 60 words), then a link. "Good to know: None" adds a word to read in a column that has nothing to say.
Fix: merge into one 13 px paragraph, max-width 64ch: **"Seen: a saved price, not a quote. Checked live: asked during this search. Totals are flights with bags plus the stay with taxes; transfers, food and activities aren't included. Confirm each price on its site."** Keep "Sample data, not real prices." as its own sentence when sample. Show an empty "Good to know" cell as "—" with `<span class="sr">Nothing to flag</span>`.

**P1-18 · How we pick: the tables don't line up.** The first column is 108 / 112 / 91 px across the three tables, and "Lowest price" / "Best located" wrap. Times are written "06:00", while everywhere else uses "6:00 am".
Fix: `.static .tbl{table-layout:fixed}` and `.static .tbl th:first-child,.static .tbl td:first-child{width:180px}` (phone: the stack pattern, unchanged). Copy: "Departs at or after 6:00 am; doesn't land between midnight and 6:00 am" (format the config value with the app's time formatter).

**P1-19 · Closest flights cells break inside values.** _No-plan page._ "Sat Apr 10, 9:30 / am" and "18 / h 00 m".
Fix: wrap the date-time and the duration in `.nw` spans. Left-align the link column so "View on FareSite" and "View search on FareSite" share an edge (`td.go{text-align:left}`).

**P1-20 · The Home hierarchy is too loud.** The 104 px display headline in two tones, an 18 px lede and two side notes far to the right all compete with the sheet, which is the one thing to use. The empty sheet is about 190 px of blank space.
Fix: `--fs-display` clamp(44px,6vw,80px), with the headline in one tone (`.home h1 span{color:inherit}` and the line break kept). Lede `--fs-lead`, max-width 36em. `.home .side{align-self:start;margin-top:var(--s-8)}`, so the notes sit level with the top of the sheet. Textarea `min-height:120px` (phone 150px).

**P1-21 · Dark mode has no elevation.** Popovers, the panel and the sheet all use the same 1 px mist ring on near-identical greys.
Fix: `--sheet-2:#222220` for popovers and the Book drawer, with the dark `--shadow-3` (ring + deep shadow) from section 2.

**P1-22 · The honesty pill turns into a blob on phones.** _Plan page._ The R13 label "Flight + stay, combined by Itinera — booked separately with each provider" wraps into a 2-line grey pill.
Fix: keep the words and change the form: `.r13{background:none;padding:0;border-radius:0;font-size:var(--fs-meta);color:var(--ash);display:block}`.

## 4. Top 12: buildable checklist (one engineer build)

Do the items in order. Each one is independently shippable. Tokens (item 3) come first so later items can use them.

1. [ ] **P1-2 · Bundle fix.** Add `options.js` to `MODULES` after `pick.js` and rename its clashing helpers. Add a build test. _Files: `scripts/build.mjs`, `src/curation/options.js`, `tests/` (new build test)._
2. [ ] **P1-1 · Book drawer.** Sticky drawer CSS, `--pbar-h`, focus to `.lead`, Esc to close, no nested scroll on phones. _Files: `src/ui/styles.css`, `src/ui/app.js` (both `bookBtn` handlers)._
3. [ ] **Tokens.** Paste the section 2 `:root` and dark blocks (dark block replaces line 10). Use tokens in every rule touched by items 4–12. _Files: `src/ui/styles.css`._
4. [ ] **P1-3 · No-plan action.** Primary "Edit trip →" and the new copy. _Files: `src/ui/app.js` (~1252), `src/curation/*` wherever `deadEndLine` text lives._
5. [ ] **P1-4 + P1-15 · Chips.** Rail chip fill and outline, guessed suffix, Assumed line left-aligned and full-width. _Files: `src/ui/styles.css`._
6. [ ] **P1-5 + P1-22 · Plan header.** Ghost rail hidden with a 48 px gutter; R13 as a plain caption. _Files: `src/ui/styles.css`._
7. [ ] **P1-6 · Stay fact sheet.** Sentence-case heads, 2 × 2 grid, four groups, label "Name", "Free cancellation". _Files: `src/ui/styles.css`, `src/curation/present.js` (`stayFacts`), `tests/r62.test.js:184`._
8. [ ] **P1-7 + P1-8 · Flight line.** Remove `.fsum`; quiet the nodes and layovers; `nw` spans on durations; tabular numbers on `.tl`. _Files: `src/ui/styles.css`, `src/ui/app.js` (1534, 1617, timeline renderer)._
9. [ ] **P1-9 · Accent restraint.** Ink hover, "Pick exact dates" as a link, `info` notes with ash dots, ash `.tagc`, ink sample-bar label. _Files: `src/ui/styles.css`, `src/ui/app.js` (note renderers at 1248, 1271, 1522, 1616: add `class="info"` for informational codes)._
10. [ ] **P1-10 · Fare facts.** 2-column grid on phones; `.ext` as a block-level flex link. _Files: `src/ui/styles.css`._
11. [ ] **P1-14 + P1-16 · Check your trip controls.** More/Fewer options label, chevron and button position; `.st` only when it adds information; styled select; week rows aligned. _Files: `src/ui/app.js` (~710–760), `src/ui/styles.css`._
12. [ ] **P1-13 + P1-18 + P1-19 · States and tables.** Pressed states and token durations; How-we-pick fixed first column and "6:00 am"; `nw` cells and left-aligned links in Closest flights. _Files: `src/ui/styles.css`, `src/ui/app.js` (`renderHow`, `nearFlightsHtml`)._

**Done when:** `npm test` passes, both normally and the way the image build runs it. `npm run build:prototype` writes a page where the Lisbon example, the Osaka "nonstop only, 5★ under $2,000" no-plan case and `?multicity=1` (Lisbon then Porto) all reach their result. Screenshots at 400 and 1280 px, light and dark, show: Book visible right after a tap; no all-caps; no terra on info notes; rail chips filled in dark mode; nothing breaks inside a time or duration.

Left for Polish 2: P1-11 and P1-12 across untouched rules, P1-17, P1-20 and P1-21.

## 5. What not to change

- **Honesty labels and their placement.** "Sample data" / "Seen … ago" / "Checked live" / "our estimate", "Not a quote, may have changed", the R13 combined-booking label (P1-22 changes its form, not its words), the price key, "Prices and availability aren't guaranteed", "View search on <source>" as the labeled fallback, and the per-column "Prices checked" row.
- **Tables (#15).** The comparison stays a table with one column per plan, and other options stay rows. No cards and no prose replacements; the phone patterns A and B stay.
- **44 px tap targets** at ≤ 980 px and on coarse pointers (the B2 block and the `::after` tap areas). Every new control in this doc keeps `min-height:44px` there.
- **The color pairs** and their measured contrast (ink, ash and terra in light and dark). New tokens only add roles.
- **One family, one accent, hairline rules, sentence case, `prefers-reduced-motion` off-switch, the focus ring in terra.**
- **Screen order and content:** Home → Check your trip → Searching → Plans → Plan. Always 3 options when they exist (#65), and the horizontal flight line on desktop (#65).
