# Build notes: Loop 6b (failed stay window on the page, L4-D13, L4-D6)

_Engineer · 2026-11-20 · on main after loop 6a · Designer copy from `docs/design/loops-4-5.md`_

## Summary
- **A failed stay window is shown.** When one check-in date's stay search fails while others load (including PM-11's "timed out twice"), the plans carry one line naming the dates and the source: "Stays for Oct 5 – 11 didn't load from LiteAPI; plans use the other check-in date." It says "dates" when more than one window is left.
  - The orchestrator adds it as a result note (`stay_window_failed`), and `noteText` writes it.
  - The Plans page already lists every result note in its notes slot, so `renderPlans` and `comparisonTable` are untouched.
  - When every window fails, nothing changes: the search still stops with "LiteAPI didn't respond."
- **L4-D13:** a Searching step that finishes with 0 passed shows the Designer's line, "None passed. Next we'll show changes that would work.", in the step's terra note. A step's own note (such as a set-aside wish) wins. The logic is a small exported `stepNote()` in `app.js`; Home and the comparison code are not touched.
- **L4-D6:** when the Lowest price plan's stay is shorter than the typed trip (the stay starts on the landing day, AC32), one note appears after the others: "You land on Tue Oct 5, so the stay is 6 nights (Oct 5 – 11)." It is a result note from the engine (`stay_shorter`), so it appears in the same notes slot. The plan meta line is unchanged.
- **Cost:** none.
- **Tests:** 196 pass (193 before), also image-build style. `tsc` and `next build` pass. At 400 px the page width stays at 400 on every screen, with no console errors.

## Tests (`tests/phase1/loop6b.test.ts`)
- **Failed window:** the orchestrator runs with stub sources; the Oct 5 window throws and the Oct 6 window loads. Plans use Oct 6, and the line reads exactly as above. With no failure there is no line.
- **L4-D6:** "You land on Wed Oct 6, so the stay is 5 nights (Oct 6 – 11)." on the stub run, and the Lisbon sample's "You land on Tue Oct 5, so the stay is 6 nights (Oct 5 – 11)."
- **L4-D13:** `stepNote` returns the line only for a finished 0-pass step without its own note.

## Decisions I made
- **Both new lines are result notes, not new markup.** They render through the existing notes slot, so the Plans table and `renderPlans` stay untouched for Engineer B's redesign. Where they sit on the page follows B's notes slot.
- **The failed-window line shows only when there are plans.** With no plan, the R8 or R23 view covers it. It is not shown either when every window failed, because the search then ends with an error.
- **The stay-shorter note uses the Lowest price plan's stay**, per the Designer's rule. Other plans with a different landing date show their own nights in their stay details.

## Known gaps
- In the sample prototype, the Lisbon route now always shows the stay-shorter note (every sample flight lands the next day). That is correct, but it's one more line on that page.
