# Rating UI (roadmap #7, RL)

_Engineer · 2026-11-20 · Not deployed_

## Summary
- **A quiet card after Plans.** It asks "How good were these options?", with 1–5 pills from "Not useful" to "Very good", and "Which would you book?", with each plan or "None of these".
  - Each tap saves on its own, so one tap is enough to rate.
  - "Not now" hides the card for that trip.
  - Once both questions are answered, the card folds to a one-line thank-you with **Change**.
  - It never blocks the page or moves anything above it.
- **New server flag, `ITINERA_RATING_OPEN=true`** (off unless exactly "true"). While it's on, the page may rate without `ITINERA_ADMIN_TOKEN`. While it's off, the token is required as before, and the page doesn't show the card. **It must be turned off before gate #2.** `/api/health` shows it as `rating_open`, and `deploy.sh` keeps it as one of Kamal's switches.
- **Logged on the run.** `rating` is `{ value, plan_key, at }` and `chosen_plan` is a plan key, `'none'` or null. A run on sample data can be rated and stays marked `sample: true`.
- **`npm run rl:report` reads both.** It adds a "would book" column per run and a "Which would you book: fastest 2 · none of these 1" line. `metricsFromRuns` gains `chosen_plan` counts.
- **Cost:** none. No paid calls; each answer is one Firestore write.

## How it works
- `lib/run-log.ts` `rateRun(…, opts: { open, fetchSite })`:
  - A valid token is always accepted.
  - Without a token, a request is accepted only when `open` is on.
  - In open mode, a request the browser marks `Sec-Fetch-Site: cross-site` (or same-site) is refused, as a CSRF guard. The page's own same-origin fetch passes.
- `checkRating` takes `rating` and/or `chosen_plan` (a plan key or `'none'`). Whatever isn't sent keeps its earlier value. The older `plan_key` field still works.
- **Routes.**
  - The rating route passes the flag and the `sec-fetch-site` header.
  - `/api/search` adds `rating_open` to its result event.
  - `/api/runs/:id/trip` adds `rating_open`, plus `rated: { value, chosen }`, so a reopened trip shows its earlier answers.
- **Page.**
  - `src/ui/rating.js` holds the markup and state as pure functions, tested in Node, and is in the build list before app.js.
  - `app.js` adds two S fields, one slot at the end of the Plans page, one branch in the shared click listener, and `onRateTap` / `redrawRateCard`.
  - `redrawRateCard` redraws only the card and keeps focus on the control that was tapped.
  - If a save fails, the answer is put back and the status says so (in terra).
  - `backend-remote.js` has `rate(runId, answer)`. The local prototype backend has no `rate`, so the card doesn't show there.
- **Accessibility.** Both questions are radiogroups. Each pill is a radio with an `aria-label` such as "4 of 5, good". Targets are 44 px, focus shows a ring, the status is announced politely, the card respects reduced motion, and it is hidden in print.
- **A cached answer (roadmap #1)** gives the page the run that searched, so the rating lands on that run.

## Tests
- `tests/rating.test.js` (5 tests): when the card shows, the tap states, failure rollback, the markup and its accessibility attributes, escaping, the folded and Change states, and the CSS and build list.
- `tests/phase1/rating.test.ts` (5 tests):
  - the flag's default and health;
  - token required while the flag is off;
  - the page allowed while it's on, and cross-site refused;
  - rating and choice each on their own, `none`, and bad input;
  - sample runs marked and left out of the report pairs;
  - the report and the metrics read `chosen_plan`.

`npm test`: 441 pass. `npx tsc --noEmit -p .` is clean.

**Checked live:** on a local `next dev` with sample data and the flag on, a reopened trip showed the card. A POST with `same-origin` was saved, one with no header was saved, `cross-site` got 403, and the card then showed as answered. I didn't drive the pill taps in a browser; the tap logic is covered by the Node tests.

## Open points
- **The flag must be off before gate #2.** After that, rating from the page needs real sign-in, not this flag.
- Kamal must set `ITINERA_RATING_OPEN=true` on the service for the card to show:
  `gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_RATING_OPEN=true`
