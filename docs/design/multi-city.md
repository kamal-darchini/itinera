# Multi-city: final copy (loop 7) and the 2-city screens (loop 8)

_Owner: Product Designer · 2026-11-19 · Decision #52 (always ask about the between-city transport), #54 (phase 1 behind `ITINERA_MULTI_CITY`), #15 (tables), #51 and `plan-table-fix.md` (row order) · Spec `plan-a-trip.md` R46–R52, proposal `multi-city-proposal.md`. Look unchanged (v3 Studio): no new colors, cards or badges. IDs: L8-D<n>._

## Summary
- **The between question** asks how, not whether, with "Add a flight" first: "How will you get from Lisbon to Porto?" + "Add a flight" · "Train or bus" · "I'll arrange it" / "We'll arrange it". It has a helper line ("We don't search trains or buses yet") and no default (Kamal, #52).
- **The no-transport note** names the day and says the plan has nothing for it. **One-way pricing note:** "Priced as 3 one-way flights. One ticket for the whole trip can cost less; we didn't search for one."
- **Check your trip:** one route chip, one chip per city (nights and dates), one between chip. The nights split and between questions follow the loop-1 rules (the last one starts the search).
- **Searching:** one row per part, in trip order (flight, stay, flight, stay, flight home). A part we don't search still gets a row that says so, so nothing disappears.
- **Plans:** still one table (`plan-table-fix.md` order). It has 13 rows: Total · Why · Flight to Lisbon · Flight to Porto · Flight home · Bags · Stay in Lisbon · Stay in Porto · Hotel class · Reviews · Free cancellation · Good to know · Prices checked. Buttons stay in `tfoot`.
- **Per-city facts** (class, reviews, cancellation) are two lines in one cell, each led by the city, so we don't need 6 more rows. Flights and stays each keep their own block, as in the single-city table.
- **Plan page:** one Flights table and one Stays table with a row group per part, a Journey that includes the change day, and a price breakdown per part.
- **Book panel:** 4 or 5 numbered rows. All flights come first, then the stays in trip order. A part you arrange yourself is named under the table, never silently left out.
- **400 px:** the same patterns (pinned 104 px label column, `stack` tables, 44 px targets). No new component.
- **Phase 2 shows Lowest price only.** Every layout here takes the L9 columns (Fastest and others) without change.
- **For the PM:** the code says `train` and the spec says `ground`. The copy works with either; pick one name (I recommend the spec's `ground`, since it covers bus).

---

## A. Loop 7 copy (final)

### A1. The between question (R47, decision #52)
Shown only when the text doesn't say how. It is never pre-selected, and Find plans stays hidden until it is answered.

- **Question:** `How will you get from Lisbon to Porto?`
- **Helper line** (13 px ash, under the question): `We can add a flight to the plan. We don't search trains or buses yet.`
- **Answers** (`.btn.sm`, in this order; the first is the primary look only by position, all are equal weight):

| Value | Label (1 traveler) | Label (2+ travelers) |
|---|---|---|
| `flight` | `Add a flight` | `Add a flight` |
| `ground` (code: `train`) | `Train or bus` | `Train or bus` |
| `self` | `I'll arrange it` | `We'll arrange it` |

- When it is the last open question, each label gets a trailing ` →` and the line above reads `Pick one and we'll start the search.` (loop-1 §3.2).
- **Why "How", not "Include…?":** a yes/no hides the train case. The traveler who means "train" would answer "no" and lose the note that we don't search trains. Kamal's rule is still met: nothing is assumed, and adding the flight is the first choice.

**The chip after it is answered** (solid when read from the text, outline when tapped here; tap reopens the three answers):
- `Lisbon → Porto: flight`
- `Lisbon → Porto: train or bus (not searched)`
- `Lisbon → Porto: you arrange it`

### A2. "You get there on your own" note (R47)
A plans note (`.notes` dotnote line), and the same line on the Plan page under the meta line.

- `self`: `You get from Lisbon to Porto on Sun Mar 7 on your own. This plan has no transport that day.`
- `ground`: `You take a train or bus from Lisbon to Porto on Sun Mar 7. We don't search those yet, so this plan has no transport that day.`
- The date is the change day (`fmtDay`). The wish is never dropped.

### A3. One-way pricing note (R50)
Shown on every 2-city plan: once in the Plans notes (not in each Good to know cell) and once on the Plan page.

- With a flight between the cities: `Priced as 3 one-way flights. One ticket for the whole trip can cost less; we didn't search for one.`
- Without one: `Priced as 2 one-way flights. One ticket for the whole trip can cost less; we didn't search for one.`
- This replaces the PM draft ("…a round trip or a multi-city ticket…"). The traveler doesn't need two fare terms, and "one ticket for the whole trip" covers both.

### A4. Other loop 7 strings, confirmed or reworded
| Where | String |
|---|---|
| Nights question (R46) | `How many nights in Lisbon and in Porto?` Answers: `4 in Lisbon, 3 in Porto` (up to 4, the even split first, as `splitOptions`) |
| Why-only-one block, R20 line for 2 cities | `Fastest, Best located and More comfort aren't built for two-city trips yet.` (replaces "Only 1 plan: other plan types … come later"; the block head already says "Why only one plan") |
| Why-only-one count line, 2 cities | `Flights that passed: 9 of 24 to Lisbon, 4 of 6 to Porto, 11 of 22 home. Stays: 14 of 80 in Lisbon, 9 of 41 in Porto.` |
| 3+ cities (R48) | `Up to 2 cities for now. Plan two of them here, or plan each part as its own trip.` |
| Ending elsewhere / one way (R48) | `Two-city trips start and end at home for now.` |
| R51 blocking (confirmed) | `Nonstop only ruled out every flight from Lisbon to Porto.` · `No stay in Porto passed our checks.` |
| Soft fallback per part (confirmed) | `No nonstop flights from Lisbon to Porto for your dates; showing flights with 1 stop.` |

---

## B. Loop 8 design

Example used throughout: "From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3–10 2027, me and my wife." Wed Mar 3 out (lands Thu Mar 4), change day Sun Mar 7, home Wed Mar 10.

### B1. Check your trip (L8-D1)
**Chips, in this order** (replaces today's single route chip "Seattle → Lisbon 4 → Porto 3"):

| Chip id | Text | Notes |
|---|---|---|
| `route` | `Seattle → Lisbon → Porto → Seattle` | Order is the text's order |
| `city:0` | `Lisbon · 4 nights, Mar 3 – 7` | Before dates are known: `Lisbon · 4 nights`. Nights unknown: `Lisbon · ? nights` (outline) |
| `city:1` | `Porto · 3 nights, Mar 7 – 10` | Same rules |
| `between` | see A1 | Hidden until known (the question shows instead) |
| `dates` | `Mar 3 – 10 · 7 nights` | As today |
| `anchor:0`, `anchor:1` | `Near Chiado (Lisbon)` · `Near Ribeira (Porto)` | `Walk to …` when walkable is on |
| the rest | as today | Travelers, budget, toggles, defaults |

- Tapping a city chip opens the nights split (the same answers as the question). Tapping `between` reopens A1.
- Chip help line unchanged: `Tap anything to change it. An outline means it's our guess.`
- **Questions:** where → when → who → nights split → between (R2: at most 3 shown; split and between are last because they need the cities and dates). Title count as today: `Two things to check.`
- **400 px:** the chips are one sideways-scrolling row (loop-2 B1). The city chips stay next to each other because they keep their order.

```
1280 px
Two things to check.
"From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3–10, me and my wife"
[Seattle → Lisbon → Porto → Seattle] [Lisbon · 4 nights, Mar 3 – 7] [Porto · ? nights]
[Mar 3 – 10 · 7 nights] [2 adults] [Near Chiado (Lisbon)] [Near Ribeira (Porto)]
Tap anything to change it. An outline means it's our guess.

How many nights in Lisbon and in Porto?
( 4 in Lisbon, 3 in Porto )  ( 3 in Lisbon, 4 in Porto )  ( 5 in Lisbon, 2 in Porto )

How will you get from Lisbon to Porto?
We can add a flight to the plan. We don't search trains or buses yet.
Pick one and we'll start the search.
( Add a flight → )  ( Train or bus → )  ( We'll arrange it → )
```
(In the example, "4 nights in Lisbon then 3" gives the split, so only the between question would show. The mock shows both for layout.)

### B2. Searching (L8-D2)
- **Title:** `Finding plans for your Lisbon and Porto week.` (`tripLengthWord`; 7 nights = "week").
- **Sub:** `About a minute or two: we search each flight and each city. Next: a plan to check.` Sample: `Sample data, so this takes a few seconds.`
- **Rows, in trip order** (columns unchanged: Step · Checked · Passed). The Step cell has a 12 px ash sub-line:

| Step | Sub-line |
|---|---|
| `Read your trip` | as today |
| `Flight to Lisbon` | `Seattle → Lisbon · Wed Mar 3` |
| `Places to stay in Lisbon` | `Near Chiado · Mar 4 – 7` (window from the flights; a range when 2 windows) |
| `Flight to Porto` | `Lisbon → Porto · Sun Mar 7` |
| `Places to stay in Porto` | `Near Ribeira · Mar 7 – 10` |
| `Flight home` | `Porto → Seattle · Wed Mar 10` |
| `Live price check on flights` | one row for all flights, as today, when present |
| `Build plans` | as today |

- **No flight between the cities:** the row stays, with the label `Lisbon to Porto`, Checked `—`, and Passed `Not searched: you arrange it` (or `Not searched: train or bus`). It is ash and has no pulse.
- **Zero passed:** the R38 line on that part's row (see `copy-loop-6-7.md` §D).
- **Running order on screen:** the backend may run parts in parallel. Each row updates on its own, and the "now" pulse can sit on several rows at once.
- **400 px:** the step sub-line wraps under the label; the numbers stay right-aligned.

### B3. Plans comparison (L8-D3)
Same page order as today (title, sub, why-only-one block, notes, table, key line, totals note, How we picked). The sub reads `Each plan is three flights and two stays. Lowest price first.` (`two flights` without the between flight).

**Notes, in this order:** the one-way pricing note (A3), the no-transport note (A2) when present, then the existing notes (R37 stay-shorter, per city: `You land in Lisbon on Thu Mar 4, so the Lisbon stay is 3 nights (Mar 4 – 7).`).

**Rows (exact order).** Flight facts sit together and stay facts sit together, as in `plan-table-fix.md`. Inside each block the order is trip order.

| # | Row label | Cell main | Cell sub (12 px ash) |
|---|---|---|---|
| head | — | `Lowest price` (terra) | L9: the L4-D2 header line |
| 1 | `Total for 2` | `$2,596` | `$1,298 each` · over-budget line as today |
| 2 | `Why this one` | `Lowest total. Trade-off: 1 stop to Lisbon, 4 h 15 m in Newark.` | — |
| 3 | `Flight to Lisbon` | `United, 1 stop` | `Wed Mar 3 · 17 h 10 m` |
| 4 | `Flight to Porto` | `TAP Air Portugal, nonstop` | `Sun Mar 7 · 1 h 05 m` |
| 4′ | `Lisbon to Porto` (no flight) | `Not in this plan` (ash) | `You arrange it` / `Train or bus, not searched` |
| 5 | `Flight home` | `TAP Air Portugal, 1 stop` | `Wed Mar 10 · 15 h 40 m` |
| 6 | `Bags` | `$140` | `To Lisbon $70 · To Porto $0 · Home $70`. Each estimated part adds ` (our estimate)`; all $0 estimated = `Carry-on only, $0 (our estimate)` (L4-D9) |
| 7 | `Stay in Lisbon` | `Casa da Graça` | `about 18 min by transit to Chiado` |
| 8 | `Stay in Porto` | `Hotel da Ribeira` | `about 6 min walk to Ribeira` |
| 9 | `Hotel class` | `Lisbon 3★` / `Porto 4★` (two lines) | — |
| 10 | `Reviews` | `Lisbon 8.4 (1,204)` / `Porto 9.0 (512)` | — |
| 11 | `Free cancellation` | `Lisbon: Yes, until Feb 20` / `Porto: No` | PM-9 sub under its own line (`copy-loop-6-7.md` §A) |
| 12 | `Good to know` | items joined with ` · `, each part-specific item led by its part: `Flight home: overnight` · `Porto stay: pets not confirmed, ask the hotel`. Trip-wide items have no lead. `None` (ash) | — |
| 13 | `Prices checked` | `Flight prices: seen 3 h ago` | `Stay prices: checked live 1 min ago` |
| foot | — | `See this plan →` (primary) | — |

**Rules:**
- **Two-line cells (rows 9–11):** each line starts with the city name in ash, then the value in ink. The city lines always follow the trip order.
- **Prices checked:** when every flight has the same price type, one line `Flight prices: <label>`, with the **oldest** age. When types differ, one line per flight: `Flight to Lisbon: seen 3 h ago`, `Flight to Porto: checked live 12 min ago`, `Flight home: our estimate`. Stays follow the same rule (`Stay prices:` or `Lisbon stay: …`). Sample mode: as today (`Sample data`, sub `As if: flights seen 3 h ago, stays seen 2 h ago`).
- **L9 "Same" cells:** a whole row (3–8) can read `Same flight` / `Same stay`. In rows 9–11 "Same" applies per line (`Lisbon: Same` / `Porto 4★`). Total, Why, Good to know and Prices checked are never "Same".
- **Why 13 rows and not 19:** a full block per city (name, class, reviews, cancellation × 2) pushes Prices checked and the button below a laptop fold. Two-line cells keep the table the length of today's plus 3 rows, and city names lead every line, so nothing is ambiguous.

```
1280 px, phase 2 (one column; L9 adds columns to the right)
                     Lowest price
──────────────────────────────────────────────────────────────
Total for 2          $2,596
                     $1,298 each
Why this one         Lowest total. Trade-off: 1 stop to Lisbon,
                     4 h 15 m in Newark.
Flight to Lisbon     United, 1 stop
                     Wed Mar 3 · 17 h 10 m
Flight to Porto      TAP Air Portugal, nonstop
                     Sun Mar 7 · 1 h 05 m
Flight home          TAP Air Portugal, 1 stop
                     Wed Mar 10 · 15 h 40 m
Bags                 $140
                     To Lisbon $70 · To Porto $0 · Home $70
Stay in Lisbon       Casa da Graça
                     about 18 min by transit to Chiado
Stay in Porto        Hotel da Ribeira
                     about 6 min walk to Ribeira
Hotel class          Lisbon 3★
                     Porto  4★
Reviews              Lisbon 8.4 (1,204)
                     Porto  9.0 (512)
Free cancellation    Lisbon: Yes, until Feb 20
                     Porto: No
                     +$40 for a refundable rate here, free to cancel until Mar 1
Good to know         Flight home: overnight
Prices checked       Flight prices: seen 3 h ago
                     Stay prices: checked live 1 min ago
                     [ See this plan → ]

Seen: a price saved from the site, not a quote; it may have changed. Checked live: …
```

```
400 px (label 104 px pinned; column 190 px, or the full remaining width with 1 plan)
┌──────────┬───────────────────────────
│ Total    │ $2,596
│ for 2    │ $1,298 each
│ Why this │ Lowest total. Trade-off:
│ one      │ 1 stop to Lisbon, 4 h 15…
│ Flight to│ United, 1 stop
│ Lisbon   │ Wed Mar 3 · 17 h 10 m
│ Flight to│ TAP Air Portugal, nonstop
│ Porto    │ Sun Mar 7 · 1 h 05 m
│ Flight   │ TAP Air Portugal, 1 stop
│ home     │ Wed Mar 10 · 15 h 40 m
│ Bags     │ $140
│          │ To Lisbon $70 · To Porto
│          │ $0 · Home $70
│ Stay in  │ Casa da Graça
│ Lisbon   │ about 18 min by transit…
│ Stay in  │ Hotel da Ribeira
│ Porto    │ about 6 min walk to Rib…
│ Hotel    │ Lisbon 3★
│ class    │ Porto 4★
│ …        │ …
│ Prices   │ Flight prices: seen 3 h
│ checked  │ ago · Stay prices: …
│          │ [ See this plan → ]
└──────────┴───────────────────────────
```
- No horizontal page scroll. A 2-line label ("Flight to / Lisbon") is fine. Labels never truncate; values may wrap.

### B4. Plan page (L8-D4)
**Header:**
- h3: `Seattle to Lisbon and Porto, Mar 3 – 10`
- meta: `2 adults · 3 nights in Lisbon (Graça), Mar 4 – 7 · 3 nights in Porto (Ribeira), Mar 7 – 10`. At 400 px the meta wraps after each `·`.
- R13 line unchanged; then the why line (R41).
- Then the notes: one-way pricing (A3), no-transport (A2) when present.

**Journey** (table, as today): add the change day. `Sun Mar 7 · 10:20 am · Check out of Casa da Graça. Fly TAP 1940 to Porto (1 h 05 m). Check in at Hotel da Ribeira.` With `self`/`ground`: `Sun Mar 7 · — · Check out of Casa da Graça. Get to Porto on your own (not in this plan). Check in at Hotel da Ribeira.`

**Flights section** (h4 `Flights`; one table, current columns, one row group per flight in trip order):
- The Flight cell sub leads with the part (`plan-table-fix.md` §5): `To Lisbon · UA 1288 · UA 64`, `To Porto · TP 1940`, `Home · TP 1301 · UA 65`.
- Phone summary (R42), one line per flight: `To Lisbon · Wed Mar 3 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m`, then `To Porto · …`, `Home · …`.
- No between flight: no row group, and nothing replaces it (the note covers it).
- Swap toggles (`Swap in…`) come in L9, per flight.

**Stays section** (h4 `Stays`; one table, current columns, one row per city in trip order):
- The Stay cell main leads with the city: `Lisbon · Casa da Graça`, `Porto · Hotel da Ribeira`.
- The "To <anchor>" column header becomes `To your place`. Each cell's sub names the anchor: `about 18 min by transit to Chiado · our estimate`.
- The cancellation cell carries the PM-9 sub per row.

**Price breakdown** rows:
- `Flight to Lisbon` · `Flight to Porto` · `Flight home` · `Bags (all flights)`
- `Stay in Lisbon, 3 nights incl. taxes` · `Stay in Porto, 3 nights incl. taxes`
- `Lisbon to Porto` → `Not included (you arrange it)` / `Not included (train or bus)`, only with `self`/`ground`
- `Transfers, food, activities` → `Not included`

**Price bar:** unchanged (`$2,596 for two · $1,298 each`).

### B5. Book panel (L8-D5)
Same table and columns as R40 (Step · What · We saw · Link). There is one row per booked part: 4 rows without the between flight, 5 with it.

- **Lead:**
  - 5 parts: `You book five parts on their own sites: the three flights first, then the two stays. Itinera doesn't take payment or hold a price.`
  - 4 parts: `You book four parts on their own sites: the two flights first, then the two stays. Itinera doesn't take payment or hold a price.`
- **Order:** all flights first (their prices move fastest, and the stay dates depend on them), then the stays. Each group is in trip order.

| Step | What (main / sub) | We saw | Link |
|---|---|---|---|
| `1 · Flight to Lisbon` | `United · UA 1288, UA 64` / `Wed Mar 3, Seattle → Lisbon` | `$612 for 2` / age line (R40) | `Search on FareSite ↗` / `Opens a search for your dates; look for UA 1288 at 7:05 am` |
| `2 · Flight to Porto` | `TAP Air Portugal · TP 1940` / `Sun Mar 7, Lisbon → Porto` | `$148 for 2` | `Book on FareSite ↗` / `Opens this flight` |
| `3 · Flight home` | `TAP Air Portugal · TP 1301, UA 65` / `Wed Mar 10, Porto → Seattle` | `$694 for 2` | … |
| `4 · Stay in Lisbon` | `Casa da Graça` / `Mar 4 – 7 · Double room` (+ R25 ask line) | `$540 · 3 nights` | `Search on StaySite ↗` / `… look for Casa da Graça` (+ 2-room line, `copy-loop-6-7.md` §C) |
| `5 · Stay in Porto` | `Hotel da Ribeira` / `Mar 7 – 10 · Double room` | `$462 · 3 nights` | … |

- **Under the table, when there is no between flight** (14 px ink, before the note): `Not booked here: Lisbon to Porto on Sun Mar 7 (you arrange it).` With ground: `(train or bus)`.
- **Note:** `Prices on each site can differ from what we saw. Book the flights first; if a price changed a lot, search again here before you book the stays.` The sample suffix is unchanged.
- **Two parts on the same site** still get two rows. We never merge them, because R13 says each part is booked separately.
- **400 px:** `stack` rows as R40. 5 blocks come to about 820 px tall, so `.book.open{max-height:min(1100px,85vh);overflow:auto}`. Each link has a 44 px target, and links are ≥ 8 px apart.
- **1280 px:** the 4 columns as today. The Step column is wide enough for `5 · Stay in Lisbon` on one line (about 150 px).

### B6. Accept (for the PM's ACs)
- With the switch on and the example trip, Check your trip shows the chips in B1 order. The between question has exactly the three A1 labels, and none is pre-selected.
- Searching has one row per part in trip order. A `self` trip shows `Lisbon to Porto` / `Not searched: you arrange it`.
- The Plans row ids are exactly `total, why, flight:0, flight:1|between, flight:2, bags, stay:0, stay:1, class, reviews, cancel, warnings, prices`. The only buttons are in `tfoot`, and the A3 note shows once.
- The Book panel has 5 numbered rows with flights 1–3. A `self` trip has 4 rows plus the "Not booked here" line.
- At 400 px and 1280 px there is no page-wide horizontal scroll, every button and link is ≥ 44 px, and no label is truncated.
- With the switch off, every single-city screen is unchanged.

## Handoff
- Status: done
- Produced: `docs/design/multi-city.md`
- Decisions I made:
  - The between question asks "How will you get…?" with "Add a flight" first, not a yes/no, so the train case keeps its honest note. Kamal's rule (#52) holds: no default.
  - Per-city facts are two-line cells inside the existing rows. This keeps one coherent 13-row table in the `plan-table-fix.md` order.
  - The Book panel puts all flights first, then the stays. Parts we don't book are named under the table.
  - Prices checked collapses to one line per part type when the types match, and shows the oldest age.
- Decisions I need: (PM) `ground` vs `train` as the value name. I recommend `ground`, the spec's name.
- Next: the PM files L8-D1 to L8-D5 under L8-MC and writes the ACs from B6; then the Engineer builds them.
