# Itinera v0 — design spec (The Studio)

_Owner: Product Designer · 2026-11-15 (rev. after the Phase 0 design review) · Status: for build (Phase 0 prototype) · Visual source of truth: `docs/design/mockups/v3-studio.html`_

## Summary

- **Direction:** The Studio, approved by Kamal. One writing sheet on the home page. A read-back brief made of chips. A two-pane workspace (the traveler's words on the left, results on the right). The plan opens as a panel.
- **Standing rule:** options are always shown in **tables**, never as prose (spec R14). Tables hold only the parts of the ≤ 3 curated plans.
- **Look:** one family (Hanken Grotesk), one accent (terracotta), hairline rules, lots of whitespace, one focus per screen.
- **Build from:** `v3-studio.html` for layout and styling. This doc for tokens, states, table rules, link rules, copy and accessibility.
- **Spec alignment:** plan labels, price labels and checks follow `docs/specs/plan-a-trip.md`; link fields follow `docs/architecture/v0-architecture.md` §3.5.
- **Changed in v3 to match R14 (after Kamal's approval):** the plan comparison has one column per plan; the flight table has one row per direction. The look is unchanged.
- **Removed:** the "we'll keep your plan at a URL" line. Saved trips and sharing are out of scope (spec §8).
- **Kamal's decisions #18–#27 applied:** rows link only to the source that priced them (D9, no "Compare on" links); no package concept or wording (D4); Kamal is the only user (D7), so the limited-visitor state is kept minimal; Phase 0 is a published page with sample data (D1).
- **Open items** are at the end (§11).

## 1. Site map

```
Home (writing sheet) ──▶ Your trip (read-back + ≤3 questions) ──▶ Searching ──▶ Plans (comparison table) ──▶ Plan (panel) ──▶ provider sites (new tab)
                                                                    │                   │
                                                          How we picked (collapsed)   Agent notes (collapsed, linked from Searching)
Top nav: How it works · About          No accounts, no saved trips, no sharing in v0.
```

- One URL per step is fine (`/`, `/trip`, `/search`, `/plans`, `/plans/:plan`). The browser Back button must return to the previous step with the brief intact.
- **"How it works"** is a static page: the 5 flight checks, the 5 stay checks, the plan rules and price labels, in plain words and tables.
- **"About"** is a static page: the project, the agent team, and the "prices not guaranteed" note.

## 2. Tokens

### 2.1 Color

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F4F3EF` | `#0E0E0D` | Page |
| `--sheet` | `#FFFFFF` | `#181817` | Writing sheet, plan panel, table backgrounds when pinned |
| `--ink` | `#151515` | `#EEEDE8` | Text, primary button |
| `--ash` | `#6E6E6A` | `#9A9993` | Secondary text, column heads, labels |
| `--mist` | `#E7E5DF` | `#2A2A28` | Hairlines, chip fill, switch track |
| `--tint` | `#FAF9F6` | `#1E1E1C` | Row hover |
| `--terra` (only accent) | `#AC4F2A` | `#E08A62` | Current row edge, Cheapest good label, critic note, "prefer" dot, focus ring, button hover |

- **Contrast (WCAG 2.2 AA):** ink on bg 16.5:1. Ash on bg 4.6:1, on sheet 5.1:1. Terra on sheet 5.4:1, on bg 4.8:1. Dark ash 6.2:1+, dark terra 6.8:1+.
- The mockups before v3 used `#B4532C`. It fails on `--bg` (4.49:1), so `#AC4F2A` replaces it.
- **Never** use color alone for meaning. Every colored state also has a text label or a shape (see §9).
- **Theme:** follow `prefers-color-scheme`. A manual toggle is optional (P2).

### 2.2 Type (Hanken Grotesk, Google Fonts, weights 300/400/500/600)

| Style | Size / line height | Weight · tracking | Use |
|---|---|---|---|
| Display | clamp(48px, 7.4vw, 104px) / 1.02 | 300 · −0.035em | Home headline |
| H1 | clamp(36px, 4.4vw, 56px) / 1.04 | 300 · −0.035em | Screen titles |
| H2 | 44px (phone 32px) / 1.04 | 300 · −0.035em | Plan panel title |
| H3 | 22px / 1.2 | 400 · −0.02em | Section heads (Journey, Flight, Stay) |
| Writing | clamp(24px, 2.7vw, 32px) / 1.35 | 300 · −0.02em | Text in the writing sheet |
| Price XL | 34px / 1 | 300 · −0.04em | Total in the plan bar |
| Price L | 20px / 1.2 | 400 · −0.02em | Totals in the comparison table |
| Body | 16px / 1.6 | 400 | Default |
| Table | 14px / 1.45 (strong cell 15px, 500) | 400 | Table cells |
| Small | 12–13px / 1.45 | 400 | Column heads, sublines, notes, freshness |

- Use `font-variant-numeric: tabular-nums` for every number in a table, total and time.
- Use sentence case everywhere. No all-caps.

### 2.3 Spacing, radius, motion

- **Spacing scale:** 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 px.
- **Page padding:** 48 px desktop, 24 px tablet, 18–20 px phone.
- **Table rows:** 18 px vertical padding (16 px in the comparison table). 16–24 px between columns.
- **Radius:** writing sheet 22 px (18 px phone), screen frame and plan panel 28 px, chips and buttons pill (999 px), option menus 16 px.
- **Shadow:** only the writing sheet and the plan panel, soft and low.
- **Breakpoints:** ≤ 980 px (single column; the rail shrinks to a summary; wide tables scroll) and ≤ 640 px (phone patterns).
- **Motion:**
  - 200–500 ms, `cubic-bezier(.2,.7,.2,1)`, for fades and reveals.
  - One pulsing dot on the current search step.
  - The demo of the sample sentence typing itself runs once.
  - With `prefers-reduced-motion`: no animation, no auto-typing.

## 3. Components

| Component | Notes |
|---|---|
| Writing sheet | The only focal object on Home. Textarea, 1,000 characters (counter appears after 900). Chips appear below the text. Footer holds the reassurance line and the primary button. |
| Chip | Three looks: **said** (filled `--bg`), **guessed** (1 px ash outline plus the word "guessed"), **default** (plain ash text). Preference chips get a terra dot. Tapping a chip opens its menu. |
| Option menu | A popover under the chip with 3–5 choices plus "Other…" (single-field input). Esc closes it; focus returns to the chip. |
| Question block | Inside the sheet: one line of question, a segmented control (2–4 options). At most 3 questions per run. |
| Rail | Left pane on Searching and Plans: "Your trip", the traveler's words, chips, "Edit trip". At ≤ 980 px it becomes 2 lines of words plus "Edit trip". |
| Table | §5. |
| Plan bar | Bottom of the plan panel: total, per person, change note, Book button. Sticky on all sizes. |
| Book drawer | Opens above the plan bar: a Book table (part · order · link) plus a note. |
| Buttons | Primary (ink pill, terra on hover), ghost (hairline pill), text link (underline in `--mist`, `--ink` on hover). |
| Note line | 13 px ash text with an optional terra dot, for one-line system notes. |

## 4. Screens and states

The layout of each screen is in v3. States not drawn in v3 are specified here.

### 4.1 Home
- **First visit:** heading, writing sheet (empty, with placeholder), the two side notes, three example starters. The demo sentence types itself once if the sheet is empty and in view; it stops when the user focuses the sheet.
- **Typing:** chips appear under the text as fields are recognized. If live parsing isn't available in Phase 0, the chips area shows the hint and chips appear on the next screen instead (SWE to confirm; both are acceptable).
- **Example starter tapped:** fills the sheet and focuses it.
- **Submit disabled** until there is at least 1 non-space character. Pressing Enter adds a new line; Ctrl/Cmd + Enter submits.
- **Limited visitor (can't run trips):** see §4.7.

### 4.2 Your trip (read-back)
- **Reading the brief (≤ 2 s):** the sheet keeps the text; the chips area shows 3 grey placeholder chips (shimmer off under reduced motion) and the line "Reading your trip…".
- **Brief ready, nothing missing:** the title is "Here's your trip." with no question block; the primary button is active.
- **One to three questions:** the title is "Got it. One quick question." (or "two quick questions" / "three quick questions"). The question blocks sit inside the sheet in this order: where, when, who. "Find plans" stays disabled until every question is answered, and the button says why: "Answer 1 question to continue".
- **Editing:** tapping a chip opens its menu, and the new value makes the chip "said". Editing the text re-reads it after 800 ms idle, keeping any chips the traveler set by hand.
- **Not supported (R4):** a note replaces the questions (copy in §8). "Find plans" stays disabled.
- **"More options":** reveals the preference toggles from spec §3.3 as a two-column list of switches (label · on/off): Nonstop only · No overnight flights · Walkable to <anchor> · Free cancellation only · Checked bags. Turning one on adds a "said" chip.
- **The red-eye note** shows whenever No overnight flights is on and the route is long-haul overnight (code decides; copy in §8).

### 4.3 Searching
- **Running:** the progress table (§5.1). Each row moves from not started (hollow dot) to now (terra pulsing dot) to done (ink dot). Counts update live. A critic note appears under its step as one terra line.
- **Source failed (R5, AC24):** the step stays visible; a note under it reads "<Source> didn't respond. Using saved prices from <other source>." The search continues.
- **Cancel:** a "Stop" text link sits under the table. Stopping returns to Your trip with the brief intact.
- **Slow (> 1 min for one city, > 2 min for two; round 5):** the status line beside Stop becomes "Taking longer than usual: some flight and hotel sites are slow right now. We keep looking for up to 4 minutes."
- **Error (all sources fail, or the run crashes):** the title becomes "We couldn't finish this search." with the buttons "Try again" and "Edit trip". Show nothing partial.

### 4.4 Plans
- **Results (1–3 plans):** the comparison table (§5.2), the totals note, and the collapsed "How we picked" table (§5.6). With 1 or 2 plans, the table has only those columns. The title becomes "One good way to go." / "Two good ways to go." and a note line under the table explains why: "No faster flight saves 2 hours or more." / "No stay is 10 minutes closer within your budget."
- **Overnight fallback (AC28a):** note line above the table: "No daytime flights on this route; showing overnight options."
- **Over budget:** under the Cheapest good total: "Over your budget by $X".
- **Live check changed a price (AC20):** the changed cell shows old → new ("~~$1,766~~ $1,916"), with the note line "A live check changed a price, so we re-picked the plans." If selection re-ran, the columns re-order.
- **Partial result:** plans built while a source failed get the note line "Built from saved prices; <Source> didn't respond."
- **No good plan (R8, AC22):** the title is "No plan passes every check." Then one sentence naming the blocking check. Then a **relaxations table**:

| Try | Plans | From |
|---|---|---|
| Allow 1 stop | 3 | $2,613 |
| Allow overnight flights | 2 | $2,480 |
| Stay up to 45 min from Chiado | 3 | $2,390 |

  Each row has a "Try this" button that re-runs the search with that change and keeps everything else. There are at most 3 rows. The resulting plans show the note "Showing plans with <relaxation> · Undo"; Undo restores the brief and the no-plan state.

### 4.5 Plan (panel)
- **Default:** the header (plan label in terra if Cheapest good, otherwise ink; "Back to plans"), the title, the meta line, the R13 label pill, then the Journey, Flight and Stay tables (§5.3–5.5), the collapsed breakdown, and the plan bar.
- **Header after a swap:** once either part differs from the opened plan, the header label becomes "Your plan" (ink).
- **Change one part:** "Show the <Fastest> plan's flight" / "Show the <Best located> plan's stay" reveals the other plans' parts as extra rows, each with a "+$X vs. current" difference and a Choose button. Choosing one makes it the current row and updates the total, the Journey table, the breakdown and the Book table. The plan bar shows "+$X vs. Cheapest good · the other part is unchanged". The link is hidden when no other plan has a different part.
- **Book:** the drawer with the Book table (§5.7). The flight row is first.
- **Stale price at hand-off:** if a re-check on click changes the price, show a confirm step in the drawer row, "Price changed: $1,766 → $1,840", with "Continue to FareSite" and "Cancel".
- **Estimates:** if any price in the plan is `estimate`, add the note line "Ranked on estimated prices." above the Flight table.

### 4.6 Global
- **Permanent note** (footer of Plans and Plan): "Prices and availability aren't guaranteed. Confirm the final price with each provider."
- **Phase 0** (a published page with sample data, D1): the top banner says "Sample data, not real prices". Each price carries a small "Sample" tag next to the freshness label it simulates (max 2 lines; see §5.4). The page footer also says "Sample data".
- **Errors** say what happened and what to do. No codes in the UI.

### 4.7 Limited visitor (low priority, D7)
Kamal is the only user for now. If anyone else can't run a trip, keep the writing sheet and replace the primary button with one note plus "See a sample trip", which opens the Seattle → Lisbon sample read-only. Public limits are designed later.

## 5. Tables

**Common rules:**
- Hairline row rules (`--mist`) only: no vertical rules, no boxes, no zebra stripes.
- Column heads 12 px ash, weight 500, bottom-aligned.
- Numbers use tabular figures. Money is right-aligned. Text is left-aligned.
- One main value per cell plus an optional 12 px ash subline.
- The current row has a 2 px terra inside edge on its first cell and the tag "Current".
- At most 3 rows per option table (spec R14 and R7). Never a results list.
- Use `<table>` with `<th scope>`, plus `<caption>` (visually hidden) for screen readers.

**Phone patterns:**
- **Pattern A, stacked rows** (≤ 640 px): each row becomes a block. The row title is on top; each other cell becomes "label · value" in a 104 px / 1fr grid. Sublines stay under their value.
- **Pattern B, horizontal scroll with pins** (≤ 980 px): the table keeps its columns and scrolls sideways. The first column is pinned left (124 px; sublines wrap) and the price column pinned right (≥ 96 px). Pinned cells get a soft edge shadow. A hint line under the table reads "Swipe the table for … →".

### 5.1 Search progress
| Column | Align | Content |
|---|---|---|
| Step | left | Status dot + step name; critic or failure note as a subline |
| Looked at | right | Count, or "—" |
| Passed our checks | right | Count; "N so far" while running |

Steps: Read your trip · Flights · Stays near <anchor> · Build plans · Live check on the shortlist (only when a live source is on). Phone: Pattern A.

### 5.2 Plan comparison (one column per plan, R14)
Columns: the row-label column, then one column per plan (Cheapest good first, then Fastest, then Best located). The column head is the plan label; Cheapest good is terra.

| Row | Content |
|---|---|
| Total for 2 | Price L; "Over your budget by $X" subline if needed |
| Per person | Money |
| Why this one | One line with a number. Cheapest good says what it gives up; alternatives say "+$X: <fact>" |
| Flight | Airline, stops · subline "<out> out · <back> back" |
| Stay | Name · subline "<N> min walk to <anchor>" (or "by transit") |
| Reviews | "8.8 (412)" with the count in ash |
| Free cancellation | "Yes, until <date>" / "No" |
| Bags | "$280 estimated" / "$260 from the airline" |
| Warnings | Comma-separated warnings, or "None" in ash |
| Prices | Compact freshness: "Flight seen 3 h ago" / "Flight: live check, 12 min ago" · subline for the stay (full labels are in §5.4–5.5) |
| (actions) | "Open plan": primary button for Cheapest good, ghost buttons for the rest |

Phone: Pattern B variant. The label column is pinned left (104 px, `--bg`); plan columns are 190 px each and scroll sideways. Hint: "Swipe to compare all three plans →".

### 5.3 Journey
| Column | Align | Content |
|---|---|---|
| Day | left | "Mon Oct 4", or "Oct 6 – 11" for a run of free days |
| Time | left | Local time, or "—" |
| What happens | left | One line. Rows: leave home; each flight segment with its number; landing + transfer estimate + check-in time; free days near <anchor> with walking time; check-out and leave-for-airport time; return segments and landing time |

The leave-home time follows spec R10. Built from data only: **never add facts the traveler didn't give**. Free-day rows are ash. Phone: Pattern A.

### 5.4 Flights (one row per direction; one table body per option, R14)
| Column | Align | Content |
|---|---|---|
| Flight | left | "Current" / "In <plan>" tag · airline · subline "UA 1288 · UA 64 · Out" |
| Depart | left | Time · subline "SEA · Mon Oct 4" |
| Arrive | left | Time · subline "LIS · Tue Oct 5" |
| Stops | left | "1 · Newark" · subline layover "4 h 15 m" ("Nonstop" if none) |
| Journey | left | Duration |
| Bags (spans both rows) | left | "$280 estimated" + "Fare excl. bags", or "$260" + "From the airline" |
| Source (spans both rows) | left | Price label (§6) + the link |
| Fare for 2 (spans both rows) | right | Total incl. bags · subline "Fare $1,486" · "+$X vs. current" on other rows · Choose button |

The return row has a lighter airline cell (ash, 400) and no top rule. Phone: Pattern B (Flight pinned left, Fare pinned right). **Phase 0 Source cell:** a small "Sample" tag + the simulated label, max 2 lines + link; no per-row "Sample link" (the banner says it).

### 5.5 Stays (one row per stay)
| Column | Align | Content |
|---|---|---|
| Stay | left | Tag · name · subline type |
| Area | left | Neighborhood |
| To <anchor> | left | "14 min walk" · subline terrain note if known ("Uphill on the way back", from data) |
| Reviews | left | "8.8 / 10" · subline "412 reviews" |
| Room and beds | left | Room · subline "1 double bed · private bathroom" |
| Cancellation | left | "Free until Sep 27" / "Non-refundable" |
| Source | left | Price label + the link |
| N nights, incl. taxes | right | Total · subline "$121 a night" (or "excl. possible local fees") · difference · Choose |

Phone: Pattern B (Stay pinned left, Total pinned right).

### 5.6 How we picked (collapsed under Plans)
| Column | Content |
|---|---|
| Check | "Flights: more than 1 stop", "Stays: more than 30 min from Chiado", …, plus "No link to the source" (AC30c) |
| Dropped | Count, right-aligned |

Two summary lines above it: "We looked at 214 flights and 388 stays." / "9 flights and 29 stays passed every check." Phone: Pattern A.

### 5.7 Price breakdown and Book
- **Breakdown:** Item · Amount. Rows: flights fare incl. taxes; bags (known or estimated); stay incl. taxes; "Transfers, food, activities · Not included".
- **Book:** Part · Order · Link. Rows: "Flight · United · First — fares move faster · Search on FareSite ↗" (`cached` price; "Book on …" for a `live_quote`); "Stay · Casa Graça · Second, for Oct 5 – 12 · Search on StaySite ↗".
- Phone: Pattern A for both.

## 6. Prices and links

**Price labels** (exact spec §4 wording; "<source>" is the provider name):

| Type | Full label (Flights and Stays tables) | Compact (comparison table) |
|---|---|---|
| `live_quote` | "Live check on <source>, 12 min ago" (+ "· may have changed" after 60 min for flights, 6 h for stays) | "Flight: live check, 12 min ago" |
| `cached` | "Seen on <source> 3 h ago" + subline "Not a quote, may have changed" | "Flight seen 3 h ago" |
| `estimate` | "Itinera estimate — not a live price" | "Flight: Itinera estimate" |
| Phase 0 fixture | "Sample data, not real prices" | "Sample data" |

**Links per row** (architecture §3.5, spec R15). Every link opens in a new tab and has `rel="noopener"` and an ↗ glyph.

| Offer has | Primary link text | Opens |
|---|---|---|
| `item_url` (`link_type: item_page`) | "View on <source>" | That flight or property on the source that priced it |
| `search_url` only (`prefilled_search`) | "View search on <source>" | The source's search, pre-filled for that item |
| Neither | — | The offer is excluded (AC30c) |

- **One link per row, to the source that priced it** (D9). No secondary "Compare on …" links and no affiliate IDs (D5).
- The **Book** links in the drawer are separate from these: "Book on <provider>" (R12). Use "Search on <provider>" when the price type is `cached` or `estimate` (R12, AC27).
- **Placeholders:** "FareSite" and "StaySite" in v3 stand in for real sources (Ignav, Aviasales, LiteAPI's white-label site).
- **On-click links** (`link_fetch: on_click`) go through `/go/:offerId`. Show the link at once; if the fetch takes over 600 ms, show "Opening…" in its place.

## 7. Accessibility

- **Target:** WCAG 2.2 AA. Contrast is in §2.1.
- **Focus:** visible on every control (2 px terra outline, 3 px offset). Tab order follows reading order: rail, then stage, then plan bar.
- **Screen readers:**
  - The writing sheet has a real `<label>`.
  - Chips are buttons named "<value>, <said | guessed | default>, change".
  - Menus use `aria-expanded` and close on Esc.
- **Live regions:** the read-back chips and search progress are `aria-live="polite"`. Throttle to one announcement per step, not per count tick.
- **Tables:** real `<table>` with `<th scope>`. The comparison table uses `scope="row"` labels and `scope="col"` plan names. Phone patterns are pure CSS, so the semantics stay those of a table. Scroll containers are focusable (`tabindex="0"`) with an `aria-label` ("Flights, scrollable").
- **State without color:** "Current" and "In <plan>" tags as text; status dots plus a text status; the critic note and warnings as words.
- **Changes announced:** after Choose, announce "Flight changed to Air Canada. Total $2,719, plus $106."
- **Targets ≥ 44 px on phones.** Pinned columns must not cover focused cells (use `scroll-padding`).
- **Motion:** follow `prefers-reduced-motion` (§2.3). Skip the auto-typing demo when the textarea has focus or reduced motion is on, and keep the chips live region silent while the demo runs.
- **Language:** `lang="en"`. Dates are written out ("Mon Oct 4"), never "10/4". Times include am/pm.

## 8. UI copy

Placeholders are in `<angle brackets>`. Use the American spelling of "traveler".

**Nav and footer**
- Nav: "How it works" · "About"
- Footer: "Prices and availability aren't guaranteed. Confirm the final price with each provider."

**Home**
- H: "Where to next? Just describe it."
- Lede: "We search flights and hotels across the web and bring back up to three plans worth booking. Cheapest good first."
- Sheet label: "Your trip, in your words"
- Placeholder: "From Seattle, a week in Lisbon in early October with my wife. Around $4k all in…"
- Chip hint: "We'll pick out where, when and who as you write."
- Reassurance: "Free · no account · you book directly with the airline and hotel"
- Button: "Plan it →"
- Side notes: "**Three plans, not three hundred.** Each one a flight and a stay that pass our checks." · "**Every price shows its source and age.** Confirm the final price with the provider."
- Starters: "Somewhere warm from Chicago →" · "Denver to Mexico City, solo →" · "Boston to Tokyo, family of four →"
- Character counter: "<n> of 1,000"

**Your trip**
- Titles: "Reading your trip…" · "Here's your trip." · "Got it. One quick question." / "Got it. Two quick questions." / "Got it. Three quick questions."
- Chip legend: "You said it" · "We guessed — check it" · "Our default"
- Question examples:
  - "Which week in early October?" [Oct 1 – 9] [Oct 4 – 12] [Cheapest week]
  - "Which Portland?" [Portland, Oregon] [Portland, Maine]
  - "When do you want to go?" [pick dates]
  - "Where are you flying from?" [city]
  - "How many travelers?" [1] [2] [3] [4+]
- Red-eye note: "**About red-eyes:** every flight from <origin> to <region> crosses <ocean> overnight. If there's no daytime flight, we'll show overnight options and say so."
- More options: "More options" · toggles: "Nonstop only" · "No overnight flights" · "Walkable to <anchor>" · "Free cancellation only" · "Checked bags"
- Button: "Find plans →" · disabled hint: "Answer <n> question(s) to continue"
- Not supported (R4): "Itinera can plan one destination, 1–21 nights, for 1–6 travelers for now. Try splitting the trip, or edit the details above."

**Searching**
- H: "Putting your <destination> <trip length> together." (e.g. "Putting your Lisbon week together.")
- Sub: "About a minute. Keep this tab open."
- Steps: "Read your trip" · "Flights" · "Stays near <anchor>" · "Build plans" · "Live check on the shortlist"
- Column heads: "Step" · "Looked at" · "Passed our checks"
- Result for step 1: "<n> facts, <n> guesses"
- Critic note example: "Set aside one hotel: a 25-minute climb isn't walkable."
- Source failed: "<Source> didn't respond. Using saved prices from <other source>."
- Slow: "Taking longer than usual. Still working."
- Links: "See every agent's notes" · "Stop"
- Error: "We couldn't finish this search." · buttons "Try again" · "Edit trip"

**Plans**
- H: "Three good ways to go." / "Two good ways to go." / "One good way to go."
- Sub: "Each plan is one flight and one stay that pass every check. The two alternatives each change one part, for one reason."
- Row labels: "Total for 2" · "Per person" · "Why this one" · "Flight" · "Stay" · "Reviews" · "Free cancellation" · "Bags" · "Warnings" · "Prices"
- Why patterns:
  - Cheapest good: "Lowest total that passes every check. Gives up: <fact>; <fact>."
  - Fastest: "+$<x>: <h> less travel"
  - Best located: "+$<x>: <n> min closer to <anchor>"
- Fewer plans: "No faster flight saves 2 hours or more." · "No stay is 10 minutes closer within your budget." (no budget given: "No stay is 10 minutes closer for up to 30% more.")
- Notes:
  - "No daytime flights on this route; showing overnight options."
  - "Over your budget by $<x>"
  - "A live check changed a price, so we re-picked the plans."
  - "Built from saved prices; <Source> didn't respond."
  - After "Try this": "Showing plans with <relaxation> · Undo"
- Warnings vocabulary: "Fare excl. bags" · "Excl. possible local fees" · "Non-refundable" · "Lands after 10 pm" · "Overnight flight" · "Ranked on estimated prices"
- Button: "Open plan"
- Totals note: "Totals: flights including bags (estimated where the source doesn't say) plus the stay including taxes. Airport transfers, food and activities aren't included."
- How we picked: "How we picked these" · "We looked at <n> flights and <n> stays." · "<n> flights and <n> stays passed every check." · heads "Check" · "Dropped"
- No good plan: H "No plan passes every check." · "<Check> ruled out every <flight | stay>." · heads "Try" · "Plans" · "From" · button "Try this"

**Plan**
- Header: "<Plan label>", or "Your plan" after any swap · "Back to plans"
- Title: "<Origin> to <Destination>, <dates>" · meta: "<n> adults · <n> nights in <area>"
- R13 pill: "Flight + stay, combined by Itinera — booked separately with each provider"
- Section heads: "Journey" · "Flight" · "Stay"
- Toggles: "Show the <plan> plan's flight" / "Show the <plan> plan's stay"; when more than one other plan has a different part: "Show other plans' flight" / "Show other plans' stay" · "Hide"
- Row tags: "Current" · "In <plan>" · button "Choose" · difference "+$<x> vs. current"
- Journey lines:
  - "Leave home. <n> min to <airport>, <2 | 3> h before a <domestic | international> flight."
  - "<flight no.> <from> → <to>, lands <time>."
  - "<flight no.> <hub> → <to>, after <layover> to connect."
  - "Land in <city>. Taxi to <stay>, about <n> min (estimate). Check-in from <time> · <n> nights."
  - "Free days near <anchor>, <n> minutes on foot<, terrain note>."
  - "Check out and leave for the airport."
  - "<flight nos.> <from> → <hub> → <to>, lands <time>."
- Breakdown: "Price breakdown" · "Flights, fare incl. taxes" · "Bags" · "Stay, <n> nights incl. taxes" · "Transfers, food, activities" · "Not included"
- Plan bar: "<$total>" · "for two · <$pp> each" · change note "+$<x> vs. Cheapest good · the other part is unchanged" · button "Book →" / "Close"
- Book table: heads "Book" · "Order" · "Link". Rows:
  - "Flight · <airline>" · "First — fares move faster" · "Book on <provider> ↗" / "Search on <provider> ↗"
  - "Stay · <name>" · "Second, for <dates>" · same link pattern
- Book note: "Booked separately with each provider. Confirm the final price on their site; Itinera never takes payment."
- Price changed: "Price changed: $<old> → $<new>" · "Continue to <provider>" · "Cancel"
- Link opening: "Opening…"

**Limited visitor**
- Note: "Itinera isn't open for new trips yet. You can explore a sample trip." · button "See a sample trip"
- Read-only banner: "Sample trip — prices are sample data."

**Banned words** (spec §4): "available", "live price" and "book now at this price" appear only on a `live_quote`. Never use "package" or "bundle" in any form (D4): a plan is a flight and a stay, each booked separately.

## 9. State-to-form map (never color alone)

| State | Shape / text | Color |
|---|---|---|
| Step done / now / not started | Filled dot / pulsing dot / hollow dot + words | ink / terra / ash |
| Guessed field | Outline chip + "guessed" | ash |
| Current option | 2 px edge + "Current" | terra |
| Critic note, warning | A sentence | terra / ink |
| Disabled button | 40% opacity + reason text | — |

## 10. Build notes for the Engineer

- `v3-studio.html` is static. Its JS swap logic shows the behavior only, not the architecture.
- Option tables use one `<tbody>` per option, so the current option can move to the top and the others can show or hide as a group.
- Pin columns with `position: sticky` inside an `overflow-x: auto` wrapper. Pinned cells need an opaque background.
- Everything comes from Google Fonts (Hanken Grotesk 300–600). No icon fonts: the ↗ glyph is text.

## 11. Open items

- **PM:** the compact price labels in the comparison table (§6) shorten the spec §4 wording. Please confirm, or I'll show the full label on two lines.
- **PM:** "Over your budget" is only defined for Cheapest good. Confirm that alternatives are never over budget (the cost cap implies it).
- **SWE:** live chips while typing (Phase 0 or later); how long a "Reading your trip" call takes; which sources set `item_url` versus `search_url`.
- **Kamal:** none for now. The Phase 0 build review is in `docs/reviews/phase-0-design.md`.
