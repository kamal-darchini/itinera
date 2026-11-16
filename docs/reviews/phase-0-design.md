# Design review: Phase 0 prototype

_Reviewer: Product Designer · 2026-11-15 · Build: `dist/itinera-prototype.html` · Against: `docs/design/design-spec.md`, `docs/design/mockups/v3-studio.html`_

## Summary

- **Verdict:** close to the design. Ready for Kamal after the 2 Major fixes. The flow, the tables, the tokens, both themes, honesty labels, link rules (D9) and the "no package wording" rule (D4) all match the spec.
- **Counts:** 0 Blocker · 2 Major · 12 Minor · 10 Polish (24 issues). All are filed in `backlog.md` as D-01 to D-24.
- **Major issues:**
  - **D-01:** the stay is dated from the departure day, so the plan books an unused night and the copy says "7 nights" when the traveler sleeps 6. This breaks spec §4 "Stay dates".
  - **D-02:** the Source cells in the flight and stay tables run to four lines ("Sample data…", "Simulates: …", the link, "Sample link"). That squeezes the other columns until they wrap ("1 · / Newark", "Casa / Graça").
- **Engineer's copy deviations:** accept 3, rework 1 (§2).
- **Method:** playwright click-through at 1280 px and 400 px, light and dark, covering:
  - all three starters;
  - the brief and its question, searching and plans;
  - plan detail, both swaps and Book;
  - Boston → Osaka: no good plan, then "Try this";
  - Denver: one plan.

  Plus DOM checks for accessibility. There were no console or page errors in any of the 4 configurations.

**Severity scale:**
- **Blocker:** stops the flow, or breaks a promise to the user.
- **Major:** misleading, or hurts the core table rule; fix before gate #2.
- **Minor:** visible deviation or rough edge; fix in Phase 0 if cheap.
- **Polish:** small visual or copy nit.

## 1. What matches (no action)

- Home writing sheet with live chips, the read-back with said / guessed / default chips, the one-tap week question with a disabled-button reason, the chip menu (Esc closes it and focus returns to the chip), More options.
- Searching table with dot states, and the critic-style note on Osaka. Stop works.
- Plan comparison with one column per plan (labels, row set, compact prices, overnight fallback note), 1-plan and 3-plan titles, fewer-plan notes, "How we picked" with counts per check, and the no-good-plan relaxations table with "Try this".
- Plan panel:
  - the R13 pill and the Journey table, built from data only, with no invented facts;
  - flight rows per direction with spanned cells, and stay rows;
  - "Current" / "In <plan>" tags and "Choose", which updates the total, the journey, the breakdown and the Book table;
  - the change note, and the live-region announcement;
  - Book table, with "Search on" for cached prices and "Book on" for the live one;
  - every link: new tab, `rel=noopener`, no "Compare on".
- Phone patterns: stacked rows for the journey, Book and relaxations; pinned name and price columns with a swipe hint for flights and stays; pinned row labels for the comparison; sticky total + Book bar. No page-wide horizontal scroll.
- Tokens, Hanken Grotesk, the `#AC4F2A` / `#E08A62` accent, dark theme from the system setting.
- `lang="en"`, the textarea has a label, tables have `scope` on every `th`, scroll areas are focusable and named ("Flights, scrollable").

## 2. Engineer's copy deviations (`docs/build-notes/phase-0.md`)

| # | Change | Decision | Why / rework |
|---|---|---|---|
| 1 | Starters are the three sample routes (Lisbon, Mexico City, Osaka) | **Accept** for Phase 0 | A starter must lead to a result. Restore the design's "Somewhere warm from Chicago" (vibe) and "family of four" (party) examples once Phase 1 can search them. |
| 2 | Red-eye note, second sentence: "If there's no daytime flight, we'll show overnight options and say so." | **Accept**; adopt as the spec copy | It's honest about what the engine does (spec §3.3, overnight fallback). Design-spec §8 is updated to match. |
| 3 | Searching subline: "Sample data, so this takes a few seconds." | **Accept** for Phase 0 | True for fixtures. Phase 1 goes back to "About a minute. Keep this tab open." |
| 4 | "Overnight flight" warning on every Lisbon plan | **Rework** (D-12) | It's true, but it repeats the route-level note "No daytime flights on this route…" in all three columns and adds noise. Rule: when the overnight fallback note is shown, don't repeat "Overnight flight" in Warnings; show it per plan only when some plans have a daytime option. |

## 3. Issues

Each issue lists the screen, the problem, the expected behavior and the owner. The ID matches `backlog.md`.

### Major

| ID | Screen | Issue | Expected | Owner |
|---|---|---|---|---|
| D-01 | Plan (journey, header, Book) | Lisbon stay runs Oct 4 – 11 but the travelers land Tue Oct 5. The header says "7 nights in Graça", the Book row says "Second, for Oct 4 – 11", and the journey checks out Mon Oct 11, so one paid night goes unused. The trip title "Oct 4 – 11" has the same root cause. | Spec §4 "Stay dates": the stay runs from the landing date to the return-departure date (Oct 5 – 11 → 6 nights, or the brief's nights after landing). Header, Book row and "N nights, incl. taxes" head all use the real stay dates and nights. | SWE (spec already updated by PM; same root cause as the PM's P1 item, but I rate it Major because the copy is wrong in the build Kamal will see) |
| D-02 | Plan (flight + stay tables), 1280 and 400 | Source cells take 4 lines: "Sample data, not real prices" / "Simulates: Seen on FareSite 3 h ago — not a quote, may have changed" / link / "Sample link". This squeezes the other columns until they wrap: "1 · / Newark", "$280 / estimated", "Casa / Graça", "Free until Sep / 27". The tables stop reading as calm tables (Kamal's rule). | Max 2 lines + link. Main line: the simulated label in ash ("Seen on FareSite 3 h ago"), with a small "Sample" tag before it. Subline: "Not a quote, may have changed". Drop "Sample link" per row: the top banner and footer already say it, and the link `title` can repeat it. Also `white-space: nowrap` on Stops, Bags and Cancellation values at ≥ 981 px. | SWE |

### Minor

| ID | Screen | Issue | Expected | Owner |
|---|---|---|---|---|
| D-03 | Plan header | After swapping parts, the header still reads "Cheapest good", which is no longer true. | When either part differs from the opened plan: "Your plan" in ink, with the change note in the plan bar as now. | SWE |
| D-04 | Plan, swap toggles | After a swap, the toggles read "Show the Cheapest good / Best located plan's flight", which is awkward. | When the other rows come from more than one plan: "Show other plans' flight" / "Show other plans' stay". Each row keeps its "In <plan>" tag. (design-spec §8 updated) | SWE (+Designer copy) |
| D-05 | Plans → How we picked | The footer line "Rules version 2026-11-15.1 · suspended: no_overnight" shows an internal key. | "Rules 2026-11-15.1. No overnight flights was relaxed: no daytime flights on this route." | SWE |
| D-06 | Plan, stay table | The "$113 a night" subline is the nightly rate before taxes, next to a total "incl. taxes" ($847 / 7 = $121). It reads as an error. | Show total ÷ nights ("$121 a night") as in the spec, or label it "$113 a night before taxes". Prefer the first. | SWE |
| D-07 | Home, live chips | While typing, the anchor appears as plain default-style text "Near Chiado". On the next screen the same field is an outlined "Walk to Chiado · guessed" chip. | Same text and the same "guessed" look on both screens. | SWE |
| D-08 | Plans (Denver) | "No stay is 10 minutes closer to Roma Norte within your budget" appears when the traveler gave no budget. | With no budget: "No stay is 10 minutes closer for up to 30% more." | SWE (+Designer copy) |
| D-09 | Plans after "Try this" (Osaka) | The note "Using: Allow 1 stop" isn't spec copy, and there's no way back. | "Showing plans with 1 stop allowed · Undo". Undo restores the brief's toggle and the no-plan state. (design-spec §4.4 updated) | SWE |
| D-10 | Your trip | The default chip ("Economy · carry-on + checked bag each · private bath") is a `<span>` and can't be tapped. Spec §3: tapping any chip opens its menu. | Make it a button that opens More options (or per-field menus). | SWE |
| D-11 | Home, writing sheet | The textarea has no visible focus ring (`outline: none`); the spec asks for a 2 px terra focus ring on every control (§7). | Focus ring on the sheet: 2 px terra outline on the sheet box via `:focus-within`, so the large text area isn't boxed in. | SWE |
| D-12 | Plans, Warnings row | "Overnight flight" is repeated in every column when the route note already says so (deviation 4). | See §2, deviation 4. | SWE |
| D-13 | Phone, text links | Text links ("Back to plans", "Show …", "View on …", "Search on …") are 18–21 px tall; the spec asks for ≥ 44 px targets on phones. | Pad links to a 44 px hit area (padding or `::after` hit box) at ≤ 640 px without changing the look. | SWE |
| D-14 | Global, live region | The swap announcement ("Stay changed to Hotel Rua Nova. Total $3,195, plus $582.") stays in the DOM after leaving the plan, through other routes. | Clear the live region on route change. | SWE |

### Polish

| ID | Screen | Issue | Expected | Owner |
|---|---|---|---|---|
| D-15 | Plans, Prices row | "Simulates: flight: live check, 12 min ago" has a double colon. | "Simulates a live check 12 min ago · stay seen 2 h ago" (fix with D-02's wording). | SWE |
| D-16 | Plans + flight table | Durations mix formats: "16 h" vs "17 h 10 m". | Always "16 h 00 m" for multi-hour durations in tables. | SWE |
| D-17 | Rail (Searching, Plans) | "Said" chips in the rail have no visible fill, so they read as plain text. | Rail chips use `--sheet` fill, as in v3. | SWE |
| D-18 | Plans (Denver) | With 1 traveler, "Total for 1" and "Per person" repeat the same number. | Hide "Per person" when the party is 1. | SWE |
| D-19 | Plans → How we picked | The table has an empty `<caption>`. | Caption "Offers dropped per check" (visually hidden). | SWE |
| D-20 | Plan title, 400 px | "Seattle to Lisbon, Oct 4 – / 11" breaks inside the date range. | Non-breaking spaces around the en dash in date ranges. | SWE |
| D-21 | Phone buttons | Tapped buttons keep the terra hover color (e.g. "Close" in the plan bar). | Wrap hover styles in `@media (hover: hover)`. | SWE |
| D-22 | Book drawer (dark) | Book links are terra; the accent is reserved for the current edge, labels and notes (spec §2.1). | Ink links with the standard underline, as in the tables. | SWE |
| D-23 | Plan, Journey on phone | Each row takes 4 lines, with a "Time" label repeated per row. | Head line "Mon Oct 4 · 7:05 am", then the text; no "Time" label. | SWE |
| D-24 | Plan panel, 1280 | Large empty area under "Price breakdown" when the drawer is closed. | Panel height fits its content; the plan bar sits right after it. | SWE |

## 4. Spec changes from this review (Designer)

- **§8 Your trip:** the red-eye note's second sentence becomes "If there's no daytime flight, we'll show overnight options and say so."
- **§8 Plan:** when the other rows come from more than one plan, the toggles become "Show other plans' flight" / "Show other plans' stay".
- **§8 Plans:** new copy for D-08 ("…for up to 30% more.") and D-09 ("Showing plans with 1 stop allowed · Undo").
- **§4.5:** after a swap, the header label becomes "Your plan".
- **§5.4:** in Phase 0 the Source cell is a "Sample" tag + the simulated label (max 2 lines), with no per-row "Sample link".

## Handoff
- Status: done
- Produced: `docs/reviews/phase-0-design.md`; `backlog.md` (design items D-01 to D-24). I accidentally overwrote the PM's new `backlog.md`; the PM's 3 items are restored from `phase-0-pm.md` and flagged for the PM to check.
- Decisions I made: accepted 3 copy deviations, reworked 1; severity per the scale above.
- Decisions I need: PM to order D-01 to D-24 in the backlog. I recommend D-01 and D-02 before gate #2.
- Next: SWE fixes the Majors (and cheap Minors), then I re-check those screens. Design-spec §4.4, §4.5, §5.4 and §8 are already updated for the copy above.

## Re-check (2026-11-16)

I re-checked the fixed items at 1280 px and 400 px, light and dark, along the same click path as the first review. There were no console or page errors.

| ID | Result | Evidence |
|---|---|---|
| D-01 | **Confirmed** | Header "6 nights in Graça, Oct 5 – 11"; stay table head "6 nights, incl. taxes"; Book row "Second, for Oct 5 – 11". Totals follow: $2,492 / $2,598 / $2,900. |
| D-02 | **Confirmed** | Source cell is now a "Sample" tag + label, a subline and the link, with no "Sample link". At 1280 px, Stops, Bags, Stay and Cancellation no longer wrap. At 400 px the pinned name and price columns still work. |
| D-03 | **Confirmed** | Header reads "Your plan" after a swap. |
| D-04 | **Confirmed** | After a swap the toggles read "Show other plans' flight" / "Show other plans' stay"; before a swap, "Show the Fastest plan's flight". |
| D-05 | **Confirmed** | "Rules 2026-11-15.1. No overnight flights was relaxed: no daytime flights on this route." |
| D-06 | **Confirmed** | "$121 a night" = $726 ÷ 6; "$189 a night" = $1,134 ÷ 6. |
| D-08 | **Confirmed** | Denver: "No stay is 10 minutes closer for up to 30% more." |
| D-12 | **Confirmed** | Warnings row: "Fare excl. bags" / "None" / "Fare excl. bags". The overnight note stays at route level. |
| D-15 | **Confirmed** | "Simulates: flight live-checked 12 min ago · stay seen 2 h ago" |

**Journey wording "Check-in from 2:00 pm for 6 nights.": accept, with one tweak.** It states a real fact from the data, so it's right to show it. As written, though, "from 2:00 pm for 6 nights" can read as a time window. Use "Check-in from 2:00 pm · 6 nights." (design-spec §8 Journey lines updated). This is Polish and doesn't block gate #2.

**Reopened:** none. **Still open from the first review:** D-07, D-09 to D-11, D-13, D-14 and D-16 to D-24. For example, "16 h back" (D-16) is still there.

## Re-check 2 (2026-11-16)

I re-checked these at 1280 px and 400 px, light and dark. There were no page errors.

| ID | Result | Evidence |
|---|---|---|
| D-07 | **Confirmed** | Home live chips now read "Walk to Chiado" with the "guessed" outline, the same as on the next screen. |
| D-09 | **Confirmed** | Osaka after "Try this": "Showing plans with 1 stop allowed · Undo". Undo returns to "No plan passes every check." with "Nonstop only" restored. |
| D-10 | **Confirmed** | The default chip is a button. Tapping it opens More options (the switches). |
| D-11 | **Confirmed** | Focusing the textarea shows a 2 px terra outline on the writing sheet (`#AC4F2A` light, `#E08A62` dark). |
| D-13 | **Reopened (partly)** | At 400 px the text links now meet 44 px. Still short: the "Choose" button (29 px) and the "Itinera" logo link (19 px). Give them the same 44 px hit area. |
| D-16 | **Confirmed** | Durations read "16 h 00 m", "14 h 05 m", "17 h 10 m" in the comparison and flight tables. |
| D-23 | **Confirmed** | At 400 px journey rows start "Mon Oct 4 · 3:20 am", then the text, with no "Time" label. |
