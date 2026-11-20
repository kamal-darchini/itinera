# Build notes: Loop 9c (R61, "walkable means walkable")

_Engineer C · 2026-11-19 · branch `worktree-agent-a96f32b2cdd47950f`, on `integration` @ 21305a2. R62 (flight timeline) and the two Plan page bugs moved to Engineer D (PL)._

## Summary
- **Cause** (confirmed with fixtures in `tests/r4.test.js`): Kamal's "17 min ride" stay got in through two faults.
  1. A soft or guessed Walkable that ruled out every stay was set aside completely. S1 then allowed "30 min by any means", so a stay 40 min on foot and 17 min by transit got in. The keyword reader also read plain "walkable hotel" as a guess (soft).
  2. A "near …" phrase made the keyword reader skip the walkable words. So "a walkable hotel near the city center" lost the wish.
- **Fix, following R61 and decisions #57/#58:**
  - **Walking only.** The walkable check, its fallback and every walkable phrase use minutes on foot.
  - **Per-trip limit.** The limit lives on the brief (`toggles.walkable.max_walk_min`). The config default (15) applies when it isn't set.
  - **Soft fallback.** The fallback ceiling is 2× the trip's limit, at most 45 (15 → 30; "very walkable" at 10 → 20).
  - **No new keyword rules.** The Claude template gets `prefs.walk_max_min` (5–45, -1 = not said) and `prefs.walk_said` ("" = not said), plain and required. The prompt carries the meaning ("very walkable" ≈ 10) and R61's read/soft/inferred wording. The keyword reader only lost its "near" bug; its words and marks are unchanged.
- **What the traveler sees:**
  - The chip reads `Walk to Chiado · up to 10 min (you said "very walkable")`, or `… · up to 15 min` with the default.
  - With Walkable on, every stay shows its walk in the comparison, the Stay table and the Journey. The Stay row leads with it: "Hotel · 9 min walk to Chiado".
  - If the traveler named the place another way, the row adds `Chiado = the centre / main sights; you said "touristy areas"`.
  - The soft note: "No stays within a 15 min walk of Chiado for your dates; showing stays up to a 30 min walk."
- **R8 rows when Walkable blocks:** "Allow up to a 30 min walk from Chiado" (`walk_wider`, which goes to the trip's ceiling) comes first. "Allow stays up to 30 min by transit from Chiado" (`walkable_off`) comes second. That second row keeps Walkable on with `transit_ok`, so the stay still shows "about 40 min walk, about 17 min by transit". Good to know then says "Not walkable: about 40 min walk to Chiado".
- **Config:** `version` is 2026-11-20.3. New defaults: `walkable_fallback_ratio` 2 and `walkable_fallback_max_min` 45.
- **Cost:** none. No new calls; the schema still has 0 unions and 0 optional properties.
- **Tests:** 247 pass, both normally and without `.git`/`docs`/`agents`/`dist`. `tsc` and `next build` pass. One run before my changes had a timing flake in the PM-11 retry test, which passed on rerun.

## Files
- `config/good-criteria.json`
- `src/curation/checks.js`: `walkLimit`, `walkCeiling`, the walkable check, and the `walk_shown` / `not_walkable` flags.
- `src/curation/engine.js`: `widen_walk` and `set_toggle_value` relaxations, the `prefer` rank and the note numbers.
- `src/curation/present.js`: walk text, `anchorAbout`, `walkChipText`, the Not walkable warning, Stay row lead and the applied-note text.
- `src/curation/journey.js`: walk minutes in the free-day row.
- `src/intake/parse.js`: the "near" bug only.
- `lib/intake/schema.ts` and `lib/intake/index.ts`: `prefs`, the prompt, and the mapping with bounds.
- `lib/validate.ts`: `max_walk_min` 5–45, `transit_ok`, `said`.
- `src/ui/app.js`: the walkable chip and its menu label only (Check your trip chips); nothing on the Plan page.
- Tests: `tests/r4.test.js` and `tests/phase1/r4.test.ts`.

## Known issues / for the PM and PL
- **AC124 and decision #58 disagree** about the keyword reader. AC124 asks the keyword reader to read "walkable hotel" and "within walking distance" as hard. #58 says not to grow `parse.js`. I followed #58: the Claude reading meets AC124, and the keyword fallback still reads "walkable hotel" as a guess, which now falls back only to a 30 min walk. PM: please amend AC124's "keyword reader" part.
- **Chip editing:** the chip's menu still offers "walk" or "within 30 min". There is no stepper to type another number yet, so a changed limit comes from the text or a one-tap row.
- **"The centre / main sights"** is one generic line for every city's anchor. Loop 10's per-city area list should replace it.
- **The validated server brief drops `anchor.said`** (as before), so `anchorAbout` shows on the page from the browser's brief, not from the server's copy.
- **`dist/` prototype was not rebuilt**; the PL rebuilds it on merge.

## Next
- PL: merge and deploy, then run one live T1 with "hotel close to touristy areas, luxury, very walkable". Check the chip (`up to 10 min (you said "very walkable")` if the model sets it), the Stay row lead, and the "Chiado = …" line.

## R61-F1 follow-ups (2026-11-19)
- **AC124 (Claude part):** `tests/recorded/anthropic-intake-walkable.json` holds one Claude reply per text: (a) "walkable hotel", (b) "within walking distance of the city center", (c) "very walkable" and (d) "ideally walkable", and (e) "we love walking".
  - They are **hand-made** to the R61 prompt in the API's wire form, not live recordings. The PL should replace them with live replies on the next run of these texts.
  - `tests/phase1/r4.test.ts` reads each one through `readTrip`. It checks (a)–(c) hard, (b) anchor Chiado `read`, (c) limit 10, (d) soft and (e) inferred.
- **Prompt:** I dropped the old anchor line that said walkable is "read"/"inferred" if they want to walk there. That line now points to the R61 walking rule.
- **Walk chip menu (AC126c):**
  - The menu lists the presets: "Up to 5 / 10 / 15 (our usual) / 20 / 30 min walk".
  - The trip's value is marked current with its quote ("(you said "very walkable")"). A value that isn't a preset (e.g. 12) gets its own row, in order.
  - The last two rows are "Up to 30 min by transit" and "Any distance (no walk check)".
  - A pick sets the toggle (`set`, hard), and the chip reads `Walk to Chiado · up to 20 min (you set it)`, solid. The run then uses 20, and the longer-walk row goes to 40.
  - There is no number input. The rows use the existing chip menu (`menuitem`, ↑ ↓ / Enter, ≥ 44 px), so I didn't re-measure them in a browser.
- **Code:** `walkMenuItems` and `WALK_PRESETS` in `present.js` (the menu is pure and tested); `app.js` only renders those rows.
