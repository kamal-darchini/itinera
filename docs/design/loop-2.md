# Loop 2: review of the loop 1 build, and the phone fixes

_Owner: Product Designer · 2026-11-19 · Loop iteration 2 · Builds on `loop-1-flow.md` (changes #5, #6) and `design-spec.md` (v3 Studio, look unchanged)_

## Summary

- **Method:** `dist/itinera-prototype.html` driven in headless Chrome at 400 px and 1280 px (T1 sample flow, hotel-class menu, More options, Plans, Plan), with every visible control measured. Live T1/T2/T3 results read from the loop 1 run.
- **Loop 1 holds up.** Titles, the order on the Plans page, the "why only N" block, the row order, "See this plan →", the swipe hint only on overflow and T1's 2 taps all match `loop-1-flow.md` §3. No page-wide horizontal scroll at 400 px, no console errors.
- **Hotel class (built without a design).** The chip, menu and select work, but the chip doesn't echo the traveler's word ("luxury"), and "4★ (as listed on StaySite)" takes 3 lines in the phone Stay table. Fixes: D-1 and D-3.
- **Why-this-many block.** It reads well. The Engineer dropped my separate head in favor of the PM's R20 sentence, and I accept that. One copy problem: "10 min closer for up to 30% more" doesn't say 30% more than what (D-2). The swipe hint sits under the 12-row table, so on a phone the clipped second column shows with no hint nearby (D-4).
- **Not built yet from loop 1:** the nav still says "How it works" and is hidden on phones (`.hide`). That is part of #5 below.
- **New finding:** the "Checked bags" switch says Off while the Assumed chip says "1 checked bag each" (D-5).
- **#5 design (§B1):** a 44 px chip row that scrolls sideways in the phone rail on Searching and Plans. "Edit trip" moves up beside "Your trip". The nav shows "How we pick · About" on phones.
- **#6 design (§B2):** every tap target is at least 44 px at ≤ 980 px or on touch screens. That covers "Choose" (29 px today), the logo (19), "See this plan" (33), chips (38), question buttons (40), menu items (40) and the class select (36). It is one CSS block plus 2 markup changes.
- **Soft wish relaxed (§B3, for the PM's likely loop-2 change):** one terra-dot note line in the existing `.notes` slot: "No nonstop flights on this route for your dates; showing flights with 1 stop."
- **Size:** D-1 to D-5 are S. B1 is S, B2 is S, B3 is S (copy plus placement, logic is the PM's and Engineer's).

## A. Review findings (ranked)

**D-1 · Hotel class chip hides the traveler's word** (Check your trip, rail; P1)
- **What's wrong:** T1 says "luxury". The chip reads "Hotel 4★ or more", with an outline and the word "guessed". The user can't see that "luxury" became 4★, which is the R17 brief-fidelity promise.
- **What good looks like:** chip text by source:
  - From a word: **"Luxury: 4★ or more"**, outlined and marked guessed, because 4★ is our reading.
  - From a number ("5-star hotel"): **"5★ or more"**, solid.
  - Set from the menu: "4★ or more".
  - Budget: "Budget stay".
  - Keep the terra pref dot.
- **Menu changes:**
  - Add a non-button head line, "Hotel class" (12 px ash, 8px 12px padding, `role="presentation"`).
  - Rename "Budget stay (no class check)" to "Budget stay · class not checked".
  - When the chip came from a word, the first line under the head reads, in 12 px ash: "We read "luxury" as 4★ or more." It is quoted from the brief and not interactive.

**D-2 · "for up to 30% more" is unclear** (Plans, why-this-many lead; P1)
- **What's wrong:** live T1 will read "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer for up to 30% more." 30% more than what? Closer to where?
- **What good looks like:** name the dollar cap and the place:
  - "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer to Chiado for under $3,415."
  - The cap is the tighter of budget and 1.3× Lowest price, rounded down to $5 and shown as money. For T1 that is 1.3 × $2,627 ≈ $3,415.
  - Same rule for `no_faster` when capped: "no flight is 2 h faster for under $X".
  - `no_comfort` with no budget: "no higher-class or better-rated stay for under $X".
- **Also:** the existing "within your budget" phrase stays as it is.

**D-3 · Hotel class cell wraps to 3 lines on phones** (Plan › Stay table and Plans › Details; P2)
- **What's wrong:** `classText` puts the source in the main text: "4★ (as listed on StaySite)". In the 90-ish px Stay column at 400 px it breaks into 3 lines and pushes the row height up.
- **What good looks like:**
  - Main: **"4★"**. Sub (12 px ash, existing `small` subline): **"as listed on StaySite"**.
  - "Class not listed" stays a single ash line.
  - The honesty label is still visible, only demoted to the subline.

**D-4 · The swipe hint is too far from what it explains** (Plans, phone; P2)
- **What's wrong:** at 400 px the second plan column is cut off at the table top (y≈610), and "Swipe to see both plans →" is at y≈1510, under Details.
- **What good looks like:** move `#cmpHint` to directly **above** the table:
  - right-aligned, 12 px ash, `margin:14px 0 -6px`;
  - same copy and same overflow-only rule.
- **Also:** add a 24 px right-edge fade on `.scroller.lpin` while it can still scroll: a class `.more` toggled by `scrollLeft + clientWidth < scrollWidth - 1`, then `mask-image:linear-gradient(to right,#000 calc(100% - 24px),transparent)`.

**D-5 · "Checked bags" switch contradicts the Assumed chip** (Check your trip › More options; P2)
- **What's wrong:** for a 7-night trip the chip says "1 carry-on + 1 checked bag each" (`parse.js` assumes a checked bag at ≥ 7 nights), but the switch shows **Off**.
- **What good looks like:**
  - The switch shows the effective state: **On**, with the state text "On · assumed for a week or more".
  - Turning it off sets the toggle `{on:false, mark:'set'}`, and the Assumed chip drops "checked bag".
- **Label:** "Checked bag for each traveler".

**D-6 · Loop 1 copy items not built** (nav; P1, folded into B1)
- The nav still reads "How it works" and is hidden under 640 px (`template.html`, `.site nav .hide`). The How page row "Cheapest good" was not re-checked. The Engineer confirms it reads "Lowest price".

**OK as built:**
- The why-this-many block without its own head.
- The counts line and "See what we checked" (44 px area through the `.ul` rule).
- Details sub-head, Hotel class row placed after Stay, Lowest price column in terra.
- "Not used in the search yet" on the boutique trip.
- The More comfort placement rule.
- The duplicate class controls (chip menu plus a select in More options) are fine: the select mirrors the switches list. It only needs 44 px (B2).

## B. Design for changes #5 and #6

### B1. Phone rail chips and nav (#5)

**Rail at ≤ 980 px (Searching, Plans, the no-plan state):**
```
┌ Your trip ─────────────────── Edit trip ┐   13 px ash · 13 px ash link, right
│ From Seattle, a week in Lisbon in late  │   15 px, 2-line clamp (unchanged)
│ february with my wife. Around $4k all…  │
│ [Seattle → Lisbon][Feb 20 – 27 · 7 nig›░│   44 px row, scrolls sideways, fade right
└──────────────────────────────────────────┘
```
- **Markup:** wrap the "Your trip" label and "Edit trip" in `<div class="railhead">`. Desktop keeps today's order: label at top, link at bottom. On desktop `.railhead .edit` is hidden and the existing bottom link stays. On phones the bottom link is hidden and the one in `.railhead` shows. Render the link twice: `<a class="edit ul edit-top">` and `<a class="edit ul edit-bottom">`.
- **CSS ≤ 980 px:**
  - `.railhead{display:flex;justify-content:space-between;align-items:center}`
  - `.rail .heard{display:flex;flex-wrap:nowrap;overflow-x:auto;gap:6px;margin:10px -24px 0;padding:0 24px;min-height:44px;align-items:center;scrollbar-width:none;mask-image:linear-gradient(to right,#000 calc(100% - 24px),transparent)}`
  - `.rail .heard::-webkit-scrollbar{display:none}`
  - `.rail .chip{flex:none;white-space:nowrap}`
  - `.rail .chip.def{display:none}`: the Assumed chip is too long for a row and is still on Check your trip and in How we picked.
  - `.edit-bottom{display:none}`
- **Chips:** same spans as desktop (`chipsHtml(b,false)`), 13 px, padding 6px 11px, about 32 px tall. Guessed chips keep the outline and the "guessed" word. They are not tap targets. The row is a scroll area, so it gets `tabindex="0"` and `aria-label="What we searched for"`.
- **Height budget:** the rail grows from ~134 to ~158 px. Padding changes to `16px 18px 12px` to offset that.
- **Same row on Searching:** this matters most there, because the user sees what is being searched while waiting.

**Nav (all widths):**
- Template: `<a href="#/how">How we pick</a><a href="#/about">About</a>`. Remove `class="hide"`.
- The page title on `#/how` becomes "How we pick plans" if it still says "How it works".
- At 400 px: logo (~96 px) plus nav ("How we pick" ~78 px, gap 16, "About" ~40) fits in 364 px.
- Header ≤ 640 px: `padding:8px 18px`, so the 44 px targets (B2) don't make it taller than today's ~60 px.

### B2. 44 px tap targets (#6, incl. backlog D-13)

**Rule:** applies inside `@media (max-width:980px), (pointer:coarse)`. The desktop mouse look is unchanged. The visual size changes only where noted, and every target keeps ≥ 8 px to its neighbor.

| Control | Today | Change |
|---|---|---|
| Logo `.mark` | 19 px | `min-height:44px` (flex is already centered); looks the same |
| Nav links | ::after 44 | `display:inline-flex;align-items:center;min-height:44px`; drop their ::after |
| "Choose" `.choose` | 29 px | `min-height:44px;padding:0 16px;font-size:13px;margin-top:10px`; fits the 96 px pinned price column (≈ 82 px wide) |
| `.btn.sm` ("See this plan →", "Try this", "Use these dates", "Find plans →", "Save ages") | 33 px | `min-height:44px;padding:0 18px;font-size:14px` |
| Chips on Check your trip (`button.chip`) | 38 px | `min-height:44px;padding:0 15px`; keep `gap:8px` |
| Question buttons `.seg button` | 40 px | `min-height:44px;padding:0 16px`; `.seg` keeps 4 px padding (pill becomes 52 px) |
| Menu items `.pop button` | 40 px | `min-height:44px;padding:0 12px;display:flex;align-items:center` |
| `.pop .other` inputs and buttons, `.q .inline input` | 31–36 px | `min-height:44px` |
| Hotel class `select` | 36 px | `min-height:44px;padding:0 12px` |
| Switch toggle (44×26) | 26 px tall | `.switch button::before{content:"";position:absolute;inset:-9px -4px}`, giving a 44 px hit area; `.switch{min-height:48px}` |
| Text links (`.ul`, `.ext`, `.edit`, summaries, "Stop", "Undo", "See what we checked", "Back to plans", "Swap in…", "More options") | ::after 44 (D-13 rule) | Keep, but widen the rule from ≤ 640 px to the B2 media query; remove `.site nav a` from it (now real 44 px) |
| "Book →" | 47 px | OK |

- **Spacing checks:**
  - On a phone, "Undo" follows " · " on one line. Give it `margin-left:4px` so its ::after doesn't overlap the note text.
  - In the plan header, "Back to plans" sits alone. OK.
- **Acceptance:** the headless measure the Designer used (every visible `a, button, select, summary, input, [role=switch]` at 400 px) reports no target under 44 px, counting ::after or ::before hit areas.

### B3. Note when a soft wish is relaxed (room for the PM's loop-2 change)

T3 ("nonstop if possible") is read today as hard "Nonstop only". It finds 1 flight, every flight fails, and no "Try this" rows are offered. If the PM makes it a soft wish:

- **Check your trip and rail chip:** "Nonstop if possible", read (solid), with the terra pref dot. The hard version stays "Nonstop only". The chip menu: "Nonstop only" · "Nonstop if possible" · "Any number of stops".
- **Searching:** on the Flights row, the existing `.crit` line (terra 13 px): "No nonstop flights; looking at 1 stop."
- **Plans:** one line in the existing `.notes` slot, under the why block and above the table (with 3 plans, directly under the sub). Same markup as the overnight and class fallbacks: `<p class="small"><span class="dotnote"></span>…</p>`.
- **Copy pattern:** "No <wish> <scope>; showing <what instead>." One sentence, no blame, the number when we have it.
  - Nonstop: **"No nonstop flights on this route for your dates; showing flights with 1 stop."**
  - Existing, unchanged: "No daytime flights on this route; showing overnight options." · "No 4★ or higher stay passed our checks near Chiado; showing all hotel classes."
  - Order: flight notes, then stay notes. At most 3 lines.
- **How we picked, rules line:** "Nonstop if possible was relaxed: no nonstop flight on this route for your dates." This is added to `SUSPENDED_TEXT`.
- **Not used:** no banner or color beyond the terra dot. The note is a fact, not a warning.

## Handoff
- Status: done
- Produced: `docs/design/loop-2.md`
- Decisions I made:
  - Accept the Engineer's merge of my "Why only N" head into the PM's R20 sentence: it would repeat itself.
  - Name the dollar cap instead of "30% more" (D-2): a number is clearer than a ratio with no base.
  - The 44 px rule applies at ≤ 980 px or on coarse pointers, so the desktop look is kept.
  - The phone rail hides the long Assumed chip. It is still on Check your trip and in How we picked.
- Decisions I need: none. D-2 changes R20 copy; the PM should confirm the wording.
- Next:
  - **PM:** file these backlog items:
    - D-1 (P1) hotel class chip echoes the word, plus menu head and "We read…" line
    - D-2 (P1) R20 dollar cap and "to <place>"
    - D-6/B1 (P1) phone rail chips plus "How we pick" nav
    - B2 (P1) 44 px pass, closes D-13
    - D-3 (P2) class cell main/sub
    - D-4 (P2) swipe hint above table plus fade
    - D-5 (P2) checked-bags switch state
    - B3 copy for the soft-wish spec
    - **Bug (P1):** T3 is blocked with 0 relaxations offered, so there is no way forward from that screen.
  - **Engineer:** build B1, B2 and D-1 to D-5 after the PM's OK.
