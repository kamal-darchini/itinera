# PM acceptance review: Phase 0 prototype

_Owner: PM · 2026-11-15 · Spec: `docs/specs/plan-a-trip.md` (AC1–AC31 as built; AC32 added after this review) · Build: `dist/itinera-prototype.html`, `docs/build-notes/phase-0.md`_

## Summary

- **Result:** 29 pass, 0 fail, 2 not testable in Phase 0 (AC20 and AC24, which need a live price source; their engine logic passes its unit tests).
- **How I checked:**
  - I ran `node --test tests/*.test.js` myself: 51 passed, 0 failed.
  - I ran `scripts/check_prototype.py` at 1280 px and 400 px: 62 passed, 0 failed.
  - I drove the page with my own Playwright probes: free-text intake, chip menus, "How we picked", table headers and every link.
- **Issues filed in `backlog.md`, none blocking gate #2:**
  - **P1:** intake silently drops a destination it doesn't recognize ("Lisbon and Rome" becomes Lisbon only).
  - **P1:** stays are priced from the trip start date, not the landing date (new rule and AC32, for Phase 1).
  - **P2:** "for 2" isn't read as 2 travelers.
- **Engineer's three spec questions, all agreed and the spec updated:**
  - **F4** now means "doesn't land between 00:00 and 05:59".
  - **Missing layover flag:** until sources send it, any connection on a journey that crosses a border counts as international (90 min).
  - **Stay dates:** stays run from the outbound landing date to the return departure date.
- **Config file:** I accept JSON over YAML (decision #28), and the spec now names `good-criteria.json`.
- **Recommendation:** ready for the Designer's review and then gate #2, with the P1s scheduled for Phase 1.

## Criteria

Test numbers are from the `node --test` run. "UI" means I saw it on the page.

| AC | Verdict | Evidence |
|---|---|---|
| AC1 | Pass | Test 9. UI: the Lisbon brief shows "2 adults", "Walk to Chiado" and "Prefer no overnight flights" as *guessed*, and economy and bags as defaults. |
| AC2 | Pass | Tests 10, 11. UI: "Portland from Seattle, 2 adults" asks two questions, Oregon/Maine as taps and dates as one From–To value. |
| AC3 | Pass | Test 12. UI: chips open a tap menu ("Just me / 2 adults / …"). There's no chat box on the brief or plans screens; the only text box is the original description. |
| AC4 | Pass, with issue | Test 13. UI: 8 travelers and "Lisbon and Porto" both show "Not supported yet" with the v0 limits, and Find plans is disabled. **Issue (P1):** "Lisbon and Rome" or "Lisbon then Madrid" silently becomes Lisbon only, because the city isn't in the Phase 0 table. |
| AC5 | Pass | Test 24 |
| AC6 | Pass | Test 1 |
| AC7 | Pass | Test 2 |
| AC8 | Pass | Tests 3, 4 (the derived international rule). The Lisbon fixture `lis-fi` (65 min in Reykjavík) is dropped. |
| AC9 | Pass | Test 5 |
| AC10 | Pass | Tests 6, 7, 8, 25. UI: Cheapest good shows "$280 estimated" and the warning "Fare excl. bags". |
| AC11 | Pass | Test 46. UI: "How we picked" counts drops for "more than 15 min walk" and "more than 30 min". |
| AC12 | Pass | Test 47 |
| AC13 | Pass | Test 48 |
| AC14 | Pass | Tests 49, 50, 26 |
| AC15 | Pass | Test 15 |
| AC16 | Pass | Test 16 |
| AC17 | Pass | Test 17. UI: Denver → Mexico City shows one plan ($724) with the fewer-plans notes. |
| AC18 | Pass | Tests 27, 28. UI: 3 plans in one comparison table, no results list; the "Why this one" cells read "+$106: 4 h 15 m less travel" and "+$476: 10 min closer to Chiado". |
| AC19 | Pass | Test 29. UI: every price reads "Sample data", with the simulated §4 label beneath (e.g. "Seen on StaySite 2 h ago — not a quote, may have changed"). |
| AC20 | Not testable in Phase 0 | Engine test 19 passes. The page has no live source, so the on-screen old → new can't be exercised until Phase 1. |
| AC21 | Pass | Test 30. UI check: no "package" or "bundle" text anywhere. The plan says "booked separately with each provider". |
| AC22 | Pass | Test 20. UI: Boston → Osaka with "Nonstop only" names the blocking check; "Allow 1 stop" then gives 3 plans from $4,775. |
| AC23 | Pass | Test 31. UI: collapsed by default (not visible until opened). It shows "10 flights and 10 stays", passes, and 11 drop rows by check. |
| AC24 | Not testable in Phase 0 | Engine test 21 passes. There is no live-check source on the page to fail. |
| AC25 | Pass | Test 32. UI: an international departure at 10:15 with 45 min to SEA gives "Leave home 6:30 am". |
| AC26 | Pass | Test 34. UI: only "Show the … plan's flight/stay" swaps are offered; totals update ($2,719, then $3,195) and the other part stays unchanged. |
| AC27 | Pass | Test 35. UI: the Book table lists the flight first ("First — fares move faster"), with "Search on FareSite / StaySite" links in new tabs. |
| AC28 | Pass | Tests 22, 23. UI: (a) the note "No daytime flights on this route; showing overnight options"; (b) a toggle set by hand gives no plan and "Allow overnight flights from $2,613". |
| AC29 | Pass | Test 36. UI headers: comparison rows are Total, Per person, Why this one, Flight, Stay, Reviews, Free cancellation, Bags, Warnings, Prices. The flight table has Flight, Depart, Arrive, Stops, Journey, Bags, Source, Fare. The stay table has Stay, Area, To Chiado, Reviews, Room and beds, Cancellation, Source, total. |
| AC30 | Pass | Test 37. UI: "View on FareSite" on item pages and "View search on FareSite" on the search-only Cheapest good flight. "How we picked" counts "no link" drops. |
| AC31 | Pass | Test 38. UI: every link has `target=_blank` and points to `faresite.example` or `staysite.example`, with no affiliate parameter and no "Compare on" link. |

## Answers to the Engineer (build notes, Known issues 1–3)

| # | Question | Answer | Spec change |
|---|---|---|---|
| 1 | F4: "lands by 23:59" never fails against a clock time | Agreed. The intent is no landings in the small hours. | F4 now reads "doesn't land between 00:00 and 05:59". The summary is updated, and the config's `F4_earliest_arrival: "06:00"` matches. |
| 2 | Layover with no `international` flag | Agreed, the conservative reading. Any connection on a journey that crosses a border counts as international until sources send the flag. | Added to F3, §5 and AC8. |
| 3 | Overnight flights leave the first stay night unused | Agreed. Stays run from the outbound landing date to the return departure date. | New "Stay dates" rule in §4 and AC32. Phase 1, filed as P1. |
