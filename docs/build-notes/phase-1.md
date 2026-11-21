# Build notes: Phase 1 app (local, deploy-ready, nothing deployed)

_Owner: Software Engineer · 2026-11-16 · Status: built and tested locally; no deploy, no cloud resource, no paid call made (decision #35)_

## Summary
- **What:** a Next.js (TypeScript) app on the architecture's plan. It serves the same v3 Studio UI as the prototype, and its server side has:
  - the intake agent (Claude Haiku 5.5, keyword fallback);
  - three provider adapters (Travelpayouts, Ignav, LiteAPI) behind one interface, each falling back to sample data;
  - a plain-code orchestrator, a Firestore or in-memory store for runs and traces, and progress streamed to the page.
- **Runs today, free:** with no keys (or with the kill switch off, the default), it runs on the Phase 0 sample data. The same 94 browser checks pass against it.
- **Cost controls are in the code:** one kill switch, a daily search cap, per-provider daily call caps, and an Anthropic spend cap per day and per month. All counters are atomic, so they can't be overshot.
- **Deploy files are written, not run:** a Dockerfile, `deploy/cloudbuild.yaml` and `deploy/deploy.sh` (it refuses to run without Kamal's go-ahead variable), plus `.env.example`.
- **Tests:** 116 passed, 0 failed (67 Phase 0 + 49 Phase 1; also passes in a clean copy filtered like the Docker build, with `next build` covering adapters, cost caps, kill switch, intake, orchestrator, store, the test-mode switch, the deploy script, AC33 and AC34). Browser check: 102 / 102 on the prototype file and 102 / 102 on the local Next.js server. TypeScript and `next build` are clean (updated 2026-11-18).
- **Cost (details below):** about $0.003 per live search and about $1 a month at Kamal's likely use. The hard ceilings are $50 a month for Anthropic and $12 a month for Ignav; Cloud Run is private with at most 1 instance.
- **Kamal decides:** (1) approve the deploy (expected $0 on free tiers); (2) separately, approve turning paid calls on; (3) the three product questions under "Decisions needed".

## How cost is managed
**Per search (live, once keys are set and the switch is on)**

| Item | Typical | High | Source |
|---|---|---|---|
| Intake, Claude Haiku 5.5 (~1,500 tokens in, ~600 out incl. thinking) | $0.0005 | $0.0023 (retry, full 2,000-token output) | $0.10 / $0.50 per MTok ([Haiku 5.5](https://platform.claude.com/docs/en/models/haiku-5-5/overview)) |
| Travelpayouts cached fares (1 call) | $0 | $0 | free |
| Ignav (1 call; +1 per booking-link click) | $0.002 | $0.006 | $2 per 1,000 after 1,000 free |
| LiteAPI (2 calls per stay window, ≤ 2 windows) | $0 | $0 | no per-call fee published (commission model); **verify** |
| Cloud Run, Firestore, Logging | $0 | $0 | free tiers: 180k vCPU-s and 20k Firestore writes a day; a search uses ~5–30 vCPU-s and ~10 writes |
| **Total** | **≈ $0.003** | **≈ $0.01** | |

**Per month:** about $1 at 10 searches a day; about $9 typical and $30 high at the 100-searches-a-day cap.

**Hard limits (code, env-tunable; a bad value falls back to the default, never to "no limit"):**

| Limit | Default | What happens at the limit |
|---|---|---|
| Searches per UTC day (all, incl. sample) | 100 | Search refused: "Itinera has reached today's search limit." |
| Anthropic $ per day / per month | $2 / $50 | Intake falls back to the keyword parser. The worst-case cost is reserved before each call and settled from `usage` after. |
| Ignav calls per day | 200 (≤ $0.40/day, ≤ $12/month) | Live check skipped ("Ignav paused"); booking links say the day's limit is reached |
| Travelpayouts / LiteAPI calls per day | 300 / 300 | That source is skipped and named |
| Stay windows per search / hotels per rates call | 2 / 50 | Bounds LiteAPI calls per search (≤ 4) |
| Timeouts | 15 s per provider, 20 s per LLM call, 240 s per run (90 s until round 5, 2026-11-22) | Run ends with "This search took too long. We stopped waiting after 4 minutes." |
| LLM retries | 1, only on timeout or 5xx, never on 429 | — |
| Cloud Run | max 1 instance, min 0, concurrency 10, 300 s request timeout (120 s until round 5), **private** (no unauthenticated access) | Idle costs $0; worst case if kept busy 24/7 ≈ $60/month (theoretical; only Kamal can reach it) |

**Kill switch:** `ITINERA_SEARCH_ENABLED`. Paid calls happen only when it is exactly `"true"`. Unset, `false` or any other value means no LLM call and no provider call; the app keeps working on sample data and says so in the banner. On Cloud Run, flipping it is one command and takes effect at once:
`gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_SEARCH_ENABLED=false`.
Deploy defaults it to `false`.

**Budget alerts:**
- The project has Kamal's budget alert (decision #33). I recommend thresholds at 50%, 90% and 100% of $25/month.
- I also recommend an Anthropic Console spend limit of $50/month (D6). That gives a second hard cap that doesn't depend on our code.
- Ignav publishes no account spend cap, so our 200-calls-a-day cap is the only limit there.
- `/api/health` shows today's searches, calls and LLM spend.

**What first costs money, and needs Kamal's approval:**
1. **Running `deploy/deploy.sh`** (approval A) creates billable resources: Firestore, Secret Manager, Artifact Registry, Cloud Build and Cloud Run. Expected cost is $0, because every item stays inside a free tier while the service is private and paid calls are off. The earliest charges would be image storage above 0.5 GB (old images piling up) or Cloud Run time beyond the free tier.
2. **Turning paid calls on** (approval B: `ITINERA_SEARCH_ENABLED=true` with keys in Secret Manager). This is the first real per-call spend: Anthropic from the first intake (needs billing on the Anthropic account), and Ignav after its first 1,000 free calls.

## Fixes after Kamal's live test (2026-11-18)
- **Redeploys keep Kamal's switches.** `deploy/deploy.sh` uses `--set-env-vars` only when it first creates the service, with paid calls off. A redeploy uses `--update-env-vars` for the image-level keys only, so `ITINERA_SEARCH_ENABLED`, `ITINERA_FLIGHT_SOURCE` and `ITINERA_ALLOW_UNLINKED_STAYS` keep their values. If the kill switch was never set, it is set to `false`, never turned on. The script prints the three values at the end. Tested against a fake `gcloud` (`tests/phase1/deploy-script.test.ts`); no cloud call is made.
- **PM-5 (cursor jumped to the start of the trip box).** The 800 ms re-read redraws the trip screen, and focusing the new box put the cursor at 0. The cursor, selection and scroll are now carried over, and re-reads wait for IME composition to finish. Two browser checks were added (typing at the end, and mid-text, across a re-read).

## Fixes after Kamal's second live test (2026-11-18, decision #39)
- **Bathroom default (AC33):** `config/good-criteria.json` (rules `2026-11-18.1`) adds `S4_assume_private_for_types: ["hotel", "aparthotel"]`. When the source doesn't state the bathroom, those types pass S4, marked as assumed; hostels, guesthouses and unknown types still drop. A stated bathroom always wins. "How we picked" adds "N of those stays: bathroom assumed private (hotel), because the source doesn't say", and the stay row says "private bathroom (assumed, hotel)".
- **Root cause found on the way:** LiteAPI's `/data/hotels` gives a numeric `hotelTypeId`, not a name, and the adapter defaulted every property to "Hotel". Under the new rule, hostels would have counted as hotels. The adapter now resolves names with `GET /data/hotelTypes`: one capped call, cached 24 h per instance. An id it can't resolve stays unknown, so it is dropped. **Verify** the real type names in the live data ("Apart-hotel" and "ApartHotel" both match; "Boutique hotel" would not unless added to the config list).
- **Cabin class (AC34):**
  - The keyword parser and the Claude intake read economy, premium economy (also "prem econ", capital "PE", "economy plus"), business ("business class", "flying business", but not "a business trip") and first.
  - It shows as its own chip with a menu, and Ignav searches with `cabin_class`; Ignav fares in another cabin are dropped. **Verify** the request values.
  - Travelpayouts' endpoint has no cabin parameter, so for non-economy cabins it isn't called and the run says why. Use `ITINERA_FLIGHT_SOURCE=ignav`.
  - Sample data is economy-only and stays labeled as sample.

## P0 fix: live run found 0 stays (2026-11-18)
- **Finding:** the adapter maps Kamal's real LiteAPI responses correctly (Corpo Santo etc. pass every check). The empty result came from the hotel-list request: our 4 km latitude/longitude query (vs. his city query) gave the adapter no usable hotels, and it returned `[]` without saying so. Which part came back empty isn't proven yet (no live call from here); the new counts will show it on the next run.
- **Fix:** if the radius query gives no hotels with coordinates, the adapter makes one more capped call with the city query (`countryCode` + `cityName`) and keeps the hotels nearest the anchor.
- **Visibility:** each stay window now logs a line and saves counts in the run trace (query used, hotels, with coordinates, hotels with rates, rate entries, mapped stays, dates). A live run with 0 stays says so on the page.
- **Fixtures:** `tests/recorded/real-liteapi-*.json` are trimmed from the real sandbox responses (2.3 MB → 22 KB) and tested in `tests/phase1/liteapi-real.test.ts`.

## How to run
```
npm install
npm test                         # 116 tests, no network
npm run build && npm start       # http://localhost:3000, sample data, $0
npm run typecheck
python3 scripts/check_prototype.py --url http://localhost:3000/   # browser check against the app
npm run build:prototype          # the Phase 0 single file, as before
```
- **Local Firestore** (free; the emulator download was blocked in my sandbox, so it's untested there): `gcloud emulators firestore start --host-port=localhost:8085`, then `FIRESTORE_EMULATOR_HOST=localhost:8085 npm start`.
- **Telemetry:** `NEXT_TELEMETRY_DISABLED=1` is set in the image and the deploy script; set it locally too.

## What's where
| Path | What |
|---|---|
| `app/` | Next.js: page shell, `client-app.tsx` (starts the v3 UI), API routes: `POST /api/trips`, `POST /api/search` (streamed NDJSON), `GET /api/health`, `GET /api/runs/:id`, `GET /api/go/ignav/:id` (on-click booking link) |
| `lib/settings.ts` | Every switch and limit; keys from env / Secret Manager |
| `lib/cost.ts` | Cost guard: kill switch, caps, LLM reserve-then-settle |
| `lib/orchestrator.ts` | One search: flights → live check → stays per window → curation → trace |
| `lib/providers/` | `travelpayouts.ts`, `ignav.ts`, `liteapi.ts`, `fixtures.ts`, `index.ts` (source choice) |
| `lib/intake/` | Haiku client (structured outputs), schema and prompt, validation and fallback |
| `lib/store/` | Store interface, memory, Firestore |
| `src/ui/app.js` + `backend-local.js` / `backend-remote.js` | The v3 UI, now backend-agnostic; the prototype and the app share it |
| `tests/phase1/`, `tests/recorded/` | Phase 1 tests, and provider responses shaped from the public docs |
| `Dockerfile`, `deploy/`, `.env.example` | Deploy files (not run) |

## Decisions I made
- **Kill switch fails closed:** paid calls only on exactly `"true"`, and the deploy sets `false`.
- **All-or-nothing live prices:** a plan total that mixed real fares with sample hotels would look real and wouldn't be. Without both a flight key and a LiteAPI key, the whole search is sample data.
- **One Ignav call per search fills in every cached fare it can match** (connections + current price), instead of checking only the ≤ 3 shortlisted fares afterwards. Reason: Travelpayouts gives no connection times, so the shortlist would otherwise contain only nonstops. Same cost: 1 call.
- **New drop reason "connection times unknown" (F3)** for cached fares with stops and no detail. An empty layover list must not pass the safe-connection check.
- **Intake by Claude only on "Plan it →"**, never while typing (live chips and re-reads after edits use the free keyword parser). The model's city fields are limited to our city list, and its reading is validated field by field.
- **"Try this" thresholds are applied by relaxation id on the server**, so a client can't send arbitrary limits. Undo restores the earlier result without a new search, so it costs nothing.
- **The UI was not rewritten in React:** the v3 renderer runs inside the Next page with a remote backend, which kept the 94 browser checks valid for both.
- **Cloud Run is private** (`--no-allow-unauthenticated`), so Kamal opens it with `gcloud run services proxy` (D7).
- Logged as proposals in `docs/decisions.md` #36–#37.

## Decisions needed
1. **Kamal (D2 detail):** cached Travelpayouts fares can't show connection times, so a 1-stop fare passes only if Ignav matches it. Option A: keep Travelpayouts + Ignav (the default; 1 Ignav call). Option B: Ignav as the flight source (`ITINERA_FLIGHT_SOURCE=ignav`, also 1 call, full detail and children's fares). **I recommend B** once Ignav confirms its data source in writing.
2. **PM (spec Q2):** LiteAPI's rates don't state the bathroom type as far as the docs show. Under the current rule (unknown → not shown) most real stays would drop. I recommend accepting "private" for hotel and aparthotel room types, keeping hostels and guesthouses as unknown, and verifying in the sandbox.
3. **Kamal:** the LiteAPI white-label booking URL (`ITINERA_LITEAPI_BOOKING_URL`). Without it stays have no link and can't be shown (AC30c).
   - **Test mode (2026-11-18):** `ITINERA_ALLOW_UNLINKED_STAYS=true` keeps LiteAPI stays that have no link. Their rows and the Book table say "No booking link (test mode)", and "How we picked" notes it. It is off unless exactly `"true"` and not set by deploy; flights and sample data are unaffected (tests in `tests/phase1/unlinked-stays.test.ts`).

## Known gaps
- **Searchable cities:** only those in `fixtures/places.json` (13; sample data for 3 routes). Live search for any city needs an airport and city table, e.g. a free airports dataset.
- **Doc-derived fixtures:** adapter tests use responses shaped from the public docs, not real recordings (there are no keys yet). Fields marked VERIFY in `lib/providers/*` must be checked in each sandbox: Ignav party price and child fields; LiteAPI rating scale, radius unit, tax inclusion and bathroom type.
- **Travelpayouts limits:**
  - no child fares (families get no cached offer; Ignav covers them);
  - prices are dated 48 h back, the documented upper bound, because the API gives no per-fare age.
- **Multi-room stays aren't searched:** one room per stay, so 3 adults fail S3.
- **No old → new price display:** when the live check changes a price, plans are picked on the new price and the trace notes it, but the old → new display (AC20) isn't shown in Phase 1 yet.
- **Firestore:** retention (TTL) isn't set, so runs are kept until deleted (free tier is fine for one user). The Firestore store was tested against a fake client only.
- **Untested here:** Docker image build and Cloud Build (no Docker in this sandbox). `next build` and the standalone server were both run and checked locally.
