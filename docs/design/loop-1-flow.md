# Loop 1: make the flow easier to follow

_Owner: Product Designer · 2026-11-19 · Loop iteration 1 · Kamal's comments #41 (1) and (2) · Builds on `design-spec.md` (v3 Studio, unchanged look)_

## 1. Summary

- **Problem:** typing T1 to seeing plans takes 4 screens and 3 taps. The plans screen opens on a title ("One good way to go.") and a 10-row table, with the reason for one plan hidden under the table, after a "Swipe to compare all the plans" hint that is wrong for one plan.
- **Jargon a first-time user meets:** "Cheapest good", "said / guessed / our default" chip legend, "Warnings", "Open plan", "Passed our checks". "Anchor" and "mark" never reach the UI (good); the place name is shown instead.
- **Silent drops:** the intake agent's note (`S.intakeNote`) is stored but never shown, and words we can't use ("luxury") disappear without a word.
- **Change 1 (Plans):** a "Why only one plan" block directly under the title, with counts and one sentence per missing plan. The table's first rows become plan · total · why · price source · "See this plan" button, so a phone shows the decision without scrolling. Details sit below.
- **Change 2 (fewer taps):** skip "Your trip" when there is nothing to ask and nothing guessed. When there are questions, answering the last one starts the search. T1 goes from 3 taps to 2, T2 from 2 to 1.
- **Change 3 (plain words):** one copy pass: "Cheapest good" → "Lowest price" (needs PM OK), legend removed, "Warnings" → "Good to know", "Open plan" → "See this plan".
- **Also:** "Not used in the search yet" line on Your trip, chips visible on the phone rail, "How we pick" link visible on phones.
- **Kept:** the v3 Studio look, tables (decision #15), the sample/live banner, the price-source row, the totals note and the footer.
- **Room for the PM's new plan types:** up to 3 plan columns, each with a one-line "why this one", and a "why only N" sentence per missing type.
- **Size:** 6 ranked changes, all S or M. Take the top 3 into this iteration.

## 2. Current flow (T1, phone ≈ 400 px)

T1: "From Seattle, a week in Lisbon in late february with my wife. Around $4k all in. Hotel should be luxury and very walkable."

1. **Home `#/`.** The demo sentence types itself. The lede reads "…Cheapest good first."
   - F1. "Cheapest good" is the first unexplained term, on the first screen.
   - F2. Live chips show "2 adults guessed" and "Walk to Chiado guessed". "Luxury" is not shown anywhere, so the user can't tell it was ignored.
   - **Tap 1:** "Plan it →". The button says "Reading your trip…".
2. **Your trip `#/trip`.** Title "Got it. One quick question." The textarea again, chips, the question "Which week in late February?", "More options", and a side legend "How to read the chips: You said it / We guessed — check it / Our default".
   - F3. The user has to learn a 3-mark chip system to read one screen. The legend sits in a side column, which on a phone falls below the button.
   - F4. "Find plans →" is disabled with "Answer 1 question to continue". The week answer is the only real decision, yet it costs 2 taps.
   - F5. `S.intakeNote` (what the intake agent couldn't use) is never rendered. "Luxury" is silently dropped (loop log, iteration 0).
   - **Tap 2:** a week. The screen redraws with the title "Here's your trip." **Tap 3:** "Find plans →".
3. **Searching `#/search`.** "Putting your Lisbon week together." Progress table: Step · Looked at · Passed our checks. Rows: Read your trip ("4 facts, 2 guesses"), Flights, Live check on the fares, Stays near Chiado, Build plans.
   - F6. "4 facts, 2 guesses" is unexplained. "Passed our checks": which checks? The user doesn't know what comes next (how many plans, what a plan is).
   - F7. On phones the rail hides the chips (`.rail .heard{display:none}`), so the user can't see what is being searched.
   - The screen moves on to Plans by itself (good).
4. **Plans `#/plans`.** "One good way to go." Sub "Each plan is one flight and one stay that pass every check." A 10-row comparison table (Total for 2, Per person, Why this one, Flight, Stay, Reviews, Free cancellation, Bags, Warnings, Prices), then "Open plan" in the last row.
   - F8. **Why only one?** The answer ("No faster flight saves 2 hours or more.") appears *below* the table and below "Swipe to compare all the plans →", which is wrong with 1 plan. On a phone that is 2 screens down. "How we picked these" is collapsed further down.
   - F9. The column head "Cheapest good" and the row "Why this one: Lowest total that passes every check. Gives up: …" assume the user knows the plan rules.
   - F10. "Open plan" is the 11th row: on a phone the action is far below the fold.
   - F11. On phones the nav hides "How it works" (`.site nav .hide`), so the plan rules can't be found at all.
   - **Tap 4:** "Open plan".
5. **Plan `#/plan/<key>`.** Header "Cheapest good", R13 pill, Journey, Flight table, Stay table (both swipe), breakdown, sticky plan bar "Book →".
   - F12. "Show the Fastest plan's flight" reads like navigation, not like swapping a part. Otherwise this screen works.

**Today:** 4 screens and 3 taps to see plans (T1), 2 taps for T2. **Unexplained terms:** 6. **"Why only one" visible without scrolling:** no.

## 3. Recommended change: "Straight to plans, and say why"

### 3.1 Home (copy only)
- **Lede:** "Describe your trip. We check flights and hotels and bring back up to three plans, each one flight and one stay, lowest price first."
- Everything else is unchanged (writing sheet, live chips, starters, "Plan it →").

### 3.2 Your trip, renamed "Check your trip" (shown only when needed)
**When it's shown.** After "Plan it", go **straight to Searching** when the brief has no questions, no guessed fields and is supported. The rail shows the brief, with "Edit trip". Otherwise show this screen.

**Removed:**
- The side legend "How to read the chips".
- The "Find plans" button while a question is open.

**Titles:**
- With questions: "One thing to check." / "Two things to check." / "Three things to check."
- No questions, guesses only: "Check our guesses, then find plans."

**Chip help:** one line under the chips (13 px ash): "Tap anything to change it. An outline means it's our guess." The defaults chip reads "Assumed: economy · 1 carry-on each · private bathroom".

**Questions:**
- The last open question **starts the search** when tapped, as long as nothing else blocks it. Its buttons get a trailing "→".
- The line above the buttons says "Pick a week and we'll start the search." (dates), "Pick one and we'll start the search." (choice) or "Add them and we'll start the search." (ages: its "Save ages" button becomes "Find plans →").
- Earlier questions don't start anything: they redraw the screen as today.

**Not used in the search yet** (new note line, terra dot, above the footer):
- Shows the intake agent's note (`S.intakeNote`), plus any words the PM's spec flags as not supported.
- Pattern: "Not used in the search yet: <luxury hotel>. Plans are picked on price, location and reviews."
- Shown before the search, so nothing is dropped silently.

**Footer:** "More options" (unchanged) · "Find plans →", shown when there is no open question.

### 3.3 Searching
- **Title:** "Finding plans for your Lisbon week." **Sub:** "About a minute. Next: up to three plans to compare." In sample mode: "Sample data, so this takes a few seconds."
- **Columns:** "Step" · "Checked" · "Passed".
- **Rows:** "Read your trip" · "Flights" · "Live price check on flights" · "Places to stay near <Chiado>" · "Build plans".
- **Read your trip result:** "<n> from your words, <n> guesses". The guesses count links to "Edit trip".
- **Phone rail:** show the chips as one row that scrolls sideways (44 px tall), under the 2-line text. Today `.rail .heard` is hidden on phones.

### 3.4 Plans (the main change)
**Order on the page:**
1. Title.
2. Sub.
3. The "why this many" block (with fewer than 3 plans).
4. Notes (relaxed, overnight fallback).
5. The table.
6. The totals note.
7. "How we picked these".

**Titles:**
- "Three ways to go." / "Two ways to go."
- One plan: "One plan passed every check."
- No plan: "No plan passes every check." (unchanged).

**Sub (always):** "Each plan is one flight and one stay. Lowest price first."

**Why-this-many block** (only with 1 or 2 plans; 15 px ink head, 14 px lines):
- **Head:** "Why only one plan" / "Why only two plans".
- **Line 1 (always):** "<F> of <f> flights and <S> of <s> places to stay passed every check." (from `result.counts`).
- **Then one line per missing plan type, with its number.** Existing copy:
  - "No flight is 2 hours or more faster."
  - "No place to stay is 10 minutes closer to <Chiado> within your budget."
- **New plan types from the PM:** "No <plan name> plan: <one fact with a number>."
- **Last line:** a text link, "See what we checked", which opens "How we picked these" and scrolls to it. It needs a 44 px hit area.
- These lines replace the old note lines below the table, so they never appear twice.

**Comparison table, rows reordered into two groups.** The decision group comes first, so a phone sees it without vertical scrolling:

| Row label | Content |
|---|---|
| (column head) | Plan name: **Lowest price** (terra) · Fastest · Best located · PM's new types |
| Total for <n> | Price L; "Over your budget by $X" subline |
| Why this one | One line. Lowest price: "Lowest total. Trade-off: <fact>." Others: "+$X: <fact>" |
| Price source | Unchanged content: "Sample data" / "Flight: live check, 12 min ago" · stay subline |
| (action) | **"See this plan →"**: primary on the first column, ghost on the others |
| *Details* (sub-head row, 12 px ash) | |
| Per person · Flight · Stay · Reviews · Free cancellation · Bags · Good to know | As today; "Warnings" renamed "Good to know"; "None" stays ash |

**Swipe hint:**
- Shown only when the table is wider than its box (the Engineer checks `scrollWidth > clientWidth`).
- Copy: "Swipe to see both plans →" / "Swipe to see all three plans →".
- With 1 plan there is no hint. The single column fills the width (label 104 px + plan column).

**Honesty, unchanged:** the top banner, the "Price source" row (now in the top group), the totals note and the footer.

### 3.5 Plan
- **Header:** the plan name ("Lowest price" in terra), or "Your plan" after a swap.
- **Swap links:** "Swap in the Fastest plan's flight" / "Swap in another plan's stay".
- **Change note:** "+$X vs. Lowest price · the other part is unchanged".
- Nothing else changes.

### 3.6 Global
- **Nav:** "How we pick" (renamed from "How it works") · "About". Both stay visible on phones: remove `.hide`.
- The How page's "Cheapest good" row becomes "Lowest price".
- **Tap targets ≥ 44 px on phones:** question buttons, chips, "See this plan", "Edit trip", "See what we checked" and "Stop". Text links get padding, not a bigger font.

### 3.7 Result
| | Today | After |
|---|---|---|
| T1 taps to plans | 3 (Plan it, week, Find plans) | 2 (Plan it, week) |
| T2 taps to plans | 2 | 1 (Your trip skipped if nothing guessed) |
| Screens before plans (T2) | 3 | 2 |
| Unexplained terms | 6 | 0 |
| Why fewer than 3 plans | Below the table | Under the title, with counts |

**Alternative:** answer the questions on Home, under the live chips, and drop "Your trip" entirely. It is fewer screens, but the Phase 1 intake agent reads the brief only after submit, so Home's keyword chips could disagree with the brief that is actually searched. Rejected for now.

## 4. Ranked changes

| # | Change | Size | Fixes |
|---|---|---|---|
| 1 | Plans: why-this-many block under the title (counts + one line per missing type), rows reordered (name · total · why · price source · button, then Details), swipe hint only on overflow | M | F8, F10, Kamal #41(1) |
| 2 | Fewer taps: skip Your trip when there are no questions and no guesses; the last question's answer starts the search | M | F4, Kamal #41(2) |
| 3 | Copy pass: Home lede, "Check your trip" titles, legend → one line, "Lowest price", "Good to know", "See this plan →", Searching heads and sub, "Swap in…" | S | F1, F3, F6, F9, F12 |
| 4 | "Not used in the search yet" note on Your trip; render `S.intakeNote` (stored today, never shown) | S | F2, F5 |
| 5 | Phone: chips row in the rail on Searching and Plans; "How we pick" visible in the nav | S | F7, F11 |
| 6 | 44 px tap-target pass on phone text links and question buttons | S | Accessibility |

**For this iteration:** take #1–#3. #4 is small and pairs with the PM's brief-fidelity criteria; take it too if the PM's spec flags unsupported words this round.
