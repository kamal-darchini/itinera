# Pixel audit: method and checklist (north-star #5)

_Owner: Product Designer. 2026-11-22. Goal (#67, Kamal): "clean and sleek user flow, with every detail at the right place, right size and right color". This file says what to capture, what passes, and how to measure it, so the audit is objective and repeatable. Findings go in `docs/design/polish-findings.md`. Tokens: `src/ui/styles.css` (Polish 1, §2). Flow: `docs/design/one-page.md`. Accessibility scope: #21 as narrowed by #81._

## 1 · What to capture
Every state × **sizes 375 / 768 / 1280 / 1520** × **light / dark** × **themes classic, coastal, alpine, desert, city**. Run on localhost with sample data (§3). File name: `<state>__<width>__<scheme>__<theme>.png`, plus `.full.png` (whole page) and, on long states, `.middle.png` / `.bottom.png` (sticky checks).

| State id | How it is reached | What to look at hardest |
|---|---|---|
| `signin` | `/login` | Mark, two fields, error line, centring |
| `theme-picker` | first visit, nothing saved | Cards grid, emoji, whether the composer stays in view |
| `empty` | `#/` with a theme saved | Hero type, composer as the hero, footer |
| `empty-typed` | demo sentence typed, not sent | Composer growth (1 → 4 lines), send button alignment |
| `reading` | first Send, intake held 1.5 s | Composer moves to the chat; "Reading your trip…" |
| `asking-dates` | the dates question with its week list / calendar | Date panel inside the chat, summary "to settle" item |
| `asking-<n>-<kind>` | each further question (ages, nights split, between cities, choice) | One question per turn, its component, summary updates |
| `searching` | search held; the traveler types a follow-up in the composer | Steps list, Stop, chat stays live, placeholder heights |
| `step-flights` | results, step 1 | Steps bar, flight cards, bottom pick bar, sticky stack |
| `step-hotel-<n>` | Continue, one per city | Category chips, Grid/Map, hotel cards, map credits |
| `plan` | See your plan | Plan head, journey, flight, stay, costs, Book bar |
| `chat-sheet` | phone/tablet: tap the last-reply strip | Sheet height, grab bar, close, focus |
| `reopen` | `#/trip/<run>` in a new tab | Opener line, no search, default arrangement |
| `no-plans` | 2-city trip on sample data (`--trip two`) | The dead-end block and its words |
| `cap-reached` | `/api/search` answers `blocked` (daily cap) | Error copy, what to do, nothing looks broken |
| `search-error` | `/api/search` answers `error` | Same |
| `trips` | `#/trips` | Plain page in the one-page shell |

## 2 · Checklist (each rule is measurable; the script measures the ones marked ●)
**Type scale** (only these; `--fs-*` resolve per width)
- ● Every text uses one of: `--fs-display` hero headline · `--fs-h1` screen titles (Your trips, How) · `--fs-h2` plan title (phone 30 px) · `--fs-h3` section heads (Choose your flight, Journey, Stay) · `--fs-title` table totals, prices L · `--fs-lead` summary line (phone `--fs-body`), lede · `--fs-body` body, chat turns, composer · `--fs-ui` cards, chips, buttons, tables · `--fs-meta` sublines, notes, status, footer · `--fs-micro` column heads, tags, fine print · `--fs-total` the plan bar price · 19 px the logo mark. Nothing else (e.g. no 10 px, no 18.72 px browser h3).
- ● Weights 300/400/500/600 only (no 700 from a bare `<b>`/`<strong>`). Display 300; heads 300–400; labels 500.
- Line heights from `--lh-*`; letter-spacing from `--track-*`. Tabular figures (`.num`) on every time, duration and price.

**Spacing and alignment**
- ● Every margin, padding and gap is on the 4/8 grid (`--s-1`…`--s-9`); 1–2 px only for hairlines and rules.
- Section gap `--sect-gap` 48 px (phone `--s-6`); gutters `--gutter` 48/24/16; nothing closer than 16 px to the viewport edge.
- ● One left content line in the page column (summary, steps bar, section heads, cards, notes all start on it); the mark may sit on the gutter line. A label above a title starts where the title starts (no indent). Right edges: prices and the Share/Book controls end on the column's right line.
- Chat: every AI turn and the composer text share one left line; the traveler's words share one right line.
- Vertical rhythm: label → title 4 px, title → body 8–12 px, block → block 24 px, section → section 48 px.

**Targets and controls**
- ● Tap targets ≥ 44 × 44 px below 1100 px wide or on touch; ≥ 24 × 24 px on desktop (44 recommended). Inline text links in a sentence are exempt.
- Visible controls per state ≤ the `one-page.md` §2 table (empty 2, asking 2, searching 3, results 3, plan 3; an open on-demand section +1 group).
- ● A pinned bar never covers a control: every control in the flow must be clickable without scripting at every width.

**Colour and contrast**
- Colours only from tokens: `--ink`, `--ash`, `--terra`, `--mist`, `--line-strong`, `--bg`, `--sheet`, `--sheet-2`, `--tint`, `--fill`, theme `--op-accent` / `--op-tint` (decoration only). No hard-coded `#fff`, `rgba(0,0,0,…)` in new rules.
- ● Text ≥ 4.5:1 on its real background (3:1 at ≥ 24 px); placeholders included; in light and dark and every theme tint.
- ● Controls without text (radios, inputs, icon buttons) have a boundary ≥ 3:1 against what is behind them; focus ring `--terra` 2 px, offset 2 px.
- Theme accents never carry meaning alone and never colour body text.

**Shape, depth, icons**
- ● Radii only `--r-s` 12 · `--r-m` 16 · `--r-l` 24 (phone 20) · `--r-xl` 28 · `--r-pill`; a circle may be 50%.
- ● Shadows only `--shadow-1/2/3` and the `--ring*` outlines; dark mode uses rings, not black shadows. One elevation per layer.
- ● Icons 16, 20 or 24 px (the mark 30 px), stroke 1.5–2 px, `currentColor`; no emoji as icons or markers.
- Pills are for chips and buttons only; a pill's bottom border is never drawn on its curve.

**Motion**
- ● Durations `--dur-press` 120 · `--dur-hover` 200 · `--dur-reveal` 320 · `--dur-drawer` 480 ms; curves `--ease`, `--ease-out` only.
- One thing moves at a time; nothing the traveler reads jumps (● CLS per state ≤ 0.05; placeholders hold final height).
- Reduced motion: no transforms, no smooth scroll.

**Layout and overflow**
- ● No horizontal page scroll at any width (`scrollWidth == clientWidth`); wide tables scroll inside their own box with a visible edge fade.
- ● Sticky/fixed elements (summary, steps bar, pick bar, total bar, chat dock/composer, strip) never cover content: the page's bottom padding = the pinned stack's height, and a scrolled-to section lands below the top stack.
- Pinned stack budget: top ≤ 96 px desktop / ≤ 64 px phone; bottom ≤ 120 px desktop / ≤ 160 px phone (composer + strip + total bar).
- ● Line length ≤ 80 characters (ideal 45–75) for body and notes; the 760 px column is the limit.

**Text and numbers**
- ● Truncation only with an ellipsis and the full text offered (title / aria-label / a details view); never clip a word mid-glyph; a chip or pill never breaks across lines.
- ● Prices: `$` with no space, thousands separator, no cents on totals, minus sign "−" not "-", tabular figures in columns; "for 2 · $1,246 each" pattern; "≈" only for estimates.
- Dates "Oct 1 – 8" (thin spaces around the en dash), times "7:05 am", durations "17 h 10 m".

**States**
- Empty, loading, no results, error and cap-reached are designed: one line saying what happened, one line saying what to do, no stack trace or raw code, the composer still usable.
- Loading never shows a spinner alone: the steps list names what is being checked.

## 3 · The script: `scripts/polish-shots.mjs`
- **Local only, no paid calls.** `--start` launches `next dev` from the folder you run it in with a clean env: `ITINERA_AUTH=off ITINERA_ONE_PAGE=true ITINERA_SEARCH_ENABLED=false ITINERA_STORE=memory ITINERA_MULTI_CITY=true` and no API keys (keyword intake, sample flights and hotels, no Claude). It refuses a non-localhost `--base` and any server whose `/api/health` has `paid_calls_enabled` not false, and aborts every request to another host except Google Fonts (map tiles are blocked and listed).
- **Run against a branch build:** `git worktree add --detach /tmp/ns origin/northstar-one-page && cd /tmp/ns && cp -cR <repo>/node_modules . && PW_DIR=/tmp/pw node <repo>/scripts/polish-shots.mjs --start` (Turbopack won't follow a symlinked node_modules). Playwright: `mkdir -p /tmp/pw && (cd /tmp/pw && npm i playwright-core)`; it uses the Mac's Chrome.
- **Narrow a run:** `--sizes 375 --schemes dark --themes coastal --states plan,step` · `--trip two` for the 2-city questions and the no-plans state · `--no-full` to skip full-page shots. A full matrix (40 walks, 420 shots plus full-page and scroll shots) takes about 13 minutes.
- **How states are reached:** real clicks and typing (demo sentence, the question components: first week, ages 10 and 7, first option). The intake is held 1.5 s for `reading`; the search response is held while `searching` is shot with a follow-up typed in the composer; `cap-reached` and `search-error` answer `/api/search` with a `blocked` / `error` event. `/api/prefs` is stubbed so the theme is fixed per walk. If a control can't be clicked because something covers it, that is recorded (`_click-blocked`) and the walk goes on by script.
- **In-page measures** (`audit()` per shot): `scrollWidth` vs `clientWidth` and the elements past the right edge; WCAG contrast of every visible text node against its composited background (alpha and opacity included, gradients flagged `approx`), placeholders too; boundary contrast for controls without text; target sizes (44 / 24); content covered by a fixed/sticky element via `elementFromPoint` at three points, at top, middle and bottom scroll (a failure = still covered at the bottom, i.e. never readable, or a control that can't be clicked); font sizes and weights off the resolved scale; margins/paddings/gaps off the 4 px grid; radii, shadows, transitions off the tokens; SVG icon sizes; characters per line; truncation without full text; price format; emoji; distinct left lines (alignment); cumulative layout shift since the last shot.
- **Output:** PNGs, `report.json` (every measure per shot) and a summary table on stdout (count per check per shot). The audit reads the report, then looks at the shots for what a script can't judge (balance, hierarchy, rhythm, tone).
