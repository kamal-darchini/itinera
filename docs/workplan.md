# Itinera workplan

_Owner: PL. Last updated 2026-11-19 23:30 PT (paused)._

## Status (pick up here)
- **PAUSED 2026-11-19 ~23:30 PT (Kamal: tokens limited). Read this block first.**
  - **Live:** Cloud Run traffic is pinned to **rev 00023** (`itinera-00023-h5v`) = `integration` f83a967. It has the AI reader working, the date panel, walkable (R61), the flight timeline (R62), and loops 1–7c. To unpin later: `gcloud run services update-traffic itinera --region us-west1 --to-latest`.
  - **Why pinned:** main@94f941f and later include Loop 10's `prefs` template. Claude rejects it ("compiled grammar is too large"), so every reading falls back to keywords. **Don't deploy main until that's fixed.** Engineer A's fix is **053aec7, on main** (300/300 pass). The schema is 4,903 chars, 90 enum values and 58 props, all under rev 00023's 5,538 / 122 / 59, and a guard test holds those ceilings. It is not yet confirmed with a real Claude call. Also add a guard test on schema size (enum count, properties, length) under rev 00023's numbers, then deploy as a no-traffic canary and make one real `/api/trips` call before switching traffic.
  - **Safe branch, not live:** `safe` @ 500821c = rev 00023 + D's R62 follow-ups (b276b52) + C's R61-F1 walk preset menu (a3070ef). 287/287 pass, and the intake schema is unchanged from 00023. Deploy it as the next live build. It went up as a 0%-traffic revision; check `/api/trips` returns source=claude on it, then send traffic to it.
  - **Built, waiting to merge (worktree branches):**
    - B: loop 8, multi-city screens (`worktree-agent-a6a606cb6b98522f0` @ 5dfa031; needs the Loop 10 fix first because it is based on main).
    - D: R53 copy fixes (`worktree-agent-a46ff7f0c09b0aece` @ be8e082; based on main).
    - C: L7-T2 RL run-log fields, **done** (`worktree-agent-a96f32b2cdd47950f` @ bcbcbc3, on top of R61-F1 a3070ef; 290/290). Its rating API stays off until Kamal OKs the Secret Manager secret `ITINERA_ADMIN_TOKEN`. B still needs to send `intake_id` in `/api/search`.
    - A: Loop 10 pref chips in `app.js` and `reapplySet` prefs (not started; after loop 8 merges).
  - **Top priority next (decision #59): AI-composed pages and flow.** Designer: the block library (hero, compare-table, cards, timeline, day-by-day, walk map, questions, notes, plus the required blocks). PM: spec the layout-plan contract, validation, fallback and a trial switch. Engineers: renderer plus one Haiku call. Order: canary of 053aec7 → deploy `safe` + B/D/C branches → #59 track in parallel with multi-city R59.
  - **Then:** R59, turning multi-city on (`ITINERA_MULTI_CITY=true`) with a live 2-city check: confirm Claude fills the nights split and the hop, and that the Ignav one-way response shape (marked VERIFY) works.
  - **Waiting on Kamal:** Q13 (trains/buses: PL recommends not now) and Q17 (AI judge of fit, about $0.001–0.003 per search: PL recommends a trial behind a switch).
  - **Process lessons:**
    - Live checks must confirm intake source=claude. That caught both reader outages.
    - In the shared tree, commit only named paths.
    - Merge worktree branches in the scratch integration worktree, never on main while an engineer is working there.

- **2026-11-19 (Claude Code on Kamal's Mac): first full live plan works.** Deployed `98a5356` (revision `itinera-00013-sbd`; tests passed in the image build). Seattle → Lisbon 2027-02-24→27, premium economy: flights 25 seen / 2 pass; stays 81 seen / 76 pass; 2 plans: Cheapest good $2,570.55 (Delta $2,440 + VIP Inn Berna $130.55), Best located $2,750.32 (Lisboa Pessoa). Cost: 1 search, 1 Ignav call, 3 LiteAPI calls, $0.0004 Anthropic. The stays P0 below is closed.
- **Next:** Kamal checks the plans in the UI; PM re-checks PM-5 and picks the next P1 (multi-city, show passing flights when no plan, PM-4, D-13). Node isn't installed on the Mac, so tests run only in the Cloud Build image for now.
- **Live on Cloud Run** (project `itinera-514907`, us-west1, private; open with `gcloud run services proxy itinera --region us-west1 --port 8080`). `/api/health` shows: paid calls ON, flights Ignav (live), stays LiteAPI sandbox, intake Claude Haiku, test mode for unlinked stays ON.
- **2026-11-19:** stays now come back (80), but all failed the bathroom rule because LiteAPI names type 204 "Hotels" (plural). Fixed in `cf32432` (type keys singular, id 204 known, lookup non-fatal). Needs push + deploy + rerun to confirm. Kamal is moving the PL to Claude Code on his Mac (see `CLAUDE.md`) so it can deploy and check logs directly.
- **Earlier bug (P0, superseded):** live search finds flights (87 seen, 11 pass) but **0 stays**. LiteAPI itself works: Kamal's direct curl returned hotels and rates for Lisbon 2027-02-24→27. So our adapter (`lib/providers/liteapi.ts`) mishandles the real response. Real responses saved in Kamal's repo: `tests/recorded/real-liteapi-hotels.json`, `tests/recorded/real-liteapi-rates.json` (sandbox data, not yet copied to the PL workspace or committed). Suspects: rate field names (`maxOccupancy`, `retailRate.total`), the new `/data/hotelTypes` lookup, or the stay-window dates.
- **Next:** bring the two real files into the workspace → Engineer fixes the adapter against them, adds per-step counts (hotels, rate entries, mapped stays) to the run trace and logs → commit to Kamal's repo → Kamal pushes and runs `I_HAVE_KAMALS_GO_AHEAD=yes bash deploy/deploy.sh` → rerun Seattle → Lisbon (write "premium economy flight", not "hotel").
- **Repo sync method:** commit in the PL workspace, `git bundle` → write the bundle into Kamal's repo folder → `git fetch <bundle> main && git merge --ff-only FETCH_HEAD`. Only Kamal pushes. Kamal's repo: `~/Desktop/Desktop/01_Next_role/99_agentic_project/itinera`, remote `kamal-darchini/itinera`. Last synced commit: `1b011ea`. Pending, not yet synced: one-line rule in `agents/software-engineer.md` ("run tests the way the image build does").
- **Token budget:** Kamal moved to the Max plan (2026-11-19). Use the full team (PM, Designer, Engineer) every iteration; the PL still does small fixes and syncing.

## Waiting on Kamal
- Email Ignav: where does the fare data come from (airlines, GDS, OTAs, scraping)?
- Email Nuitée (LiteAPI): who is merchant of record and takes payment; caching and display rules.
- LiteAPI white-label site (then set `ITINERA_LITEAPI_BOOKING_URL` and turn test mode off).
- Optional: Travelpayouts token (not needed while flights come from Ignav).

## Backlog highlights (PM owns `backlog.md`)
- P0: stays = 0 in live (above). PM-5 cursor fix shipped, needs Kamal re-check.
- P1: PM-4 lower-case place names; D-13 tap targets; multi-city trips (Kamal interested); show passing flights when no plan.
- Later: public access (D7), packages (D4), RL layer (#3), keyless Anthropic auth (workload identity) instead of an API key.

## Cost controls in place
100 searches/day; Anthropic $2/day and $50/month in code plus a $50 workspace limit in the Anthropic Console; Ignav ≤200 calls/day; Cloud Run max 1 instance, scales to 0; kill switch `ITINERA_SEARCH_ENABLED=false`; GCP budget alert at $25/month.
