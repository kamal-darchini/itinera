# One page, one conversation (north-star 1–4)

_Owner: Product Designer, for the PL. 2026-11-21. Status: design-ready. Covers roadmap north-star 1 (one page), 2 (the chat asks), 3 (the AI arranges the page, `show()`), 4 (controls diet). Builds on `docs/specs/ask-itinera.md` (its "Kamal's review" section still holds), decisions #57, #58, #81, #89–#91. Fallback: git tag `pre-northstar`, Cloud Run tag `stable` (#91)._

## The idea in five lines
1. There is one page. It starts as a headline and a box, and builds downward in place: trip summary → progress → three plans → the chosen plan. No step pages.
2. The conversation drives it. The trip-check questions are chat turns; the traveler answers in words.
3. The page is a document the AI arranges with one tool, `show()`. Every change is said in one sentence in the chat and undone by asking.
4. At most 3 visible controls in any state: the Itinera mark, the chat composer, and one state control (Stop, the plan choice, or Book).
5. Facts, prices and money stay in code (#57): the AI arranges and explains; it never writes a price and never spends without a yes.

## 1 · Controls today (audit of the render code, 1-city trip, default state)
A control = one tappable thing or one Tab stop a traveler sees without opening anything. A radio group or tab group counts once; menu items count only when open. The footer is not counted. Today every screen adds 5 in the header: mark, Your trips, How we pick, About, Ask.

| Screen | In the page | + header | Total | The big contributors |
|---|---|---|---|---|
| Home | 2 (text box, Plan it) | 5 | **7** | — |
| Check your trip (3 questions) | ≈ 19 | 5 | **≈ 24** | 8 chips, 9 question options, More options, Find plans |
| Searching | 1 (Stop) | 5 | **6** | — |
| Plans (3-step picks) | ≈ 45 | 5 | **≈ 50** | 3 "See this plan", 3 step "Change", flight radios + Details + compare ticks, cabin + seats, category tabs, Grid/Map, 8 hotel Details + ticks, sort, filter chips, Show more, Suggested pairs, Continue, Review plan, Edit trip ×2, Copy link |
| Plan | ≈ 19 | 5 | **≈ 24** | Back to plans, Share, Check prices again, 4 timeline taps, 3 slots, Stay alternatives, Details, Maps ×2, Before you go Hide + links, breakdown, Book |

## 2 · Target per state of the new page
| State | Visible controls (≤ 3) | Read-only on the page |
|---|---|---|
| empty | mark · composer | headline, one lede line |
| reading | mark · composer | summary line forming |
| asking | mark · composer | summary with "to settle" items |
| searching | mark · composer · Stop | summary, progress lines |
| results | mark · composer · plan choice (one radio group of 3) | summary, the three plans table |
| plan chosen | mark · composer · Book | summary, plan line, journey, flight, stay, costs, before you go |
A section the traveler asks to see (e.g. all hotels) may add one radio group of its own while it is open (AC-N12); it closes when the traveler picks or asks to move on.

## 3 · Where each removed control's job goes
| Removed | Its job now | Example words |
|---|---|---|
| Header: Your trips, How we pick, About | Footer text links; the chat opens them | "open my Lisbon trip" |
| Ask button + handle | The composer is always there | — |
| Home "Plan it", "Find plans" | Send in the composer; the search starts when nothing is left to settle | — |
| Chips (8) | Read-only summary line; changed by saying | "make it 5 nights", "add my son, 9" |
| Question options (9), date picker, ages inputs | Chat turns, answered in words | "the second week", "10 and 7" |
| More options (switches, hotel class) | `propose_brief_change` | "4-star or better", "checked bag" |
| Edit trip ×2 | Saying the change | "fly from Portland instead" |
| Stop | Stays (money-saving, one tap) and also "stop" | — |
| See this plan ×3 | One radio group on the plans table, or words | "the middle one" |
| 3-step folds, Continue, Review plan | Gone: a plan is chosen whole; parts are swapped by words (`choose_option`) | "the 9 am flight instead" |
| Flight/hotel lists, Details, Show more, See all | `show(expand)` of `flights-all` / `hotels-all`; details answered in chat (`get_hotel`) | "show me other hotels", "check-in time?" |
| Filter chips, sort, category tabs, Grid/Map | `filter_current_results` + `show` | "only nonstop", "hotels on a map" |
| Compare ticks, Compare, Suggested pairs | `show(compare)` | "put the two cheapest side by side" |
| Cabin, seats, nights split ± | `propose_brief_change` | "premium economy", "one more night in Porto" |
| Nearby dates "Search these dates", relaxation "Try this" | The AI offers them in words, the yes runs the search (G1) | "yes, try Mar 2" |
| Back to plans | "show the other plans" / browser Back | — |
| Share menu, Copy link | Chat: "share this" → link copied (desktop) or the link as selectable text + the phone share sheet | — |
| Check prices again | Chat: "check prices again" (a search, so it asks first) | — |
| Timeline taps, slots | Gone; the timeline is read-only, sections are reached by asking | "show the return flight" |
| Before you go Hide | `show(hide)` | "hide the checklist" |
Kept as plain text links where they leave Itinera: "View on <source> ↗", Google Maps, official entry pages, the Book drawer's handoff links. They are content, not page chrome, and are not counted.

## 4 · The page and its states
One route family (§8). One column of sections in a fixed default order. Each section has an id the AI can address (§6).

```
[ summary ]      Seattle → Lisbon · Oct 3–10 · 2 adults · Economy · ≈ $4,000      (always first, pinned under the header once scrolled)
[ status ]       one quiet line: progress, "Prices checked 2 h ago", errors, "Hidden at your request: Before you go"
[ plans ]        the three plans table (results) → collapses to one line once a plan is chosen
[ plan ]         journey (timeline) · flight · stay · costs · before-you-go · guide-<city>
[ on demand ]    flights-all · hotels-all · compare · nearby-dates · split · checks   (absent until asked)
[ total bar ]    $3,940 for 2 · Book →                                             (plan chosen only, pinned at the bottom)
```

**empty (first visit).** Desktop: the composer is the hero, centred in the page column under "Where to next? Just describe it." The chat column is not drawn yet. Phone: headline at top, composer pinned at the bottom (placeholder = the Lisbon demo sentence).
```
desktop ≥ 1100                                   phone ~390
┌──────────────────────────────────────────────┐ ┌──────────────────────┐
│ ● Itinera                                    │ │ ● Itinera            │
│                                              │ │                      │
│   Where to next?                             │ │ Where to next?       │
│   Just describe it.                          │ │ Just describe it.    │
│   We check flights and hotels and show you   │ │ We check flights...  │
│   the best few first.                        │ │                      │
│   ┌──────────────────────────────────────┐   │ │                      │
│   │ From Seattle, a week in Lisbon...    │   │ ├──────────────────────┤
│   └──────────────────────────────── ↑ ───┘   │ │ From Seattle, a… [↑] │
└──────────────────────────────────────────────┘ └──────────────────────┘
```
**reading** (after the first Send, ≤ 3 s). The composer moves into the chat column (desktop) with the traveler's words as the first turn; the page column draws the summary line item by item as the intake fills it. Chat: "Reading your trip…".

**asking.** The summary shows each settled item in ink and each open one in ash with an outline dot ("dates: to settle"). The chat asks one question per turn, most important first, at most 3 (the intake's `questions`, worded by the AI, #57). The traveler may answer several at once, or say "you pick" (the AI uses the default and the summary marks it as a guess).
```
desktop                                                                    chat column 400 px, fixed
┌────────────────────────────────────────────────┬─────────────────────────────────────┐
│ ● Itinera                                      │                                     │
│ Seattle → Lisbon · ◌ dates · 2 adults · ≈$4k   │        From Seattle, a week in      │
│                                                │        Lisbon in early October…     │
│                                                │ AI answer                           │
│                                                │ Which week in October: Oct 3–10     │
│                                                │ or Oct 10–17?                       │
│                                                │ ┌─────────────────────────────────┐ │
│                                                │ │ Say it in your words…        ↑  │ │
└────────────────────────────────────────────────┴─┴─────────────────────────────────┴─┘
```
**searching.** Starts on its own when nothing is left to settle (as today's last answer does; G1 still guards every later search). Status shows the code's step lines ("Checking 32 flights…", "Matching hotels near Baixa…"); the plans section shows three placeholder columns at their final height (no layout shift). Stop sits at the end of the status line. Chat: "Searching now." (round 5: the time is in the status line beside Stop, and it says so honestly once a search runs long; no "The plans" heading or placeholder until there are plans).

**results.** The three plans table fills in place (fade, §5). The plan choice is one radio group (the column heads; arrow keys move, Enter/tap chooses). Chat: one or two sentences on the trade-off, no list. Dead end: the relaxation table shows read-only and the AI offers the best relaxation in words ("Allowing one stop gives 4 plans from $3,120. Search that?").

**plan chosen.** The plans table folds to one line ("Best value · $3,940 · 2 other plans") and the plan builds below: journey timeline, flight, stay, costs, before you go, city guide. The total bar pins at the bottom with Book. Book opens today's drawer.
```
phone, plan chosen
┌──────────────────────────┐
│ ● Itinera                │
│ SEA → LIS · Oct 3–10 · 2 │  ← summary, pinned on scroll
│ Best value · $3,940      │
│ ── Journey ───────────── │
│ SEA ●─────●─────● LIS    │
│ ── Flight ── ── Stay ──  │
│ …                        │
├──────────────────────────┤
│ $3,940 for 2     Book →  │  ← total bar
│ AI: Moved hotels up. …   │  ← last-reply strip (2 lines)
│ Say it in your words… ↑  │  ← composer
└──────────────────────────┘
```

## 5 · Where the chat lives
- **Desktop ≥ 1100 px:** a fixed column, 400 px (`--ask-w`), right side, full height under the header, hairline left edge, `--sheet` surface, no shadow. The page column takes the rest (content max 760 px, centred in it). Turns scroll inside the column; the composer sits at its bottom. Never covers a price, the summary or the total bar. Drawn from the first Send on; before that the composer is the hero (§4).
- **Phone and < 1100 px (and 200% zoom):** the composer is pinned at the bottom above the safe area and the keyboard (`visualViewport`, `--ask-kb`), with the AI's last reply as a 2-line strip above it (tap or swipe up → the full conversation as a sheet at 88%, grab bar, Esc/swipe down closes, the page stays where it was). The total bar sits above the strip (`--ask-bar`). The page's bottom padding = composer + strip + total bar, so nothing hides under them.
- The chat is never closed on desktop and never further than the composer on phones: it stays in view while scrolling (AC-N4).

## 6 · The `show()` contract (one tool, view only)
`show` changes only what the page shows and where; it never filters data, changes the brief or spends. Data changes stay with the existing tools (`filter_current_results`, `choose_option`, `propose_brief_change`, `run_search`, `undo_last_change`); the model often pairs one with `show` ("only nonstop" → filter + `show(expand, flights-all)`).

```json
{ "name": "show", "strict": true,
  "description": "Arrange the page for what the traveler asked. View only: no data, price or brief changes. Max 3 steps.",
  "input_schema": { "type": "object", "additionalProperties": false, "required": ["steps"],
    "properties": { "steps": { "type": "array", "minItems": 1, "maxItems": 3, "items": {
      "type": "object", "additionalProperties": false, "required": ["do", "section", "items", "order"],
      "properties": {
        "do": { "enum": ["focus", "scroll_to", "expand", "collapse", "hide", "unhide", "reorder", "compare", "reset"] },
        "section": { "type": "string", "description": "A section id from the page digest's `sections`, or \"\" for reorder/compare/reset." },
        "items": { "type": "array", "maxItems": 3, "items": { "type": "string" }, "description": "focus: one item ref; compare: 2-3 refs of one kind; else []." },
        "order": { "type": "array", "items": { "type": "string" }, "description": "reorder: the movable section ids in the new order; else []." } } } } } } }
```
**Addressable sections** (the digest lists those present, in page order, with `hidden`/`open` flags):
`summary` (fixed) · `status` (fixed) · `plans` · `journey` · `flight` (multi: `flight-<n>`, n = leg 1…) · `stay` (multi: `stay-<city>`) · `costs` · `before-you-go` · `guide-<city>` · on demand: `flights-all` (multi `flights-all-<n>`), `hotels-all` (multi `hotels-all-<city>`), `hotels-map` (the map view of hotels-all), `compare`, `nearby-dates`, `split` (multi nights per city), `checks` ("what we checked") · `book` (the drawer; expand only).
`<city>` = the place key from the brief (e.g. `porto`). **Item refs:** `flight:<id>`, `hotel:<id>`, `plan:<key>` (`cheapest`, `close_2`, …), exactly the ids in the snapshot.

| do | What the page does | Rules |
|---|---|---|
| `focus` | Scrolls the section (or the item's row/card) into view, 96 px under the header, expands it if folded, highlights it | One focus per reply; keyboard focus stays in the composer (Esc moves it there, §9) |
| `scroll_to` | Scrolls only, no highlight | Skipped if already fully in view |
| `expand` / `collapse` | Opens or folds a section; on-demand sections are built (from the pool, code) on first expand | `book` can only expand |
| `hide` / `unhide` | Removes a section; status adds "Hidden at your request: <name>" | `summary`, `status`, total bar, `book` can't be hidden |
| `reorder` | Moves the movable sections (`plans`…`checks`) to the given order; ids left out keep their relative order after | `summary`/`status` stay first; total bar stays last |
| `compare` | Builds the `compare` section from `curation/compare.js` for 2–3 refs of one kind, placed after their source section, then focuses it | Replaces any previous compare |
| `reset` | Default order, nothing hidden, on-demand sections closed | Filters stay (they are data; "clear the filters" undoes them) |
Code checks each step against the live page: an unknown id, a fixed section, or a wrong kind mix returns `is_error` with a plain reason ("There is no Porto hotel list on this trip.") and changes nothing. The tool returns the new `sections` list, so the reply can say exactly what changed.

**Seeing and undoing.** Every `show` reply says the change in one sentence ("Put the two cheapest hotels side by side."). Each call pushes the previous arrangement on the trip's change list (the same list `undo_last_change` uses), so "undo" / "put it back" restores it; "reset the page" calls `show(reset)`. A reordered or filtered section carries a quiet ash line under its head ("Nonstop only · from the chat", "Moved up · from the chat"). The arrangement lives in this tab per trip (sessionStorage, with the chat); a share link always opens the default arrangement.

## 7 · Motion (tokens from styles.css)
Calm means: one thing moves at a time, nothing the traveler is reading jumps, nothing bounces.
- **New section / fill-in:** opacity 0→1 and translateY 8 px→0, `--dur-reveal` 320 ms, `--ease-out`. Placeholders hold the final height first.
- **Reorder:** FLIP, sections glide to their new place, `--dur-drawer` 480 ms, `--ease`; others hold still.
- **Expand / collapse:** height + fade, 320 ms, `--ease` (as `.book`).
- **Composer to chat column** (first Send, desktop): FLIP move of the composer box, 480 ms, `--ease-out`; the first turn fades in after it lands.
- **Focus highlight:** the section takes `--tint` background and a 2 px `--terra` left rule, fades in 200 ms (`--dur-hover`), holds 1.6 s, fades out 320 ms.
- **Scroll:** smooth, at most one scroll per reply, only toward the section the reply is about; content inserted above the viewport is scroll-anchored (CSS `overflow-anchor` + a JS fallback) so the reader's line does not move.
- **Reduced motion:** no translate, no FLIP, no smooth scroll (jump); the highlight is the static left rule, kept until the next message.

## 8 · Type, spacing, colour
Reuse tokens only; no new colours. Headline `--fs-display`, `--track-display`; summary line `--fs-lead`, weight 500, ash for open items; section heads `--fs-h3`; body `--fs-body`/`--lh-body`; chat turns `--fs-body`, traveler's words right-aligned plain, replies under "AI answer" (`--fs-micro`, ash) with the source line (`--fs-meta`). Section gap `--sect-gap` 48 px (phone `--s-6`); gutters `--gutter` 48/24/16; composer radius `--r-l`, input `--fs-body`, 1 line growing to 4; total bar and composer surfaces `--sheet`, hairline `--ring`. Light and dark via the existing `[data-theme]` tokens (follows the system).

## 9 · Accessibility (#21 as narrowed by #81)
- Focus rings on every control (existing `--terra` ring); Tab order: mark → page content (plan choice, links, Book) → composer. `/` focuses the composer from anywhere; Esc in the composer moves focus to the section the AI last showed (desktop) or closes the phone sheet and returns focus.
- Enter sends, Shift+Enter new line. The phone sheet traps focus; Esc closes.
- Text ≥ 4.5:1 in light and dark, including ash "to settle" items and the "from the chat" lines.
- 200% zoom on a 1280 px screen gives the phone layout with nothing clipped; 44 px targets on touch.
- Reduced motion as §7. No screen-reader announcement work (#81); existing labels stay.

## 10 · Saved trips, share links, other pages
- **Routes (flag on):** `#/` is the page in empty/reading/asking (the draft lives in the tab). The first search's run replaces the URL with `#/trip/<run_id>` (results); choosing a plan pushes `#/trip/<run_id>/plan/<key>` (plan chosen), so Back un-chooses. These are today's share-link routes, so every saved trip and share link already opens the right state, from the store, no search.
- Old routes redirect: `#/trip` → `#/`, `#/search` → `#/`, `#/plans` → `#/trip/<run_id>`, `#/plan/<key>` → `#/trip/<run_id>/plan/<key>`.
- Opening a saved trip or a share link: the page draws in results or plan chosen state with the default arrangement; the chat shows the tab's history if any, else one opening line: "Your Lisbon trip from Nov 20. Prices checked 1 day ago. Ask anything, or say what to change." Stale prices (≥ 24 h) show in `status`; "check prices again" asks first (G1).
- `#/trips`, `#/how`, `#/about` stay separate plain pages, linked from the footer and openable from the chat. Print and the takeaway keep using the plan sections.

## 11 · Copy (new lines; voice per docs/copy.md)
Reading: "Reading your trip…" · Searching: "Searching now." (round 5) · Stopped: "Stopped. Nothing was booked or charged." · Composer placeholder (after first Send): "Say it in your words…" · Open item: "to settle" · Hidden note: "Hidden at your request: {name}." · Arranged note: "{what} · from the chat" · Saved trip opener as §10 · Share: "Link copied. Anyone signed in to Itinera can open it." / fallback: "Here is the link: {url}" · `show` error relayed as the tool's reason.

## 12 · Acceptance criteria
- **AC-N1** With `ITINERA_ONE_PAGE` off, the app is today's flow (all current tests pass unchanged); with it on, `#/` renders the one page. _Both modes in `npm test`._
- **AC-N2** Empty → reading → asking → searching → results → plan chosen happens on one page with no route change before the run id exists; the page never clears and redraws a whole screen (sections are added, filled or folded). _DOM test: `#app` children kept across states._
- **AC-N3** Visible controls per state (counting rule §1, footer excluded) ≤ the §2 table: 2, 2, 2, 3, 3, 3; an open on-demand section adds at most one radio group. _Count test per state from fixtures, desktop and 390 px._
- **AC-N4** At 1440 px the chat column is visible at every scroll position from the first Send on; at 390 px the composer and last-reply strip stay pinned and no price, total or Book is covered by them. _Layout test at 3 scroll positions._
- **AC-N5** The trip check's questions appear only as chat turns, one per turn, ≤ 3; a reply answering two at once settles both; "you pick" sets the default and marks it guessed in the summary. _Stubbed intake + chat turns._
- **AC-N6** The first search starts with no extra tap once nothing is left to settle; every later search still needs a typed yes to the previous proposal (G1, AC-C5). _Spy on `POST /api/search`._
- **AC-N7** The summary line is read-only (no tab stop) and updates within one frame of any brief change, guessed items outlined. _DOM test._
- **AC-N8** Choosing a plan by tap, keyboard (arrows + Enter) or words ("the middle one") gives the same plan-chosen page and URL `#/trip/<id>/plan/<key>`; Back returns to results. _Three paths, one assertion._
- **AC-N9** `show` with each `do` value changes the page as §6 says and nothing else (brief, filters, picks, prices unchanged; 0 provider calls). _Table test over the 9 ops on the 1-city and 2-city fixtures._
- **AC-N10** `show` with an unknown id, a fixed section (`summary`, `status`), mixed kinds in `compare`, or > 3 steps returns `is_error` and leaves the page unchanged. _Unit test._
- **AC-N11** After any `show`, "undo" restores the previous arrangement exactly and "reset the page" restores the default order with nothing hidden; filters survive `reset`. _Stubbed turns + DOM snapshot._
- **AC-N12** Every `show` reply has a one-sentence description of the change; every moved or filtered section has its "· from the chat" line; every hidden section is named in `status`. _Render from stubs._
- **AC-N13** At most one scroll per reply; when a section is inserted above the viewport, the first visible line stays within 2 px of where it was. _Layout test._
- **AC-N14** With reduced motion, no transform or smooth scroll runs and the highlight is static. _Emulated media test._
- **AC-N15** Every removed control in §3 has a chat path that works on the fixtures: at least one stubbed eval per row (≥ 18), added to the 32 Ask evals. _`npm test` evals._
- **AC-N16** `#/trip/<id>` and `#/trip/<id>/plan/<key>` open in results / plan chosen from the store with 0 searches, default arrangement, and the opener line when the tab has no history. _Store stub._
- **AC-N17** Old routes redirect as §10 with no search. _Route table test._
- **AC-N18** Keyboard: `/` focuses the composer; Esc moves focus to the last shown section (desktop) or closes the phone sheet; focus rings visible; contrast ≥ 4.5:1 on all new text in light and dark; 200% zoom shows the phone layout unclipped. _Keyboard + contrast tests._
- **AC-N19** Book opens today's drawer with the same handoff links; nothing on the page books or charges. _Existing Book tests under the flag._
- **AC-N20** Cost: the new flow makes no more paid calls per trip than today's (one intake, one search, Ask messages only when the traveler writes); `show` is free and adds ≤ 400 tokens per message (schema cached). _Spend spy on a T1 run._

## 13 · Build split (behind `ITINERA_ONE_PAGE`, Cloud Run tag `next`, #91)
The flag is read by the server and passed to the page (`data-one-page` on `<html>`). Each step deploys a no-traffic revision tagged `next` with `ITINERA_ONE_PAGE=true`; `stable` keeps 100% of traffic until Kamal switches (`--to-tags stable=100` rolls back).
- **N1 · The page and the asking (≈ 1 engineer build).** One-page shell and states empty → searching; composer as hero then docked/pinned (§5); read-only summary; questions as chat turns (AC-N5/N6); section ids on everything drawn; routes and redirects; header slimmed to the mark (footer links). Plans/Plan render as today's markup inside sections. ACs N1, N2 (to searching), N3 (first 4 states), N4–N7, N16–N18.
- **N2 · Results and plan in place (≈ 1 build).** Three-plans table with one radio group; plan builds below and the table folds; total bar + Book; the 3-step mix, chips, lists, compare ticks, Share and timeline taps removed under the flag, their jobs reachable through the existing Ask tools (filters open `flights-all`/`hotels-all` as on-demand sections). ACs N2, N3 (all), N8, N15 (rows not needing `show`), N19.
- **N3 · The AI arranges (≈ 1 build).** `show()` on the server loop (schema, checks, digest `sections`), the client applier, motion (§7), arrangement undo/reset, "from the chat" lines, evals for every `show` op and the remaining §3 rows. ACs N9–N15, N20.
Demo T1–T3 on `next` after each step; Kamal compares `stable` and `next` and decides when traffic moves.

## Kamal decides
1. **Header to the mark only;** Your trips, How we pick and About move to the footer (and the chat). Recommended.
2. **First search starts by itself** once nothing is left to settle (as today), later searches need a yes. Recommended over asking "Search now?" every time.
3. **Share by asking** ("share this") instead of a Share button. Recommended; a Share button would be the 4th control on the plan.
4. **Plan choice stays one tap** (a radio group on the three plans) as well as words. Recommended: direct choice is calmer than typing for the one decision everyone makes.
