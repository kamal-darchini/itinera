# PM review: Loop 6 (Book panel, why on the plan page, phone flight summary, same-hotel refundable rate)

_PM · 2026-11-19 · Spec §2.8 R40–R43, AC84–AC90 · Build notes `docs/build-notes/loop-6.md` (Engineer B) · Code and tests read on `integration` (merge `76568f7`, Loop 6 + Find-plans hotfix), which is what is deploying_

## Summary
- **Verdict: accepted against the spec it was built to. 6 of 7 ACs pass, and 1 is still open.**
  - AC86 is open. Its 400 px "nothing clipped" check is visual. The Engineer checked it in headless Chrome, but I couldn't re-run it (no browser automation for a local file here). The PL's live click-through at 400 px closes it.
- **Amended copy (after the build):** two strings changed after Loop 6 was built, so the merged code fails them for now. This is expected, and each fix is one string, going to Engineer B after the date panel.
  - AC85 (i) is L7-D3: "Choose 2 rooms on the site; the link doesn't set the room count." as its own sub line. The build appends "Pick 2 rooms there".
  - AC89 is L7-D1: main "No", sub "+$50 for a refundable rate here, free to cancel until Feb 18". The build shows "No · refundable at this hotel for +$50" / "Free until Feb 18".
- **Tests:** `node --test tests/loop6.test.js tests/phase1/loop6.test.ts` on `integration`: **11 of 11 pass**. The full suite (221) is the Engineer's and the PL's merge run.
- **No cost:** the LiteAPI call count is unchanged (asserted in `phase1/loop6.test.ts`), and there is no new provider call.

## Acceptance table

| AC | Result | Evidence |
|---|---|---|
| AC84 | Pass | `loop6.test.js` › AC84 (T2 sample, Fastest). Checked: the lead equals `BOOK_LEAD`; the steps are "1 · Flight" and "2 · Stay"; the flight What is "Air Canada · AC …" with "Out Wed Feb 24 · back Sat Feb 27"; We saw is "$… for 1" with "Checked live … ago"; the stay is "Miradouro Suites" with "Seen … ago · may have changed" and "Search on StaySite" / "Opens a search for your dates; look for Miradouro Suites"; the note equals `BOOK_PANEL_NOTE`; the sample suffix is kept. Also checked in the L4-D3 tests on the Lisbon sample |
| AC85 | Pass (a)–(h) · **(i) fails the amended copy** | `loop6.test.js` › AC85:<br>(a) "Book on FareSite" / "Opens this flight".<br>(b) "Search on FareSite" / "… look for UA 1288 at 7:05 am".<br>(c) "Our estimate, not a live price".<br>(d) "Includes about $140 for bags, paid to the airline" (and not when the bags are known).<br>(e) "No booking link (test mode)".<br>(f) "Out Mon Oct 4" only.<br>(g) "Ask Casa Graça about pets before you book."<br>(h) `CHILD_AS_ADULT_TEXT` under the flight price.<br>"Book on" appears only in (a), and "package"/"bundle" never appears.<br>(i) The test expects "Pick 2 rooms there". The amended AC wants the L7-D3 sub line, which is not built yet |
| AC86 | **Open** | The page renders What / We saw / Link `data-l` labels, and the CSS has `.book.open{max-height:640px}` with 900 px under 640 px (tested). The build notes report headless Chrome at 400 px: 708 of 708 px visible, no sideways scroll, nothing under 44 px. I couldn't re-run that browser check, so it stays open until the PL's 400 px click-through |
| AC87 | Pass | `loop6.test.js` › AC87: every plan's `whyText` equals its comparison "Why this one" cell. `app.js` renders `.pwhy` only when `headerLabel === plan.label`, so the line is hidden after a swap (test L4-D8) |
| AC88 | Pass | `loop6.test.js` › L4-D12: the Out line is exactly "Out · Mon Oct 4 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m", and Back follows the same pattern. One-way gives only the Out line. `.fsum` is hidden above 640 px and shown at ≤ 640 px. The hint "Swipe the table to compare flights →" shows only with `#fHint.alts` |
| AC89 | Pass as built · **fails the amended copy** | `loop6.test.js` › AC89: the $500 plan with the $550 sibling gives `{ main: 'No · refundable at this hotel for +$50', sub: 'Free until Feb 18' }`, and the Stay table sub is "Free until Feb 18". Plans, totals and the R20 line are identical with and without the sibling. The amended AC (L7-D1) wants main "No", sub "+$50 for a refundable rate here, free to cancel until Feb 18", and on the Plan page "Non-refundable" with the same sub |
| AC90 | Pass | `loop6.test.js` › AC90: these all give a plain "No":<br>(a) a sibling that fails Separate beds;<br>(b) another hotel;<br>(e) the offer not among the plan window's stays;<br>a different room count;<br>no `hotel_id`.<br>(c) and (d) give "Yes, until Feb 18". (f) `phase1/loop6.test.ts`: every recorded stay carries `hotel_id`, and the call count is unchanged. The recording has no hotel with both an NRFN and an RFN offer, which the AC allowed for ("if the recording has one"). The pair logic is tested on a pair built from a recorded offer |

## Notes
- **"Same window, passed every check" = `staysFor(plan.flight)`** (Engineer's choice): accepted. This is exactly the good stays for that window, so no check code is duplicated.
- **No PM-9 sample fixture:** accepted (PL and Engineer B). Every sample stay is refundable today.
- **Known gap:** `scripts/check_prototype.py` doesn't cover the new panel yet. Filed to the backlog as part of D-25's upkeep (P2).

## Handoff
- Status: done
- Produced: `docs/reviews/loop-6-pm.md`
- Decisions I made: Loop 6 is accepted against the spec as built. AC86 stays open until a browser check at 400 px. AC85 (i) and AC89 fail the copy amended after the build, with the fixes queued (L7-D3, L7-D1).
- Decisions I need: none.
- Next:
  - PL: click through the Book panel at 400 px on the deployed rev to close AC86.
  - Engineer B, after the date panel: L7-D1 and L7-D3, then update the AC85 (i) and AC89 tests.
