# Share link: save and share a plan

_Engineer · 2026-11-20 · Not deployed_

## Summary
- Every finished search now has a stable link, `#/trip/<run_id>`. Opening it reopens the Plans page from the stored run, with **no new search and no paid call**. `#/trip/<run_id>/plan/<key>` opens one plan.
- After a search, the address bar moves to `#/trip/<run_id>`, so a reload or a copied URL works.
- Plans and Plan have a quiet **Copy link**. It shows a subtle "Link copied", or "Couldn't copy. The link is in the address bar." if the browser refuses.
- A reopened trip shows "Prices checked Nov 20, 3:12 pm, may have changed." and a primary **Check prices again**, which runs one new search with the same brief and relaxations and is counted like any search.
- A link that is missing, unfinished, failed or wasn't kept gets a calm block with **Plan a new trip**.
- **Cost:** none per reopen. Each finished search adds one Firestore write (`run_results/{id}`), and each reopen adds two reads. That fits inside the free tier. No new cloud resource is needed; it's a new collection in the existing database.
- **For Kamal:** nothing to decide now. If the service ever goes public (gate #2), the list below applies first.

## What was built
- **Server.** `lib/trip.ts` has `saveSnapshot`, which stores the serialized result after the plans (and any AI layout) and before the run is marked done. If the result is over 900 KB it isn't kept, and a failed save never fails the run. `readTrip` returns 200 with the result, 404 `missing`, or 409 `unfinished`/`failed`/`not_kept`.
  - The store gains `saveResult` and `getResult`, in memory and in Firestore (`run_results/{runId}`, one JSON string).
  - Route: `GET /api/runs/:id/trip`. `GET /api/runs/:id` is unchanged.
- **Page.**
  - `src/ui/share.js` holds the pure parts: `parseRoute`, `plansHash`/`planHash`, `shareUrl`, `pricesCheckedLine` (viewer's time zone; the year shows only if it differs), `copyText` (Clipboard API, then an `execCommand` fallback; never throws), `copyFeedback` and `tripUnavailable`.
  - `src/ui/app.js` handles routing through `parseRoute`. It adds `openTrip` (a skeleton, then `loadRun`), `useStoredRun` and the trip bar, plus one delegated click listener for Copy and Check prices again.
  - A reopened page never applies a late layout. Undo shows only when there is something to undo.
- **Backends.** The remote backend's `loadRun` calls `GET /api/runs/:id/trip`, and `search` now returns `runId`. The local (prototype) backend keeps runs in the tab (memory plus sessionStorage) as JSON, so it uses the same reopen path.

## Tests
- `tests/share-link.test.js`: route parsing, links, the stale-price line, the copy action and its fallback, the calm messages, and a prototype reopen with no search.
- `tests/phase1/share-link.test.ts`: a sample search in the memory store reopens with the same plans and its checked time, with zero network calls and no change to the search counter. It also covers missing, unfinished, failed and unkept runs, and the size guard.
- `tests/polish3.test.js`: the late-layout guard check now reads `!onPlansRoute()`, which also covers `#/trip/<id>`.
- `npm test`: 379 pass, also when run as the image build does it. `tsc --noEmit` is clean, and the prototype rebuilds.
- Headless check (CDP script in the scratchpad, `share.mjs`) at 400 and 1280 px, light and dark: search, Copy link ("Link copied"), reload to the reopened Plans page, Plan, and a missing trip. There were no console errors and no horizontal overflow. `scripts/check_prototype.py` wasn't run, because Playwright for Python isn't installed on this Mac.

## Known issues
- Runs from before this build have no stored result, so their links say "This trip can't be reopened."
- In the prototype, a link works only in the tab that ran the search.
- Swaps ("Change flight / stay") aren't part of the link. A link reopens the plans as the search returned them.

## Before going public (gate #2)
- The run id would become a bearer secret (it's a random UUID, which is fine), but `/api/runs/:id` exposes the whole trace and cost. Keep that one admin-only, and serve only `/trip` publicly.
- `/trip` returns the traveler's raw text and brief. Decide whether shared links show them; otherwise drop `text`.
- Add rate limiting on `/trip`, `cache-control: private` (it's `no-store` today), and an expiry for `run_results` (a Firestore TTL policy).
- Check prices again on someone else's link spends the daily cap. That's fine behind the existing caps, but it needs per-visitor limits once the service is public.
