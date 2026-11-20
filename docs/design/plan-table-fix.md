# Plan table fix (P0, Kamal after rev 00017)

**Problem.** The loop-1 reorder (`loop-1-flow.md` §3.4) split the comparison into a "decision" group and a "Details" group. That put the "See this plan →" buttons mid-table and put "Price source" ("Flight: live check, 10 min ago") above the Flight row, so it reads like flight details. Kamal rejects it.

**Fix in one line.** One table, read top to bottom in the order a traveler thinks: what it costs → why → the flight → the stay → what to watch → when we checked prices → open it. No sub-heads, no buttons mid-table.

This replaces §3.4's comparison-table rows. It folds in L4-D5's comparison copy and keeps room for L4-D2. Everything else in §3.4 is unchanged: title, sub, why-few block, notes, swipe hint, fade, totals note, How we picked.

## 1. Rows (exact order)

| # | Row label (`th scope="row"`) | Cell main | Cell sub (12 px ash) | L4-D2 "Same" |
|---|---|---|---|---|
| head | (no label; sr "Compare") | Plan name: **Lowest price** (terra) · Fastest · Best located · More comfort | L4-D2 header line: "Other flight, same stay" / "Same flight, other stay" / "Other flight and stay". None on Lowest price | — |
| 1 | **Total for <n>** | `$1,246` (big, tabular) | `$623 each`; with n = 1 no sub. Lowest price over budget adds a second sub line: "Over your budget by $X" | never |
| 2 | **Why this one** | `whyText` as today | — | never |
| 3 | **Flight** | `United, 1 stop` | `17 h 10 m out · 15 h 40 m back` | "Same flight" / sub `United, 1 stop` |
| 4 | **Bags** | `$70 from the airline` / `$70 estimated` (L4-D9: "Carry-on only, $0 (our estimate)") | — | "Same" |
| 5 | **Stay** | `Hotel name` | `about 4 min walk to Chiado` | "Same stay" / sub = name |
| 6 | **Hotel class** | as today (`classCell`) | as today | "Same" |
| 7 | **Reviews** | `8.6` | `(1,204)` inline ash, as today | "Same" |
| 8 | **Free cancellation** | `Yes, until Feb 20` / `Yes` / `No` | — | "Same" |
| 9 | **Good to know** | warnings joined, or `None` (ash) | — | never |
| 10 | **Prices checked** | `Flight price: seen 3 h ago` | `Stay price: checked live 1 min ago` | never |
| foot | (no label; sr "Open") | **See this plan →** button: primary on Lowest price, ghost on the others | — | — |

Notes:
- **Bags moves up under Flight**, so every flight fact sits together and every stay fact sits together. L4-D2's "Same" cells then form one quiet block per part.
- **Prices checked** is the last fact row, right above the buttons. Each line names whose price it is ("Flight price", "Stay price"), so it can't be read as a flight detail. Cell copy, one form for all types (from `priceLabel().compact`, with the leading "Flight:"/"Stay:" replaced):
  - cached: `Flight price: seen 3 h ago`
  - live quote: `Flight price: checked live 12 min ago`; stale adds ` · may have changed`
  - estimate: `Flight price: our estimate`
  - Stay line: the same with `Stay price:`
  - Sample mode: main `Sample data`, sub `As if: flight seen 3 h ago, stay seen 2 h ago`
- The L4-D5 key line ("Seen: … Checked live: …") stays directly under the table, above the totals note. It sits right below the Prices checked row, which it explains.
- **Buttons go in a `<tfoot>` row** inside the same scroller, so on a phone each button scrolls with its own column. Style is `.btn.sm`, 44 px min height, padding-top 22 px, no bottom rule (the current `tr.acts` style moved to `tfoot tr`).
- With 1 plan, the same rows, one column, one primary button.

## 2. Remove

- The mid-table `tr.acts` row and the `tr.subh` "Details" row (`app.js` 857–858), plus `.cmp tr.subh` CSS (`styles.css` 309–310).
- The **Per person** row. Its value moves to the Total sub line ("$623 each").
- `detailsFrom` in `comparisonTable` and the `split` logic in `renderPlans`.
- The label "Price source" and the strings "live check" / "Simulates:".

## 3. Mock, 3 plans at 1280 px

```
                     Lowest price              Fastest                     Best located
                                               Other flight, same stay     Same flight, other stay
─────────────────────────────────────────────────────────────────────────────────────────────────────
Total for 2          $1,246                    $1,299                      $1,450
                     $623 each                 $650 each                   $725 each
Why this one         Lowest total. Trade-off:  +$53: 4 h 15 m less         +$204: 4 min walk to
                     1 stop, 4 h 15 m in       travel, both ways combined  Chiado instead of 18 min
                     Newark; 18 min by transit                             by transit
Flight               United, 1 stop            TAP Air Portugal, nonstop   Same flight
                     17 h 10 m out · 15 h back 12 h 55 m out · 13 h back   United, 1 stop
Bags                 $70 from the airline      $0 from the airline         Same
Stay                 Casa da Graça             Same stay                   Hotel do Chiado
                     about 18 min by transit   Casa da Graça               about 4 min walk to Chiado
Hotel class          3★                        Same                        4★
Reviews              8.4 (1,204)               Same                        9.1 (862)
Free cancellation    Yes, until Feb 20         Same                        No
Good to know         Overnight flight          None                        Overnight flight
Prices checked       Flight price: seen 3 h    Flight price: checked live  Flight price: seen 3 h
                     ago                       12 min ago                  ago
                     Stay price: checked live  Stay price: checked live    Stay price: seen 2 h ago
                     1 min ago                 1 min ago
                     [ See this plan → ]       ( See this plan → )         ( See this plan → )

Seen: a price saved from the site, not a quote; it may have changed. Checked live: we asked
the site during this search. Confirm the final price on the site.
<totals note>
```
(`[ ]` primary, `( )` ghost. "Same…" cells are ash; everything else ink.)

## 4. Mock, phone (400 px)

Label column 104 px pinned; plan columns 190 px; swipe hint above, right fade while more columns remain.

```
Swipe to see all three plans →
┌──────────┬────────────────────┬──────────
│          │ Lowest price       │ Fastest
│          │                    │ Other flight,
│          │                    │ same stay
├──────────┼────────────────────┼──────────
│ Total    │ $1,246             │ $1,299
│ for 2    │ $623 each          │ $650 each
│ Why this │ Lowest total.      │ +$53: 4 h 15
│ one      │ Trade-off: 1 stop… │ m less travel…
│ Flight   │ United, 1 stop     │ TAP Air Port…
│          │ 17 h 10 m out ·    │ 12 h 55 m out
│ Bags     │ $70 from the       │ $0 from the
│          │ airline            │ airline
│ Stay     │ Casa da Graça      │ Same stay
│ Hotel    │ 3★                 │ Same
│ class    │                    │
│ Reviews  │ 8.4 (1,204)        │ Same
│ Free     │ Yes, until Feb 20  │ Same
│ cancel…  │                    │
│ Good to  │ Overnight flight   │ None
│ know     │                    │
│ Prices   │ Flight price: seen │ Flight price:
│ checked  │ 3 h ago            │ checked live…
│          │ Stay price: …      │ Stay price: …
│          │ [See this plan →]  │ (See this pl…
└──────────┴────────────────────┴──────────
```
Total and Why still show without scrolling down; the button is at the foot of each column, where the reader finishes that plan.

## 5. Plan detail: Flight and Stay tables

Checked `flightTable`/`stayTable` and their HTML. Columns are each one kind of fact. Two small fixes for the same confusion:

- **Flight table, Flight cell sub:** the direction is last ("TP 202 · UA 65 · Out"). Lead with it: **"Out · TP 202 · UA 65"** / **"Back · UA 64"** (`flightBody` `numbers`).
- **Both tables, "Source" column header → "Price checked"**, so the Plans and Plan pages use the same word and the column can't read as "where the flight comes from". Cell content stays as L4-D5 said ("Seen on FareSite 3 h ago / Not a quote, may have changed", "Checked live on X, 12 min ago", plus "View on X").
- No change to column order: Price checked stays next to the price it describes, and the price column stays pinned right with Choose.

## 6. Files and accept

- `present.js` `comparisonTable`: new row order (`total, why, flight, bags, stay, class, reviews, cancel, warnings, prices`), Total sub "$X each", prices row label and copy, drop `per_person` and `detailsFrom`. `flightBody` `numbers` order.
- `app.js` `renderPlans`: no split; rows in `<tbody>`, buttons in `<tfoot>`. `cmpCell`: drop `per_person`; Total renders sub lines. Plan page "Source" headers → "Price checked".
- `styles.css`: `tr.acts` rule → `.cmp tfoot td/th`; remove `tr.subh`.
- Tests: update `tests/presentation.test.js` 192–198 (row ids, no `detailsFrom`, label "Prices checked", per-person in Total sub) and `tests/loop1.test.js` 268 (still "Sample data").
- **Accept:**
  - Row ids are exactly `total, why, flight, bags, stay, class, reviews, cancel, warnings, prices`; the only buttons in the table are in `tfoot`.
  - No cell outside the Prices checked row starts with "Flight price" or "Stay price"; no label "Price source" or "Details" in the page.
  - At 400 px and 1280 px, every "See this plan →" is ≥ 44 px tall and sits under its own column; no page-wide horizontal scroll.
  - T2 sample: Prices checked shows "Sample data" / "As if: …"; L4-D2 "Same" cells (when built) land in rows 3–8 only.

## Handoff
- Status: done
- Produced: `docs/design/plan-table-fix.md`
- Decisions I made:
  - One reading order with no group sub-heads; buttons move to a `tfoot` row under each column. This replaces loop-1 §3.4's two groups.
  - Price source becomes the last fact row, "Prices checked", with "Flight price:" / "Stay price:" lines. It stays visible and sits next to the key line that explains it. L4-D5's comparison copy is folded in here.
  - Per person joins the Total as a sub line; Bags moves under Flight so flight facts and stay facts each sit together, which also groups L4-D2's "Same" cells.
  - Plan page: "Source" → "Price checked"; direction leads the flight-number line.
- Decisions I need: none. Engineer B's L4-D2 work needs only the new row order. Its "Same" rule is unchanged, and Per person is gone from the never-collapsed list.
