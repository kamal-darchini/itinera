# Loops 4 and 5: easier to trust, easier to choose

_Owner: Product Designer · 2026-11-19 · For iterations 4 and 5 (decision #47 pipeline) · Builds on `design-spec.md` (v3 Studio, look unchanged), `loop-1-flow.md`, `loop-2.md`. New IDs use the L4-D<n> form (decision #45)._

## Summary

- **Method:** `dist/itinera-prototype.html` (built 2026-11-19 21:45, includes most of loop 2) driven in headless Chrome at 400 px and 1280 px: T2-style sample trip (3 plans), plan detail for Lowest price and Fastest with the Book panel open, and a no-plan trip ("Boston to Osaka … nonstop only, free cancellation"). Code read: `src/ui/app.js`, `src/curation/present.js`, `src/curation/labels.js`, `src/ui/styles.css`, `lib/geo.ts`.
- **Bug found (L4-D1, fix first):** at 400 px the no-plan page is 664 px wide. The loop-2 chip row (B1) stretches the grid column, so the whole page scrolls sideways. One CSS line fixes it.
- **Comparing plans is harder than it needs to be (L4-D2):** Fastest and Best located often share a part with Lowest price, but every cell repeats the full value. A first-time traveler has to read 9 rows × 3 columns to find the 1–2 things that actually differ.
- **"Book" doesn't say what happens (L4-D3):** the panel lists "Book on FareSite" next to "Search on StaySite" with no prices, no dates and no hint about what to pick on a search page.
- **No plan = nothing to look at (L4-D4, backlog P1):** the engine already returns every flight with its failed checks, but the screen shows only the blocker sentence and a "Try this" table.
- **Price-source labels speak our language (L4-D5):** "Simulates: flight seen 3 h ago" and "seen" vs "live check" are never explained on the Plans page.
- **Honesty gaps:** walk and transit times are our map estimate but read as facts (L4-D7). "$0 estimated" bags sits beside the warning "Fare excl. bags" (L4-D9). The stay is 1 night shorter than the trip chip with no explanation (L4-D6).
- **Designed in full below:** L4-D1 to L4-D5. L4-D6 to L4-D13 have exact copy and are all S.
- **Sizes:** M: L4-D3, L4-D4, L4-D12. Everything else is S.
- **Suggested split:** loop 4 = L4-D1, L4-D2, L4-D4, L4-D5 (the compare-and-trust set). Loop 5 = L4-D3, L4-D6, L4-D7, L4-D8 (the decide-and-book set). L4-D9 to L4-D13 are fillers for either loop.

## Findings (ranked)

| ID | Finding | Screen | Size | Pri | Files |
|---|---|---|---|---|---|
| L4-D1 | **Bug:** at ≤ 980 px a rail with 4+ chips makes the page wider than the screen (664 px at 400 px). The cause is `.studio{grid-template-columns:1fr}`: a `1fr` track has `min-width:auto`, so the nowrap chip row grows it. The T1 Plans page likely does the same (5+ chips) | Searching, Plans, no-plan | S | P1 | `src/ui/styles.css` |
| L4-D2 | Plans that share a part repeat it in full; nothing says what differs | Plans | S | P1 | `present.js`, `app.js`, `styles.css`, tests |
| L4-D3 | The Book panel doesn't say what happens: "Book on" vs "Search on" are unexplained, with no price, dates or what to pick per part | Plan › Book | M | P1 | `present.js`, `app.js`, `styles.css`, tests |
| L4-D4 | No plan: show the flights that passed (or came closest), with price, source and link (backlog P1 "show passing flights when no plan") | No-plan | M | P1 | `present.js`, `engine.js` (export `failName`), `app.js`, `styles.css`, tests |
| L4-D5 | Price-source row: plain words, one form for all three types, and a key line that says what "seen" means | Plans | S | P1 | `labels.js`, `present.js`, `app.js`, tests |
| L4-D6 | The trip chip says "3 nights" but the plan says "2 nights in Graça, Feb 25 – 27" (the stay starts on the landing day, AC32), and nothing on Plans explains it | Plans, Plan | S | P2 | `present.js`, `app.js` |
| L4-D7 | "4 min walk to Chiado" is our straight-line estimate (`lib/geo.ts`: × 1.3 at 4.8 km/h) but reads as a measured fact | Plans, Plan, How we pick | S | P1 (honesty) | `present.js`, `app.js` (journey, How page) |
| L4-D8 | Plan detail never repeats why this plan exists or what it gives up; that context is lost once the user taps "See this plan" | Plan | S | P2 | `app.js` |
| L4-D9 | Bags "$0 estimated" while Good to know says "Fare excl. bags": a contradiction for a carry-on-only trip | Plans, Plan | S | P2 (PM rule) | `present.js` |
| L4-D10 | The fare cell repeats itself: "$806" with the subline "Fare $806" when bags are $0 | Plan › Flight | S | P2 | `present.js` |
| L4-D11 | Journey says "Free days near Chiado" for a single day | Plan › Journey | S | P2 | `src/curation/present.js` (`journeyRows`) |
| L4-D12 | On a phone the Flight table shows Flight, Depart and part of Arrive. Stops and Journey (the reason Fastest exists) are 2 swipes away | Plan › Flight | M | P2 | `app.js`, `present.js`, `styles.css` |
| L4-D13 | Searching: a step that ends with 0 passed just shows "0", and the user doesn't know a fix is coming | Searching | S | P2 | `app.js` |

## Designs for the top items

### L4-D1 · Phone grid track (bug, S)
- In `@media (max-width:980px)`: `.studio{grid-template-columns:minmax(0,1fr)}` and `.rail,.stage{min-width:0}`.
- **Accept:** at 400 px, `document.documentElement.scrollWidth === 400` on Searching, Plans and the no-plan page for T1 and for a 5-chip trip ("Boston to Osaka, April 10 to April 20 2027, 2 adults, nonstop only, free cancellation"). The chip row still scrolls sideways inside the rail.

### L4-D2 · Show what differs (S)

**Idea:** the Lowest price column is the base. Every other column says in its header what it changes, and any Details cell that equals the base is quiet.

**1. Column header sub-line** (all widths), under the plan name in `thead th.pc`:
- Copy by comparing ids with `plans[0]`:
  - flight differs, stay same: **"Other flight, same stay"**
  - flight same, stay differs: **"Same flight, other stay"**
  - both differ: **"Other flight and stay"**
  - Lowest price column: no sub-line.
- Style: `<small>` block, 12 px, `var(--ash)`, weight 400, `margin-top:2px`, wraps to 2 lines at most (column ≈ 150 px at 400 px).

```
              Lowest price      Fastest                 Best located
                                Other flight,           Same flight,
                                same stay               other stay
Total for 1   $949              $1,012                  $1,121
```

**2. "Same" cells in Details** (columns 2–3 only):
- Flight row: when `p.flight.id === plans[0].flight.id`, main **"Same flight"** (ash), sub = `${airline}, ${stops}` (12 px ash, as today).
- Stay row: when `p.stay.id === plans[0].stay.id`, main **"Same stay"** (ash), sub = the stay name.
- Rows that follow the part:
  - Hotel class, Reviews, Free cancellation follow the stay.
  - Bags follows the flight.
  - When that part is the same, the cell shows **"Same"** in ash with `<span class="sr"> as Lowest price</span>`.
- Never collapsed: Total, Why this one, Price source, Per person, Good to know. Those are always compared in full.
- Differing cells stay as today (ink). No color, no badge: the contrast between ash and ink does the work, which keeps to v3 Studio's restraint.

**3. "Why this one" for Fastest:** "+$63: 4 h 15 m less travel" → **"+$63: 4 h 15 m less travel, both ways combined"**. The saving is out plus back (`saving_min`), and travelers read it as one way.

- **View model:** `comparisonTable` adds `columns[i].sub` and `cells[i].same: true`. `cmpCell` renders `same` as `class="ash"`.
- **Accept:**
  - T2 sample: Fastest's header reads "Other flight, same stay". Its Stay, Hotel class, Reviews and Free cancellation cells read "Same…".
  - Best located's header reads "Same flight, other stay". Its Flight and Bags cells read "Same…".
  - Screen readers hear "Same as Lowest price".

### L4-D3 · Book says what happens (M)

The "Book →" button keeps its label and place. The panel it opens is redesigned. The panel is a table (decision #15): one row per part, in booking order.

```
You book two parts on two sites: the flight first, then the stay.
Itinera doesn't take payment or hold a price.

Step        What                          We saw                 Link
1 · Flight  United · UA 1288, UA 64       $743 for 1             Book on FareSite ↗
            Out Wed Feb 24 · back Sat 27  Seen 3 h ago · may     Opens this flight
                                          have changed
2 · Stay    Miradouro Suites              $206 · 2 nights        Search on StaySite ↗
            Feb 25 – 27 · Double room     Seen 2 h ago · may     Opens a search for your
                                          have changed           dates; look for Miradouro Suites

Prices on each site can differ from what we saw. Check the flight first; if its
price changed a lot, search again here before you book the stay.
```

**Copy, exactly:**
- **Lead** (14 px ink, `margin:4px 0 12px`): "You book two parts on two sites: the flight first, then the stay. Itinera doesn't take payment or hold a price."
- **Step:** "1 · Flight" / "2 · Stay" (strong).
- **What:**
  - Flight: main `${airline} · ${flight numbers of the outbound, comma-joined}`. Sub: `Out ${fmtDay(out)} · back ${fmtDay(back)}` (one-way: just "Out …").
  - Stay: main is the stay name. Sub: `${fmtDateRange(check_in, check_out)} · ${room.type}`.
- **We saw:**
  - Flight: main `${fmtMoney(flight.total)} for ${n}`. Stay: main `${fmtMoney(stay.total)} · ${nights} nights`.
  - Sub by price type:
    - cached: "Seen ${age} ago · may have changed"
    - live quote: "Checked live ${age} ago" (add " · may have changed" when `may_have_changed`)
    - estimate: "Our estimate, not a live price"
  - Flight with estimated bags > $0: add a second sub-line "Includes about ${bags} for bags, paid to the airline".
- **Link:**
  - `is_search:false`: "Book on ${source} ↗", sub "Opens this flight" / "Opens this stay".
  - `is_search:true` on a flight: "Search on ${source} ↗", sub "Opens a search for your dates; look for ${first flight no} at ${dep time}".
  - `is_search:true` on a stay: "Search on ${source} ↗", sub "Opens a search for your dates; look for ${stay name}".
  - No link (test mode): unchanged, "No booking link (test mode)".
- **Note** (12 px ash, replaces `BOOK_NOTE` in the panel): "Prices on each site can differ from what we saw. Check the flight first; if its price changed a lot, search again here before you book the stay." Sample suffix unchanged.

**Layout and sizes:**
- Desktop: 4 columns, `.book .tbl td{padding:12px 18px 12px 0}` as today. The Link column is right-aligned and sub-lines are 12 px ash.
- Phone ≤ 640 px: the existing `stack` pattern, so each row becomes a block with `data-l` labels "What", "We saw", "Link". Step is the row head.
- `.book.open{max-height:640px;overflow:auto}`, because the new content is about 460 px at 400 px wide.
- Link targets keep the B2 `.ext::after` 44 px hit area. Links stay 8 px or more apart, since there is one per row.

**Honesty:** the "Book on" word appears only on a live quote with an item page. That is already the rule in `bookLink`, and the panel now explains it instead of hiding it.
- **Accept:** for T2 Fastest, the panel shows both prices, the age sub-lines and "Opens a search for your dates; look for Miradouro Suites". At 400 px nothing is clipped, and every link has a 44 px target.

### L4-D4 · No plan: show what we did find (M)

**Where:** on the no-plan page, after the "Try this" table (or the R23 dead-end line), before "How we picked these". `margin-top:40px`, max-width 720 px. "Try this" stays the main action. This section is supporting information.

**Variant A: stays blocked, some flights passed** (`blocking.kind==='stay'`, flights with `failures.length===0`):
- **Head** (h3, 20 px, the `.sect-h h4` scale): **"Flights that passed"**
- **Sub** (14 px ash): **"These flights passed every check. No place to stay did, so they aren't a plan yet."**

**Variant B: flights blocked** (`blocking.kind==='flight'`):
- **Head:** **"Closest flights"**
- **Sub:** **"No flight passed every check. These came closest; each row says what it misses."**

**Table** (`tbl stack`, the same phone pattern as the "Try this" table). Rows are sorted cheapest first (A) or by fewest failures then cheapest (B). At most 3.

| Flight | Out | Back | Misses *(B only)* | Fare for N | Link |
|---|---|---|---|---|---|
| **United · 1 stop** / `UA 1288 · UA 64` | **Wed Feb 24, 7:05 am** / lands Thu 8:15 am · 17 h 10 m | **Sat Feb 27, 10:40 am** / lands 7:50 pm · 17 h 10 m | Nonstop only · Connection over 3 h | **$1,486** / Seen on FareSite 3 h ago | View on FareSite ↗ |

- **Cells:**
  - Main lines 15 px ink. Sub-lines 12 px ash.
  - Fare sub is the price label (`priceLabel(...).compact` after L4-D5). Sample mode: "Sample data".
  - "Misses" lists the failed check names via `failName(id, config, brief)` (export it from `engine.js`), joined by " · ", plain ink with no color, the same as the dead-end line.
  - Link: `viewLink(offer)` ("View on …" or "View search on …"), never "Book".
- **Footer line** (12 px ash), only when more passed: **"Cheapest 3 of 12 shown."** (A) or **"Closest 3 of 12 shown."** (B).
- **Hidden** when there are no flights at all (`counts.flights.looked === 0`).
- **Phone (400 px):** each row stacks as label/value pairs.
  - Row head: "United · 1 stop".
  - Pairs: Out, Back, Misses, Fare for 2, Link.
  - About 220 px a row, so 3 rows fit in about 1.5 screens.
  - The link's hit area is 44 px through the existing `.ext::after` rule.

**Live T3 check (design intent):** the single BOS→KIX flight appears under "Closest flights" with "Misses: Risky connection · Leaves or lands at night". The traveler can judge it next to the pair row "Allow connections up to 6 h and flights at any hour".

- **View model:** `nearFlightsTable(result, ctx)` in `present.js` returns `{ variant, head, sub, rows:[{flight, out, back, misses, fare, link}], more }`. `app.js` renders it in the no-plan branch of `renderPlans`.
- **Accept:**
  - The Osaka "nonstop only" sample shows "Closest flights" with 3 rows, each with "Misses: Nonstop only".
  - A stays-blocked case shows "Flights that passed".
  - No "Book" word appears. The page width is 400 at 400 px.
- **Later, not in scope:** the mirror "Stays that passed" when flights block. That needs a stay window without a flight, which is a PM question.

### L4-D5 · Price labels in plain words (S)

**Comparison row** `prices`:
- Label "Price source" → **"Prices checked"**.
- Cell main = flight, sub = stay, one form for every type (`priceLabel().compact`):
  - cached: **"Flight: seen 3 h ago"**
  - live quote: **"Flight: checked live 12 min ago"** (stale: add " · may have changed")
  - estimate: **"Flight: our estimate"**
  - (Stay the same, starting "Stay:")
- **Sample mode:** main "Sample data", sub **"As if: flight seen 3 h ago, stay seen 2 h ago"** (replaces "Simulates: …").

**Key line**, directly under the comparison table, above the totals note. It uses the `.fine` style (12 px ash), shown only when a cached or live label is on the page:
- **"Seen: a price saved from the site, not a quote; it may have changed. Checked live: we asked the site during this search. Confirm the final price on the site."**
- If only one type is present, show only its sentence plus the last one.

**Plan detail source cells:** unchanged ("Seen on FareSite 3 h ago / Not a quote, may have changed"), except "Live check on X" → **"Checked live on X, 12 min ago"** so the words match the Plans page.

- **Files:** `labels.js` (`compact` and `main` for live), `present.js` (`shortFreshness`, prices row), `app.js` (key line), tests for AC labels and `bannedWords` (none of the new words is banned; "checked live" is not "live price").
- **Accept:** the T2 sample Plans page shows "As if: …". A live T1 run shows "Flight: seen … / Stay: …" and the key line. No label says "available" or "live price" on a cached offer.

## Exact copy for the S items

- **L4-D6 Stay shorter than the trip:**
  - One `.notes` dotnote line on Plans, after the other notes, when `plan.stay.nights < brief.dates.nights` for the Lowest price plan: **"You land on Thu Feb 25, so the stay is 2 nights (Feb 25 – 27)."**
  - Plan meta line: "1 adult · 2 nights in Graça, Feb 25 – 27" stays as it is. The note explains it.
- **L4-D7 Walk times are estimates:**
  - Comparison Stay sub: **"about 4 min walk to Chiado"** / **"about 18 min by transit to Chiado"**.
  - Plan Stay table "To Chiado" sub: **"our estimate"** (joined with the terrain note: "our estimate · steep climb").
  - Journey: "Free day near Chiado, about 18 min by transit, steep climb."
  - How we pick, new row "Time to your place": **"Our estimate from the map: straight-line distance × 1.3 at walking pace (4.8 km/h); transit adds 8 min for the walk to the stop and the wait. Not from the hotel."**
- **L4-D8 Why, on the plan:**
  - Under the R13 pill, 14 px ash, `margin-top:14px`: `whyText(plan, brief, airports)`. Example: "Lowest total. Trade-off: 1 stop, 4 h 15 m in Newark; about 18 min by transit to Chiado."
  - After a swap ("Your plan") the line is hidden, because it no longer applies.
- **L4-D9 Bags at $0:**
  - When `bags.status==='estimated' && bags.total===0` (carry-on only):
    - The Bags cell reads **"Carry-on only, $0 (our estimate)"**.
    - "Fare excl. bags" is **not** added to Good to know.
  - PM: confirm that a $0 estimate means no checked bag was assumed.
- **L4-D10 Fare cell:** hide the "Fare $X" sub-line when it equals the main amount.
- **L4-D11:** "Free days near …" becomes "Free day near …" when there is one free day.
- **L4-D12 Phone flight summary** (M):
  - At ≤ 640 px, above the Flight table, one line per direction, 13 px:
    - **"Out · Wed Feb 24 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m"**
    - Back: same pattern.
  - The table stays (decision #15) for alternatives and Choose.
  - The hint becomes "Swipe the table to compare flights →" and shows only when alternatives are open.
- **L4-D13 Searching zero:** when a step finishes with `passed === 0`, the row gets the terra `.crit` line **"None passed. Next we'll show changes that would work."**

## Checks against the bar

- **400 px and 44 px:**
  - Every new control is a `.btn.sm`, an `.ext` link or a `.ul` link, all already covered by the B2 rule.
  - New tables use `stack` on phones.
  - L4-D1 removes the only page-wide overflow found.
- **Honesty labels visible:**
  - Each new price shows its age and type (L4-D3, L4-D4).
  - Estimates say "our estimate" (L4-D7, L4-D9).
  - "Book" appears only on a live item link.
- **v3 Studio:** no new colors, cards or badges. Ash vs ink and the terra dot only.
- **Tables stay tables:** the Book panel, near flights and comparison are all tables. The L4-D12 summary is a caption-like line above a kept table.
- **Not verified here:** the live-data screens. The headless pass used sample data; T1 was not run, because the demo typing raced my script, and T2/no-plan were enough to see the patterns.

## Handoff
- Status: done
- Produced: `docs/design/loops-4-5.md`
- Decisions I made:
  - The Lowest price column is the base for "Same" cells and header sub-lines (L4-D2). It is always first, and every other plan's "why" is already phrased against it.
  - "Book →" keeps its label. The panel explains instead, so the main button's look and place don't change.
  - The no-plan section uses "View on", never "Book". A flight without a stay isn't a plan (R13 promise).
  - "Live check" becomes "checked live" everywhere so the Plans and Plan pages use one vocabulary.
- Decisions I need:
  - (PM) L4-D9: does a $0 estimated bag total mean carry-on only? My recommendation: yes, and say so.
  - (PM) L4-D4 later: a "Stays that passed" mirror when flights block. My recommendation: not now.
- Next:
  - **PM:** file these backlog items:
    - **L4-D1** (P1 bug, S): phone grid track; page 664 px wide at 400 px on the no-plan page; one CSS line. Could go into the current loop-2 fix pass.
    - **L4-D2** (P1, S): "what differs": header sub-lines, "Same" cells, "both ways combined".
    - **L4-D4** (P1, M): no-plan "Flights that passed" / "Closest flights" table. Closes the workplan P1 "show passing flights when no plan".
    - **L4-D5** (P1, S): price labels "seen / checked live / our estimate" plus the key line.
    - **L4-D7** (P1 honesty, S): walk/transit times marked as our estimate, plus a How we pick row.
    - **L4-D3** (P1, M): Book panel with step, what, we saw, link hint and lead/note copy.
    - **L4-D6** (P2, S): stay-shorter-than-trip note.
    - **L4-D8** (P2, S): why line on the plan page.
    - **L4-D9** (P2, S, needs the PM rule): $0 bags.
    - **L4-D10** (P2, S): fare cell repeat.
    - **L4-D11** (P2, S): "Free day" singular.
    - **L4-D12** (P2, M): phone flight summary line.
    - **L4-D13** (P2, S): Searching zero-pass line.
    - Suggested: loop 4 = D1, D2, D4, D5, D7; loop 5 = D3, D6, D8, plus fillers.
  - **Engineer:** after the PM's ACs, build them. View-model changes go in `present.js` and `labels.js` with unit tests. Renderers go in `app.js`, styles in `styles.css`. Export `failName` from `engine.js` for L4-D4.
