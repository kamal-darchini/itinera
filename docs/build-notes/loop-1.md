# Build notes: Loop 1 (more options, hotel class, a clearer flow)

_Engineer · 2026-11-19 · PM items L1-1, L1-2, L1-3 · Designer changes #1–#4 (`docs/design/loop-1-flow.md` §4) · spec R16–R21, AC35–AC46 · decision #42_

## Summary
- **More comfort plan** (R18–R19): the Lowest price flight with the good stay that has the most stars, then the best reviews, then the lower price. Its cap is the budget when one is given, else 1.3× (`config plans.comfort_cap = "budget"`; set it to `"ratio"` for Q7 option b). The +1★ / +0.5 review gaps are in config too. At most 2 alternatives, in the order Fastest, Best located, More comfort (More comfort first when a hotel class is asked); a duplicate flight + stay is shown once under the earlier name.
- **Hotel class** (R16, R21): LiteAPI `stars` (already in `/data/hotels`, no new call) and the sample fixtures now give each stay its class; 0 or absent = "Class not listed", never estimated. Both the keyword parser and the Claude intake read "N-star" (read), "luxury" (4★, inferred) and "cheap hotel" (budget stay). New toggle `hotel_class` with the inferred fallback (AC38a) and two R8 relaxations ("Allow N−1★ and up", "Any hotel class").
- **Nothing silently dropped** (R17): wishes we can't check ("boutique", "quiet", "rooftop pool", "sea view"…) are kept in `brief.wishes` and shown, quoted, under "Not used in the search yet" on Check your trip, with the intake agent's note.
- **One "why only N plans" block** (R20 + Designer #1) under the Plans title: the R20 sentence, the counts line and "See what we checked". The old per-type notes under the table are gone. Rows reordered: total, why, price source, "See this plan →", then Details (incl. the new Hotel class row). Swipe hint only when the table overflows.
- **Fewer taps** (Designer #2): T2-like briefs (nothing to ask, guess or flag) go straight to the search; the answer to the last question starts the search (T1: 2 taps).
- **Copy pass** (Designer #3): "Cheapest good" → "Lowest price" in all UI copy (internal key stays `cheapest`), "Good to know", "See this plan →", "Swap in…", new titles, Searching heads, chip legend → one line.
- **Cost:** none. No new provider call, no deploy, no paid API used (fixtures only). Tests: 144 pass (118 before), also as the image build runs them; `npx next build` passes.

## What changed (files)
| Area | Files |
|---|---|
| Rules (config `2026-11-19.1`) | `config/good-criteria.json`: `plans.comfort_cap`, `comfort_min_extra_stars`, `comfort_min_review_gain`; relaxations `hotel_class_lower`, `hotel_class_off` |
| Picking | `src/curation/pick.js` (`pickMoreComfort`, `comfortCap`, `alternativeOrder`, `pickPlans` returns `fewer` with reasons and `qualified`) |
| Engine | `src/curation/engine.js` (hotel-class fallback, `result.fewer`, `result.qualified`, `result.class_fallback`, `lower_toggle` relaxations) |
| Checks / normalize | `src/curation/checks.js` (`T_hotel_class`), `src/curation/normalize.js` (`stars`) |
| Presentation | `src/curation/present.js` (`fewerLine`, `countsLine`, `uncheckedNotes`, `classText`, More comfort "why", row order, new titles) |
| Intake | `src/intake/parse.js` (`findHotelClass`, `findWishes`, "very walkable" = read, `briefGuesses`, `tripNeedsCheck`); `lib/intake/schema.ts` + `lib/intake/index.ts` (Claude: `hotel_class`, `unchecked_wishes`) |
| Validation | `lib/validate.ts` (hotel class checked; old pages without it get the default; wishes sanitized) |
| Providers / fixtures | `lib/providers/liteapi.ts` (`stars`), `src/search/sample-adapter.js`, `fixtures/sample-offers.json` (stars per stay) |
| Page | `src/ui/app.js`, `src/ui/styles.css`; `dist/itinera-prototype.html` rebuilt |

## How each AC is tested
| AC | Test (file › name) |
|---|---|
| AC35 | `tests/loop1.test.js` › AC35a, AC35b/c (keyword parser); `tests/phase1/loop1.test.ts` › AC35 schema/prompt, AC35a Claude readings, invalid reading → keywords |
| AC36 | `loop1.test.js` › AC36 (notes quoted; same toggles, plans and drops as without them), R17 "And N more"; `phase1/loop1.test.ts` › AC36 Claude wishes |
| AC37 | `loop1.test.js` › AC37 |
| AC38 | `loop1.test.js` › AC38a (fallback note + How we picked), AC38b (no plans; both relaxations with count and price; applied the way the page does) |
| AC39–AC40 | `loop1.test.js` › AC39, AC40, AC40 (config `ratio`) |
| AC41 | `loop1.test.js` › AC41 (a)–(d), incl. "Over your budget by $200" on the total |
| AC42 | `loop1.test.js` › AC42 (a) and (b) |
| AC43 | `loop1.test.js` › AC43 |
| AC44 | `loop1.test.js` › AC44a (T1-shaped, exact line, no old notes), AC44b, AC44c; R20 "within your budget" only when the cap blocked Fastest |
| AC45 | `phase1/loop1.test.ts` › AC45a (real LiteAPI recording → 4, 5, 4); `loop1.test.js` › AC45b |
| AC46 | `loop1.test.js` › AC46 (Denver sample: AC18/19/29/31, swaps, "Sample data", totals unchanged) |
| Flow | `loop1.test.js` › Flow (T2 skips Check your trip; T1 one question; a wish shows the screen) |

Also checked by hand in headless Chrome at 400 px and 1280 px on the prototype (T1, T2, Denver, "boutique" trip): no console errors, no page-wide horizontal scroll at 400 px, swipe hint only at 400 px, "See what we checked" opens How we picked, T2 goes straight to plans, T1's week tap starts the search.

**Existing tests changed** (spec or approved copy changed, nothing else): plan label "Cheapest good" → "Lowest price" in `picking`, `sample-routes`, `phase1/orchestrator`, `phase1/unlinked-stays`; titles "Three ways to go." / "One plan passed every check."; Lowest price "why" copy ("Lowest total. Trade-off: …"); comparison row order and labels (+ Hotel class row, "Good to know", "Price source"); AC17 `fewer` now lists the More comfort reason too; Denver → Mexico City now shows Lowest price + More comfort (4★ Condesa Park, $854) with one R20 line instead of two notes.

## Decisions I made
- **R20 line vs Designer block:** the PM's single sentence ("Only 2 plans: …") is the block's lead line; the Designer's separate head ("Why only two plans") is dropped as it would repeat it. Counts line and "See what we checked" kept. (Brief: PM sets content, Designer sets placement.)
- **"within your budget" vs "for up to 30% more":** the phrase names the cap that actually applied (the tighter of budget and 1.3×), so it is never false. For real T1 (≈$2.6k lowest, $4k budget) Best located's cap is 1.3×, so the line will say "for up to 30% more". The AC44a fixture is built so the budget is the binding cap, matching the AC text. Fastest adds the phrase only when the cap blocked a 2 h faster flight (spec); I also use "for up to 30% more" there when there is no budget.
- **Over-budget Lowest price:** R20 line "Only 1 plan: it is over your budget by $X, so no other plan fits within it." (spec says R20 must say so; no wording was given).
- **Unlisted class counts as 0 stars** when ordering More comfort, so a listed 4★ beats an unlisted stay; the "why" says "4★, 8.7/10 vs class not listed, 9.1/10".
- **Skip rule:** Check your trip is skipped only when there are no questions, no guesses, no notes and no R17 wishes, so a flagged wish is always seen before the search. The intake agent's own note does not block the skip.
- **"Not used in the search yet"** shows the spec's R17 sentences under the Designer's head line ("…Plans are picked on price, location, reviews and hotel class.").
- **Hotel class control:** a chip (when on or budget) with the Any / 2★–5★ / Budget menu, plus a select in More options, following the toggle chip pattern. For the Designer to review.
- **"very / should be walkable"** reads as `read` (AC35a); "walkable neighborhoods" stays `inferred`.

## Known gaps
- `scripts/check_prototype.py` (manual Playwright check, not in `npm test`) still expects the old copy and the old 3-tap flow; Playwright isn't installed here, so I didn't rewrite it blind.
- The keyword parser's wish list is fixed (`WISHES` in `parse.js`); the Claude intake catches the rest. Activity wishes ("we love food") are not flagged by keywords.
- Designer #5/#6 (phone rail chips, "How we pick" in the phone nav, 44 px pass) not in this loop.
- `tests/recorded/liteapi-data-hotels.json` (doc-shaped, pre-sandbox) has no `stars`; only the real recording does.

## For the PM to file
- R20 wording when the 1.3× cap (not the budget) is binding: confirm "for up to 30% more" is right for T1.
- Over-budget R20 sentence copy (above) for Designer/PM review.
- Update `scripts/check_prototype.py` to the Loop 1 copy and flow (P2).
