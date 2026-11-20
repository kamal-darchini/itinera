# Build notes: Loop 10 (AI interpretation, backend)

_Engineer A · 2026-11-20 · Spec §2.12 R63–R68, AC130–AC140 · decisions #57, #58 · builds on C's R61 walk fields_

## Summary
- **R63 template.** The Claude reading has one `prefs` object with plain, required fields only: `-1` / `""` / `false` = not said.
  - Fields: `stay_max_min`, `area`, `max_stops`, `journey_ratio`, `max_layover_min`, `any_hour`, `min_review`, plus C's `walk_max_min`. Each comes with its quote (`*_said`).
  - Two more, needed by the ACs: `checked_bag` (`""`/`yes`/`no`, for "carry-on only" / "bringing skis") and `short_connections_said` (for the row-11 safety note).
  - The meaning lives in the field descriptions and one prompt line ("interpret, never word maps"). That line also covers hotel class, the date window, toggle strength and times.
  - Schema: 0 union types, 0 optional properties. The prompt grows by about 850 tokens over the pre-Loop-10 request (estimated at 3 characters per token; AC140 checks ≤ 1,000).
- **R64 bounds (`src/curation/prefs.js`).**
  - A value without its quote is ignored.
  - Out of bounds falls back to our usual value, with a note ("We used our usual connections of up to 5 h.").
  - An area must be one of the city's named areas. `places.json` gets new `areas` with hand-entered coordinates for Lisbon, Porto, Osaka and Mexico City. The model never supplies coordinates. An unknown area gives "We measure distances to Chiado, not "eiffel tower", for now."
  - An impossible or 62+-day date window falls back to the keyword reading of the dates, with "We used our usual reading of your dates."
  - The F3 minimum connection is a safety floor: asking for less only adds the 60 / 90 min note.
- **R65 effective thresholds.** `effectiveConfig()` overlays the trip's prefs on the config defaults once per run, marked `_effective`, in both `runCuration` and `runMultiCuration`.
  - The prefs set S1, F1, F2, F3 max, F4 (any hour) and S2 score. The S2 review count stays.
  - Relaxation rows are offered only when they loosen the trip's own value: a trip that allows 8 h never sees "up to 6 h".
  - The F3 cause line says "over 3 h" for a 3 h trip limit, and R20 uses the run's thresholds.
  - "Carry-on only" and "bringing skis" switch the checked-bag assumption off and on.
  - A named area moves distances: LiteAPI measures from the area's coordinates, and the sample adapter re-measures sample stays the same way.
- **R66 view models, not rendered yet** (they go after B's loop 8, per your order):
  - `prefChips(brief)`: "Connections up to 8 h (you said "…")", outlined; "(you set it)" when solid; "(read by keywords)" for the keyword reader.
  - `prefMenu(key, …)`: nearby values plus "Our usual (300)".
  - `prefLines()`: How we picked lists each limit that differs from our usual one, and already appears in `howWePicked().summary`.
  - `setBriefField(b, 'pref:<key>', value | null)` sets a pref from a chip menu; null clears it.
- **R67.** `brief.reader` is `claude` or `keywords`. With a Claude reading, its fields replace the keyword ones. With keywords only, the existing maps apply, and the chips say "(read by keywords)".
- **R68.** One Claude call per reading, unchanged. Each run's record has a `prefs` step with the reader, the prefs (value, quote, source), the effective thresholds and `config.version`.
- **Validation:** `lib/validate.ts` sanitizes `brief.prefs` from the browser (types and bounds only), and looks the area up again in `places.json`.
- **Cost:** about +850 input tokens per reading, roughly $0.0001 at Haiku rates, within the caps. No new call or source.
- **Tests:** 298 pass (281 after the rev 00023 merge), also image-build style. `tsc` and `next build` pass.

## How each AC is tested
| AC | Test |
|---|---|
| AC130 | `tests/loop10.test.js` › AC130; `tests/phase1/loop10.test.ts` › AC130; `tests/phase1/schema-limits.test.ts` |
| AC131 | Walk is C's R61 (`tests/r4.test.js`, `tests/phase1/r4.test.ts`). Quote and bounds rules for the other prefs: `phase1/loop10` › AC131c/d |
| AC132 | `loop10.test.js` › AC132, AC132 (distances); `phase1/loop10` › AC132 |
| AC133 | `phase1/loop10` › AC133 (Claude quote; keyword fallback with "(read by keywords)" and the AI-unavailable note) |
| AC134 | `phase1/loop10` › AC134 |
| AC135 | `loop10.test.js` › AC135a, AC135b, AC135c–e |
| AC136 | `loop10.test.js` › AC136 |
| AC137 | `loop10.test.js` › AC137; `phase1/loop10` › AC137a |
| AC138 | Walk: C's tests. The keyword reader marking chips "(read by keywords)": `phase1/loop10` › AC133 |
| AC139 | `loop10.test.js` › AC139: view model and `setBriefField('pref:…')`. Page wiring follows the chip render (below) |
| AC140 | `phase1/loop10` › AC140 (1 call, prompt growth, run record) |

**Changed tests:**
- `tests/phase1/orchestrator.test.ts`: the trace starts with the new `prefs` step, and the live-check step is found by name.
- `tests/phase1/dates-window.test.ts`: an impossible window now keeps the Claude reading and uses the keyword dates with a note (AC134), instead of falling back to keywords entirely.
- `tests/phase1/r4.test.ts`: `prefs.required` includes the walk fields among Loop 10's.

## Decisions I made
- **The walk stays C's.** Its limit lives on the Walkable toggle (`max_walk_min`, `said`), C's check reads it, and Loop 10's `checkPrefs` skips it. The walk chip reads the toggle.
- **Two fields beyond the spec's 16** (`checked_bag`, `short_connections_said`) carry rows 14 and 11, which the 16 couldn't express. Both are plain types: no union, no optional property.
- **Relaxations:** a config row whose values don't loosen the trip's own limit isn't offered. When a row has several values (F4), only the ones that loosen are applied.
- **`prefs.js` joins the prototype build** (`scripts/build.mjs`), placed after `checks.js`.

## Not done here (next, after B's loop 8)
- **Rendering the pref chips and their menus in `app.js`** (R66): one generic render over `prefChips()` / `prefMenu()` / `setBriefField('pref:…')`.
- **Keeping set prefs through the R34 re-read** (AC139's last step): add `prefs` with `source: 'set'` to `reapplySet` in `app.js`. It's one line, but it's in B's area.
- **Per-city `area` for 2-city trips** (R65, multi-city): `anchorPoint` takes a city key, but the template doesn't yet ask for an area per city.
