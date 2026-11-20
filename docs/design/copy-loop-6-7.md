# Copy: loops 6 and 7, and the loop 4 / 6a review

_Owner: Product Designer · 2026-11-19 · Spec `plan-a-trip.md` R38, R40, R43, R45 · Review `docs/reviews/loop-4-pm.md` finding 7 · Code read: `src/curation/present.js`, `src/curation/checks.js`, `src/curation/engine.js`. IDs: L7-D<n>._

## Summary
- **PM-9 (R43):** keep the cell main a plain `No`, so the column scans Yes/No. The fact goes in the sub: `+$50 for a refundable rate here, free to cancel until Feb 18`. "No" next to "Free until Feb 18" reads as a contradiction, so the date joins the same clause. **This amends AC89's exact strings.**
- **F2 2× row (R45):** Good to know reads `Long journey back: 22 h 40 m (our usual limit is 15 h 10 m)`, one item per direction (or per flight on a 2-city trip).
- **Two rooms (R40, AC85 (i)):** `Choose 2 rooms on the site; the link doesn't set the room count.` It is a separate sub line, not a suffix. **This amends AC85 (i)** ("ends 'Pick 2 rooms there'").
- **R38:** confirmed as written: `None passed. Next we'll show why, and any change that would work.` The code still has the old loop-4 line that promises a fix, so the Engineer must update `ZERO_PASSED_TEXT`.
- **"Requiring pets ruled out every stay."** reads as if the stays require pets. It also hides the real cause ("says no" vs "doesn't say"). Replace it with `No stay we found confirms pets are allowed.` / `Every stay we found says no to pets.`
- **One root cause for three strings:** `wishName` is used in sentences it doesn't fit ("if they have pets", "confirms kitchen"). A small phrase map (§E1) fixes the R8 row, the blocking line and the let-in line together.
- **"separate tickets":** say `on separate tickets`, and How we pick explains why it matters.
- **Let-in line:** `No stay confirms a kitchen, so we included stays that don't say.`
- **Child fare:** two forms. The short one is for Good to know (`Child priced as an adult (may cost less)`), the full one for the Book panel. Plurals are covered.
- **No new components.** These are string changes in `present.js` and `checks.js`, plus one sub line in the Book panel and one in the cancellation cell.

---

## A. PM-9 refundable rate at the same hotel (R43)

| Where | Main | Sub (12 px ash) |
|---|---|---|
| Comparison, Free cancellation cell | `No` | `+$50 for a refundable rate here, free to cancel until Feb 18` |
| …deadline unknown | `No` | `+$50 for a refundable rate here` |
| Plan page, Stay table cancellation cell | `Non-refundable` (as today) | same sub as above |
| 2-city cell (`multi-city.md` B3) | `Porto: No` | the same sub, under the Porto line |
| Fact absent (AC90 cases) | `No` | none, and no `+$` text |

- "here" = this hotel. The cell sits in the hotel's column, so "at this hotel" isn't needed.
- With R30, a "Same" cancellation cell stays `Same` (unchanged).
- **AC89 change for the PM:** `The Free cancellation cell reads "No", sub "+$50 for a refundable rate here, free to cancel until Feb 18"`. If Loop 6 has already shipped the old form, this is a one-string change in `comparisonTable` and `stayRow`.

## B. F2 Good to know line when the 2× row was used (R45)

One item per direction (single city) or per flight (2 cities) that is over 1.5 × the fastest:

- `Long journey out: 22 h 40 m (our usual limit is 15 h 10 m)`
- `Long journey back: 21 h 05 m (our usual limit is 14 h 30 m)`
- 2 cities: `Long journey to Lisbon: …`, `Long journey to Porto: …`, `Long journey home: …`
- The limit is that route's 1.5 × the fastest, rounded down to 5 min. "1.5 × the fastest" stays on How we pick ("Journey time" row), not in the cell.
- **Applied note** (confirmed): `Showing plans with journeys up to 2× the fastest · Undo`.
- **R8 row label** (confirmed): `Allow journeys up to 2× the fastest`.

## C. "Pick 2 rooms there" (R40, AC85 (i))

- In the Stay row's Link cell, as its own sub line under the existing one:
  - `Opens a search for your dates; look for Miradouro Suites`
  - `Choose 2 rooms on the site; the link doesn't set the room count.`
- N rooms: `Choose 3 rooms on the site; …`.
- On a `Book on` (item page) link the same second line applies.
- **AC85 (i) change for the PM:** "the link sub has the line 'Choose 2 rooms on the site; the link doesn't set the room count.'"

## D. R38 Searching zero line (confirm)

- **Confirmed:** `None passed. Next we'll show why, and any change that would work.`
- It promises an explanation (always true, from R8 or R23) and only "any" change, so it never promises a fix.
- **Engineer:** `ZERO_PASSED_TEXT` in `src/curation/present.js` still reads "None passed. Next we'll show changes that would work." That promises a fix that R23 may not have. Replace it.
- On a 2-city trip the line sits on the part's own row (`multi-city.md` B2).

## E. Loop 4 and 6a copy review

### E1. Wish phrases (fixes E2, E4 and the R8 row together)
`wishName` gives one noun ("pets") for every sentence. Add three forms per wish in `checks.js`:

| Wish | noun (`says no to …`) | confirm (`confirms …`) | if (`don't say if …`) |
|---|---|---|---|
| breakfast | breakfast | breakfast is included | breakfast is included |
| separate_beds | separate beds | separate beds | there are separate beds |
| parking | parking | parking | they have parking |
| pets | pets | pets are allowed | they allow pets |
| crib | a crib | a crib | they have a crib |
| accessibility | step-free access | step-free access | they have step-free access |
| kitchen | a kitchen | a kitchen | they have a kitchen |
| ac | A/C | A/C | they have A/C |

- **R8 row, today:** "Include stays that don't say if they have pets". "Have pets" reads as the hotel's own animals. **New:** `Include stays that don't say if they allow pets`. Its count line becomes `Stays: LiteAPI doesn't say if they allow pets`.
- `Don't require pets` is fine as is.
- PM: AC56 and AC58 quote the old row strings; they need the new forms (AC58: `Include stays that don't say if there are separate beds`).

### E2. "Requiring pets ruled out every stay." (`blockingSentence`)
- **Problem:** "Requiring pets" sounds like the stays require pets. It also doesn't say whether the stays said no or said nothing, and that is what the next row offers to change.
- **New, by the blocking id:**
  - `T_unstated:<wish>`: `No stay we found confirms <confirm>.` → `No stay we found confirms pets are allowed.`
  - `T_no:<wish>`: `Every stay we found says no to <noun>.` → `Every stay we found says no to pets.`
- 2-city form (R51): `No stay we found in Porto confirms pets are allowed.`
- Other blocking names (`Nonstop only ruled out every flight.`) are unchanged.

### E3. The "separate tickets" label (F3 causes)
| Cause id | Today | New |
|---|---|---|
| `tickets_unstated` | may be separate tickets (mixed airlines) | `may be on separate tickets (mixed airlines)` |
| `separate_tickets` | separate tickets | `on separate tickets` |

- **In the line:** `Flights: risky connection: 3 may be on separate tickets (mixed airlines), 2 on separate tickets, 1 airport change, 1 too short, 2 over 5 h`. A count followed by "separate tickets" read as a number of tickets; "on" makes it a number of flights.
- **How we pick, Connections row:** add the sentence `Separate tickets: if the first flight is late, the second airline doesn't have to rebook you, so we leave these out.`
- The order is unchanged (accepted by the PM).

### E4. Line for let-in not-stated stays (How we picked rules)
- **Today:** "Kitchen: stays that don't say were let in (no stay confirms it)."
- **New:** `No stay confirms <confirm>, so we included stays that don't say.` → `No stay confirms a kitchen, so we included stays that don't say.` / `No stay confirms pets are allowed, so we included stays that don't say.`
- The matching Plans note (AC57) becomes `No stay confirms a kitchen for your dates; showing stays that don't say.` This is a P2 string change; the PM decides whether to amend AC57 now or with E1.

### E5. Child at the adult fare (loop 6a, PM-10)
| Where | 1 child | 2+ children |
|---|---|---|
| Good to know, warnings (short) | `Child priced as an adult (may cost less)` | `Children priced as adults (may cost less)` |
| Book panel, Flight row sub (full) | `We priced your child at the adult fare. The airline's child fare may be lower; check on the site.` | `We priced your 2 children at the adult fare. The airline's child fares may be lower; check on the site.` |

- Why: the old line is a full sentence inside a short warnings cell. The Book panel is where the traveler can act on it.
- "May cost less" stays honest: the adult fare is an upper bound (`ignav.ts`), never lower than the real fare.

## Handoff
- Status: done
- Produced: `docs/design/copy-loop-6-7.md`
- Decisions I made:
  - PM-9: the main stays `No` and the fact goes in one sub clause with the date. It scans and doesn't contradict itself.
  - The R38 PM line is kept as written; it promises an explanation, not a fix.
  - A three-form wish phrase map fixes the awkward "have pets" / "Requiring pets" / "confirms kitchen" strings at their root.
  - "separate tickets" becomes "on separate tickets", and How we pick says why it matters.
- Decisions I need: (PM) amend AC85 (i), AC89 and the AC56 / AC58 row strings to the new copy (recommend yes, in the loop that touches each). AC57 can wait for E1.
- Next: the PM files the items below and amends the ACs; the Engineer applies the strings.
