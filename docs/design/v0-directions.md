# Itinera v0 — website directions

_Owner: Product Designer · 2026-11-15 · Status: v3 approved by Kamal for the prototype; the build spec is `docs/design/design-spec.md`_

**Summary**
- **Kamal picked Direction B, The Studio** ("feels more modern"). The current mockup is `docs/design/mockups/v3-studio.html`.
- **New standing rule from Kamal: options are always shown in tables, never as prose.** v3 applies it to the plan comparison, flights, stays, the journey, search progress, "How we picked", the price breakdown and the booking checklist. Prose is kept to one-line notes, such as the "why this one" cell.
- **Tables are the curated plans, never a results list:** at most 3 plan columns, and the flight and stay tables show only parts used by those plans (spec R7, §4).
- **Per-row links (architecture §3.5):** each row has "View on <source>", or "View search on <source>" when the link is a pre-filled search. Each row links only to the source that priced it (D9). Booking stays as one "Book on <provider>" per part (R12).
- **Labels and price wording follow the spec exactly:** Cheapest good / Fastest / Best located; "Seen on <source> 3 h ago — not a quote, may have changed" / "Live check on <source>, 12 min ago". Totals = flights incl. bags + stay incl. taxes; transfers, food and activities are excluded.
- **v3 aligned with spec R14 after approval:** the plan comparison now has one column per plan, the flight table one row per direction, and the accent is `#AC4F2A` for AA contrast. The anniversary line was removed (never invent traveler facts), and so was the saved-URL promise (out of scope).
- **Phones:** two table patterns (stacked rows; horizontal scroll with pinned name and price columns) plus a sticky total + Book bar, described below.

## v3 — The Studio, with tables (current)

**File:** `docs/design/mockups/v3-studio.html`. The five screens are the same as v2-B: home writing sheet, read-back with chips and one question, searching, plans, plan.

**Numbers in the example (illustrative):**

| Plan | Flight | Stay | Total for 2 | Why |
|---|---|---|---|---|
| Cheapest good | United, 1 stop Newark, 7:05 am (17 h 10 m out) | Casa Graça, Graça, 14 min walk | $2,613 | Lowest total; gives up a 4 h 15 m layover and an uphill walk |
| Fastest | Air Canada, 1 stop Toronto, 10:15 am (14 h 05 m out) | Casa Graça | $2,719 | +$106: 4 h 15 m less travel |
| Best located | United, as Cheapest good | Hotel Rua Nova, Chiado, 4 min walk | $3,089 | +$476: 10 min closer |

**Tables by screen:**

| Screen | Table | Columns |
|---|---|---|
| Searching | Progress | Step · Looked at · Passed our checks (the critic's note sits as one terracotta line under its step) |
| Plans | Plan comparison (one column per plan) | Rows: Total for 2 · Per person · Why this one · Flight · Stay · Reviews · Free cancellation · Bags · Warnings · Prices · Open plan |
| Plans | How we picked (collapsed) | Check · Dropped |
| Plan | Journey | Day · Time · What happens (rebuilt when the flight or stay changes) |
| Plan | Flight (one row per direction) | Flight · Depart · Arrive · Stops · Journey · Bags · Source + link · Fare for 2 |
| Plan | Stay | Stay · Area · To <anchor> · Rating + reviews · Room · Cancellation · Source + link · 7 nights incl. taxes |
| Plan | Price breakdown (collapsed), Book checklist | Item · Amount; Part · Order · Book link |

**Change one part:** above the flight table, "Show the Fastest plan's flight" adds that plan's flight as a second row, with the price difference and a Choose button. The stay table does the same with the Best located stay. Choosing one makes it the current row (terracotta edge), updates the total, the journey and the booking list, and leaves the other part unchanged. Each table shows only parts from the curated plans.

**Table styling:** hairline row rules only, no vertical lines or boxes; 18 px row padding; 12 px grey column heads; tabular numbers, with prices right-aligned; a second muted line in a cell for detail (flight numbers, "Fare excl. bags", review count); one accent, used only for the current row and the critic note.

**Phones (≤ 640 px; the scroll pattern starts at ≤ 980 px):**
- **Pattern A, stacked rows:** journey, progress, breakdown and booking. Each row becomes a block with the row title on top and label/value pairs below.
- **Pattern B, horizontal scroll with pinned columns:** plan comparison (row labels pinned), flight and stay. The first column (airline or stay name) is pinned left and the price column pinned right, so name and price are always visible; times, stops, bags, rating, room and cancellation scroll between them. A hint reads "Swipe the table for times, stops and bags →".
- **Sticky bar:** the total and Book stay pinned to the bottom of the plan screen.

**Open questions:** see `docs/design/design-spec.md` §11. The R7 wording and the R11 swap scope are settled (spec R14; the PL's call: tables show only the plans' parts).

## Round 2 (2026-11-15, superseded by v3)

Kamal asked for a clear "describe your trip" area and a calmer, premium look. Round 2 offered **A. The Letter** (linear and editorial: write → confirm → plans → plan; serif type, deep-teal accent; `v2-direction-a.html`) and **B. The Studio** (live chips as you type, your words kept in a left rail beside the results, the plan as a panel; one sans family, terracotta accent; `v2-direction-b.html`). I recommended A; **Kamal chose B** ("feels more modern"). v3 is B with the tables rule. Ideas carried into v3: the read-back brief with you-said / we-guessed / default chips, at most 3 one-tap questions, "no red-eyes" as a preference with an honest note, the R13 "booked separately" label, and the sticky total + Book bar. The v2 files use pre-revision labels and totals that included taxis; v3 replaces them.

---

## Earlier round (2026-11-14, superseded)

Round 1 offered three directions: **A. Side by Side** (guided form + three comparison columns), **B. The Sentence** (fill-in-the-blank sentence + one pick with trades), and **C. The Ledger** (rules, a trade-off dial, a price track and line-item receipts). Kamal's feedback: none had a clear "describe your trip" area, and all three were too busy. The files stay for reference at `docs/design/mockups/direction-a.html`, `direction-b.html` and `direction-c.html`. Some details there are now out of date against the spec, including old bundle wording, "Checked N min ago" for cached prices, and sightseeing days.
