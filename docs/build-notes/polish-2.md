# Polish 2: build notes

_Engineer · 2026-11-20 · Builds what `docs/design/polish-1.md` left for Polish 2, then an own "Apple-grade" pass on the 1-city and 2-city flows. Sample data only, no paid calls, nothing deployed._

Screenshots are in the session scratchpad under `ui-audit/`, at 400 and 1280 px, light and dark:
- `p2-before/`: the Polish 1 build.
- `p2-after/`: this build.

The files are named `<case>-<width>-<theme>-<screen>.png`. `lis` is the Lisbon trip, `np` is the Osaka no-plan case, `mc` is the 2-city trip (`?multicity=1`). Crops for the journey fix are in `ui-audit/crops2/`.

## Part 1: the items left for Polish 2

| Item | What changed |
|---|---|
| **P1-11 type** | Every remaining `font-size` between the tokens block and the Polish 1 block now uses the type scale (109 declarations): 10/11/12 → `--fs-micro`, 13 → `--fs-meta`, 14/15 → `--fs-ui`, 16 → `--fs-body`, 18 → `--fs-lead`, 20 → `--fs-title`, 22 → `--fs-h3`, 44 → `--fs-h2`, and the 32 px phone title → 30 px. The 19 px logo mark is exempt (it uses the `font:` shorthand). Sub-heads (`.fother h5`, `.salts h5`, `.nearfl h3`, `.tlcap`) are 16/500. Section heads are 24/400. |
| **P1-12 spacing** | Every remaining padding, margin and gap is on the 4/8 grid (159 values): 6/7/9/10 → 8, 11 → 12, 14/18/20 → 16, 22/26 → 24, 28/30/34/36 → 32, 44 → 48. The phone gutter is now 16 px. `.sheetbox` padding is 32/32/24 (phone 24/20/20, radius 20). Durations use the motion tokens (11 of them). |
| **P1-13 pressed states** | The rest of the controls now have a pressed state: text links, "View on …", the Home starters, nav links, More/Fewer options, date cells, month arrows and switches. A disabled button doesn't shrink when pressed. |
| **P1-17 Plans foot** | The price key and the totals note are now one 13 px paragraph, max 64ch. **The words are unchanged** (the price key is an honesty label, §5), so only the form changed, not the doc's shorter copy. An empty "Good to know" cell shows "—" (screen readers hear "Nothing to flag"). |
| **P1-20 Home** | The headline is one tone at `--fs-display` (it was 104 px, now 77 px at 1280). The lede is `--fs-lead` with a 36em measure. The side notes line up with the sheet's first line, not its foot. The textarea is 120 px tall (phone 150). |
| **P1-21 dark elevation** | The sheet and the panel sit on `--shadow-2`; popovers and the Book drawer sit on `--sheet-2` + `--shadow-3` (from Polish 1). In dark mode the raised layers now read as raised. |

## Part 2: own pass (8 fixes)

| # | What a careful designer would notice | Fix | Before → after |
|---|---|---|---|
| 1 | **Durations broke across lines in prose**: "Fly TP 1948 to Porto (55 / m)" in the Journey, and the same risk in the "why this plan" line. | `nwText()` keeps every "N h NN m", "N m", "N min" and "h:mm am" on one line in Journey rows and the why line (1-city and 2-city). Copy is unchanged. | `crops2/mc400-before-journey.png` → `crops2/mc400-after-journey.png` |
| 2 | **The "View on …" underline floated about 20 px below the text** on phones, because a 1 px bottom border sat on a 44 px tap box. Its hover also turned terra, which breaks the Polish 1 accent rule. | A real text underline at a 4 px offset, ink on hover. The 44 px tap area is unchanged. | `p2-before/mc-400-light-04-plan.png` → `p2-after/…` (Flights and Stays) |
| 3 | **Off switches were invisible in dark mode** (a mist track on a near-identical sheet). | The off track uses `--line-strong` in dark. | `p2-before/lis-400-dark-02-trip.png` → `p2-after/lis-400-dark-02-trip.png` |
| 4 | **A Polish 1 regression: "Near Chiado (Lisbon)" and "Near Ribeira (Porto)"** each took a full 44 px row on Check your trip (2-city), because the "Assumed" fix applied to every default chip. | Only the Assumed line (`[data-defaults]`) takes the full row. | `p2-before/mc-1280-light-02-trip.png` → `p2-after/…` |
| 5 | **The two 2-city stay sheets looked identical**: there was no city head, "Lisbon · Miradouro Suites" repeated the city inside the name, and the label read "To your place" (1-city says "To Chiado"), with "to Chiado" repeated in the subline. | Each stay sits under its city (a 24 px head). The name drops the city prefix. The label is "To Chiado" / "To Ribeira", and the subline keeps "our estimate". The view-model only gains an `anchor` field; the data is unchanged. | `p2-before/mc-1280-light-04-plan.png` → `p2-after/…` |
| 6 | **How we pick: the plans table's first column said "Check"** over Lowest price, Fastest and so on. | The column head is now "Plan". The same fixed 180 px column as the other tables. | `p2-before/lis-1280-light-06-how.png` → `p2-after/…` |
| 7 | **The 2-city Bags cell said "(our estimate)" three times** in one line. | When every leg is our estimate: "Our estimate: To Lisbon $70 · To Porto $65 · Home $70". With mixed types, each estimated leg is still tagged. The label words are kept. | `p2-after/mc-1280-light-03-plans.png` (Bags row) |
| 8 | **The 2-city "Good to know" cell repeated "fare excl. bags" per flight**: "Flight to Lisbon: fare excl. bags, overnight · Flight to Porto: fare excl. bags · Flight home: fare excl. bags". | When every flight has it: "All flights: fare excl. bags · Flight to Lisbon: overnight". | `p2-after/mc-1280-light-03-plans.png` (Good to know row) |

## Tests changed (only where this build changes markup or copy)
- `tests/loop3.test.js:136`: `.hint.above` margin moved onto the grid (14/−6 → 16/−8).
- `tests/loop6.test.js:72`: the why line renders through `nwText`.
- `tests/loop8.test.js:101, 130, 149`: the bags subline may lead with "Our estimate:"; "All flights" is a valid warning lead; the stay sheet label is `To <anchor>`.

`npm test`: **360 pass, 0 fail** (the build test included), both normally and the image-build way (without `.git`, `docs`, `agents`, `dist`).

## Check
- 12 runs (3 cases × 2 widths × 2 themes): no console errors, `scrollWidth − innerWidth = 0` on every screen, and 0 all-caps elements.
- Book still opens on screen with focus on its lead line (1280: y 508–793 of 900; 400: y 134–753 of 860), and Esc closes it.

## Notes
- "Plan it" on an empty Home sheet stays at 40 % opacity. A disabled-state redesign is a Designer call.
- The Searching screen passes too quickly with sample data to capture, so its loading state wasn't re-audited.
