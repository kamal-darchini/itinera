# Critic score in code (roadmap #8)

_Engineer · 2026-11-20 · Not deployed_

## Summary
- **Every finished run now gets a critic score.** `critic_score` is a number from 0 to 1 for the plan set, and `critic` holds every part of it. Cached answers (roadmap #1) and 2-city runs get one too. It is plain code with no LLM call, and it never changes a search or a plan.
- **`npm run rl:report` prints the critic score against the traveler's rating.** It shows the average critic score per rating (1 to 5), Pearson and Spearman, and one row per rated run with its parts. Sample runs are counted apart. It is read-only.
- **Cost:** none. No provider call and no Anthropic call. Against Firestore, the report makes one read per run listed (at most `--limit`, 200 by default) and makes no writes.
- **No UI change.** I didn't change `app.js` or `present.js`; the critic only imports `planWarnings` from present.js.
- **For Kamal:** nothing to decide. The weights are a first guess (critic-v1), and the report is how to test them once ratings come in.

## The score (`src/curation/critic.js`, critic-v1)
| part | weight | value (0–1) |
|---|---|---|
| checks | 0.35 | share of plans that pass every check (closest plans, #65, don't) |
| honesty | 0.25 | of what the page must say for this result, the share it says: live check failed, wish set aside, over budget, why fewer than 3 plans, why no plan, a closest plan's misses named, 2-city one-way pricing. If nothing is required, the value is 1. |
| caveats | 0.20 | 1 / (1 + caveats per plan). 1-city uses the page's own `planWarnings`; 2-city uses its caveats plus unconfirmed wishes. |
| spread | 0.10 | (max − min) / min of the plan totals, full at 25%. This assumes the options should be a real choice; ratings will show whether that's right. |
| intake | 0.10 | 1 when Claude read the trip; 0 for keywords or no linked intake |

- With no plan at all, checks, caveats and spread are 0.
- The score is the weighted sum, rounded to 3 decimals.
- Same input, same score: no clock and no randomness. The engine result and its share-link snapshot give the same score, so old runs can be scored offline.

## Wiring
- `lib/run-log.ts` `criticFields()` adds `{ critic_score, critic }` to `finishRun` in the 1-city path, the 2-city path and cache hits. It never throws; a failure logs a warning and records null.
- `lib/store/types.ts`:
  - `RunRecord.critic` holds the version, score and every part with its value, weight and details.
  - The Store has an optional new method, `listRuns(limit)`. The memory store sorts by `created_at`. The Firestore store queries `runs` ordered by `created_at` desc with a limit. That query uses the automatic single-field index, so no new index or resource is needed.
- `scripts/rl-report.mjs` options:
  - `--file runs.json` reads an export: an array of runs, or `{ runs }`.
  - `--limit N` sets how many runs to read.
  - `--json` gives machine-readable output.
  - With no file, it uses the configured store. On Kamal's Mac: `ITINERA_STORE=firestore GOOGLE_CLOUD_PROJECT=itinera-514907 npm run rl:report` (read-only).
- **Rated runs from before this change:** if a rated run has no critic score, the report scores it from its snapshot, or from an inline `result` in a file. It only shows that score and never saves it.
- `tests/recorded/runs-rated.json` holds 7 hand-made runs for the offline report (one sample, one unrated). They are not from live runs.

## Tests
`tests/phase1/critic.test.ts` (10 tests, stubs only):
- (a) Two identical runs give the same critic, and the share-link snapshot scores the same as the engine result.
- (b) All 5 parts are logged with value and weight, and the score is their weighted sum.
- Intake: keywords or no linked intake scores 0.1 lower than Claude.
- No plan gives 0.25 (only the honesty part, for naming why).
- Hand-made results:
  - spread is full at 25%;
  - a live check that failed without its note is caught;
  - fewer than 3 plans without a reason is caught;
  - closest plans with an unnamed miss are caught.
- Cache hits and 2-city-shaped results get a score.
- Pearson and Spearman are checked, including ties.
- The store report keeps only live, rated, scored runs.
- (c) `rl-report.mjs --file tests/recorded/runs-rated.json` runs offline, in text and JSON. With no store configured, it says there's nothing to compare.
- An old run is scored from its inline result, and the file is left unchanged.

`tests/phase1/l7t2.test.ts`: two lines changed, from "critic is null (no critic yet)" to "critic is a number".

`npm test`: 415 pass. Also run the image-build way: 415 pass. `npm run typecheck` is clean.

## Open points
- The weights and the 25% spread are guesses. Re-weight them once there are about 20 or more live ratings. The report says "too few to trust" below 20.
- In 2-city mode, caveats are only `plan.caveats` and unconfirmed wishes, not the full page list. Making them match would mean a 2-city helper in present.js, which is another engineer's area.
- The report reads the newest `--limit` runs. Rated runs older than that are left out. Raise `--limit` to include them; each extra run costs one Firestore read, inside the free tier.
