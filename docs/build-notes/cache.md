# Same search, no new spend (roadmap #1)

_Engineer · 2026-11-20 · Not deployed_

## Summary
- If the same live search finished in the last 3 h, its saved result is shown again. That means **0 Ignav, LiteAPI or Claude-layout calls**, and the daily search cap isn't used. The intake reading (`/api/trips`) still happens as before.
- The page shows the existing line "Prices checked Nov 20, 3:12 pm, may have changed. · Check prices again". **Check prices again** sends `fresh: true`, which skips the saved result and runs one normal search, counted against the caps.
- Single-city and 2-city trips both work this way.
- **Cost:** each repeat saves about 3 Ignav calls, 6 LiteAPI calls and 1 Haiku layout call. Each kept search adds one small Firestore write; each search adds one read, and a hit adds one more. No new cloud resource: the entries live in the existing `run_results` collection.
- **For Kamal:** nothing to decide.

## How it works
- **Key.** `lib/result-cache.ts` `briefKey()` is a sha256 of:
  - the brief with `text`, `today`, `reader`, `questions` and `ai_questions` dropped; every other field is kept with its mark (cities, dates, party, cabin, budget, anchor, toggles, prefs, wishes);
  - the config version, the tapped relaxations, the sources (live or sample, and which flight, live-check, stay and upgrade source) and `K_REVISION`, so a new deploy starts clean;
  - `CACHE_VERSION`, to bump by hand if the saved result's shape changes.
  The JSON is written with sorted keys, so field order doesn't matter. A rewording that reads the same is the same search.
- **Store.** `run_results/brief_<key>` = `{ key, run_id, checked_at }`, which points at the share-link snapshot `run_results/<run_id>`. The store gains `saveBriefCache` and `getBriefCache` (memory and Firestore). A doc id is a lookup by key, so no index is needed.
- **Orchestrator.** `runSearch` checks before the cost guard, for both the 1-city and 2-city paths.
  - **Hit** (younger than `ITINERA_RESULT_CACHE_MIN`, 180 by default): it writes a run with `cache: 'hit'`, `cache_of: <run that searched>`, one `cache` step, and cost calls all 0. The page gets the saved result, with `run_id` = the run that searched (its share link) and `cached: { checked_at, of_run }`.
  - **Miss:** a normal search, logged as `cache: 'miss'` and `brief_key`, plus `fresh: true` when it was asked for. After the snapshot is saved, the key points at this run.
- **What is never kept:** sample data (no key at all); a run where the live check, the better-cabin search or any stay window failed (it may load next time); failed runs; and results too big for a snapshot. `ITINERA_RESULT_CACHE_MIN=0` turns the cache off.
- **Page.** `backend-remote.js` posts `fresh` and returns `cached`. `app.js` changed in two places only: `startSearch({ fresh })`, and on `res.cached` it sets `S.checkedAt` from the saved time with `S.reopened = true`, so the existing stale line and button show. Check prices again calls `startSearch({ fresh: true })`.
- **Route.** `POST /api/search` passes `fresh: true` through, when it's sent exactly as `true`.

## Tests
- `tests/phase1/cache.test.ts` (stubs, no network):
  - (a) the same brief within 3 h makes 0 provider calls (the AI layout is on for this check), logs `hit`, gives the same plans and checked time, keeps the share link and leaves the search counter alone;
  - a rewording is a hit;
  - (b) a change to dates, party, children, cabin, a toggle, budget, prefs, destination, config version, relaxations, sources or revision is a miss;
  - 3 h or older is a miss, and the new run replaces the entry;
  - (c) `fresh` always searches and is refused at the cap, while a plain repeat at the cap is still a hit;
  - sample, the switch at 0 and a failed live check are never kept;
  - 2-city: a hit has 0 calls and no search counted, and a different split of nights is a miss.
- `tests/cache-ui.test.js`: the remote backend posts `fresh` only when asked and passes `cached` through; the `app.js` wiring.
- `npm test`: 396 pass, also when run as the image build does it. `tsc --noEmit` is clean.
- `dist/itinera-prototype.html` wasn't rebuilt in this branch, to avoid a conflict with the closest-mode work in `app.js`. Rebuild it after the merge. The prototype's local backend ignores `fresh`.

## Notes
- A hit points the page at the run that searched, so a later rating (#7) lands on that run. The hit's own run record says `cache_of`.
- A result with 0 plans that finished cleanly is kept too (the same inputs give the same answer). Check prices again is always one tap away.
