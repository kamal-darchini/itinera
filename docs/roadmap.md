# Itinera roadmap

## Now (updated 2026-12-11): this list wins over everything below

**Built 2026-12-11, on main, waiting for Kamal's review (decision #127):** 2 fare truth (B5) · 3 per-person caps, cost alarms, kill switch runbook (B2) · 4 Google sign-in with invite codes (B1, behind `ITINERA_GOOGLE_SIGNIN`, setup steps in docs/runbook.md) · 5 privacy, terms, delete my data (B4, drafts for Kamal) · 6 every limit and failure state · 7 plan total says what's in it + flight-only round trip as one fare · 8 front door, /sample, waitlist · 9 chat speed · 11 trip model gaps · 12 cookieless funnel counts (/stats), attribution line, provider status line · 13 accessibility and keyboard pass · B3 provider emails drafted (docs/provider-emails.md). Price-caution polish (review 6) shipped too.
**Left:** 10 capacity 1→3 instances + uptime/5xx alerts (last before release; alerts are cloud resources, Kamal's OK) · 14 re-search only what changed · 15 first plan sooner · 16 domain (Kamal picks the name and buys it) · Kamal: send the 2 provider emails, approve the legal text, do the Google setup (~15 min).
Live: rev 00272 (price trust: unconfirmed fares labelled everywhere; flight timeout 25 s). **New top priority (Kamal): a public release.** Plan: docs/specs/public-release.md. Recommended shape: an **invite beta** behind a public front door (samples open signed out, a waitlist, invites in batches of 25 then 100); open sign-up later, on data.

**Blockers before any invite:** B1 self-serve sign-in with invite codes · B2 per-user caps, cost alarms, a rehearsed kill switch · B3 written OKs from LiteAPI (and Ignav) · B4 privacy and terms pages + "delete my data" · B5 fare truth on the top plans.

**Ranked queue** (why this order: gates take calendar time, so Kamal's decisions start first; then the builds that need no gate and help both today's users and the beta; then gated blockers as Kamal says yes; ease-of-use polish fills the gaps between them):
1. **Public release decisions** (S, Kamal + PL): yes/no on the invite beta; send the LiteAPI and Ignav emails; the sign-in method (Google recommended); beta caps; the name/domain; the operator and contact for the legal pages. *Starts every gate's clock.*
2. **Fare truth** (M, B5; gate ~$0.01/search): re-check the top plans' fares before calling one the plan, rank verified first at equal price, and tell the chat AI when a fare is unconfirmed (merges "fare check for top plans" and "unconfirmed fare to the chat AI"). *The trust problem Kamal just hit; worst for strangers.*
3. **Per-user caps, cost alarms, kill switch drill** (M, B2; no gate beyond the numbers): a `beta` role from `lib/guest.ts`, alerts at 50/80% of each cap, abuse limits on paid routes. *Needs no account; protects money today too.*
4. **Self-serve sign-in with invite codes + Your trips on the account** (L, B1; gate: Firebase Auth/OAuth setup). *Without it each person is a secret-file line and a new revision.*
5. **Privacy, terms, "delete my data", log audit, retention** (M, B4; gate: Kamal approves the text). *Google sign-in and strangers both need it.*
6. **Every limit and failure state designed** (S/M, designer): today's limit reached, provider down, timeout, no flights; each says what still works. *Strangers meet these on day one; helps today's users too.*
7. **Plan total says what's in it + flight-only round trip priced as one round trip** (M): flights for N, hotel nights with or without taxes, what's not included; fix the two-one-ways price. *The number people act on must be buyable.*
8. **Signed-out front door + waitlist + first-run** (M, designer + swe): what Itinera is, the two samples with 0 paid calls, "Request an invite", one example sentence and the limits said once. *The public face of the beta.*
9. **Chat speed** (M): fewer rounds for simple yes/answers ("try Madrid" took 18 s). *The chat is the way in; slowness reads as broken.*
10. **Capacity, alerts and attribution** (S each; capacity a small cost gate): max instances 1 → 3, uptime and 5xx alerts, provider status line, "Flights: Ignav · Hotels: LiteAPI · Map © OpenStreetMap contributors". *Beta 1 go/no-go checks.*
11. **Trip model gaps, the rest** (M): hotels-only chat progress lines; more than one stop switching airports.
12. **Cookieless funnel counts** (S, no vendor): landing → sample → invite → first search → plan → Book, plus cost per active user. *To judge Beta 1 without tracking anyone.*
13. **Accessibility and keyboard pass** (M, designer): focus order and visible focus, labels, contrast in both themes at 1024–1440. *Apple-grade means usable by everyone; public users include them.* *Screen-reader work removed (#128).*
14. **Re-search only what changed** (M): a date or traveler edit re-runs the affected part, not the whole trip. *Faster answers and lower cost per user at public scale.*
15. **First plan sooner** (L): show one complete plan as soon as one flight and one hotel are in, refine after, with a calm "still checking". *The wait is the biggest ease-of-use cost left.*
16. **Domain, share card, favicon** (S; gate: money ~$15–40/yr, the name). *Last because a run.app URL works for an invite beta.*

Alongside (read-only, no rank): **UX review of rev 00272** (#98, designer, 0 paid searches); later a stranger's walk of the signed-out path before Beta 1.

Waiting on Kamal: the public release decisions (item 1); LiteAPI terms (now a blocker); the fare check cost (~$0.01/search); sending the OpenAI note; yes/no on the 8 old DEMO-1 samples and the `profile-1` worktree; a paid re-capture of the demo samples (G8).

---

_Older sections below are history; most of it is built._

## Next (Kamal, 2026-11-26): the traveler's side
Approved now: **(1) Profile: "What Itinera knows about you"**, designed first (a defined set of fields and questions per user, including what matters most to them for ranking), asked, stored, editable later, then used by ranking, Discover and the first search. Spec: docs/specs/profile.md.
Backlog, in this order:
2. **"Why this one?" + the no-bias rule:** a one-line why on any plan or card (what it beats, what it gives up, from data); ranking never depends on commission or supplier, stated on the page; booking hands off to the airline's or hotel's own site.
3. **"Is it doable?" and when to go:** a feasibility line before searching and season/price hints from free cached fares; the AI suggests the one trade-off worth knowing.
Waiting on Kamal's decisions: a second price source for direct-price comparison (new cost/accounts); a subscription business model.

## Next priority (Kamal, 2026-11-22): compare across plans
**Phase 1 done (2026-11-22, on `next` rev 00192 (itinera-00192-rif), COMPARE-1, decision #97):** versions by chat (dates; on 1 city another place), the tile strip and the side-by-side board, choosing with the picks carried, drop, one row and one thread per trip, the limits. Phase 2 (spec §6): wider AI offers from cached fares, the price calendar, sharing the board, 2-city structure as versions, "check prices again" for all versions; also the free cached-fare preview line, not built in phase 1.

Kamal: "Next priority is I want plan comparison … compare dates for example (if I fly a few days earlier and come back a few days earlier), or same plan the week after, or same dates another destination. … that's how people plan their trips, play with dates, maybe even destinations, and compare across the plans." A PM designs the user flow and how to show the comparison (docs/specs/compare-plans.md), then Kamal approves before building. Variations that need new searches are a cost question for Kamal.

The PL's proposed 10 (2026-11-22) are dropped except what was already built: faster 2-city plans (live, rev 00188) and the design pass on the arranged page (building). Kamal: "none of your top 10 should go."

## Approved backlog (Kamal, 2026-11-22): build in this order, after his round 6 feedback
Kamal approved items 1–5 of the PL's proposal ("your backlog 1-5 are good. 6-10, ignore"). This list wins over everything below. All are on the one-page version (`next`), desktop first, no new cost.

1. ~~**Search progress in the chat.** Calm progress lines in the chat while a search runs, and the first results on the page as soon as they arrive (north-star #6, part 2).~~ **Done (2026-11-22, on `next`, branch `search-progress`):** one progress turn, ≤ 1 line per stage with real counts, updated in place; the flights that fit shown read-only as they land (1 city after the flights, 2 cities per leg; no call); the slow line in one voice. With it, Kamal's Home in every state (the mark and Home are one fresh start).
2. ~~**Close the chat's last gaps.** By chat: swap a flight or hotel on 2-city plans, change the nights split, show the hotel map, check prices again.~~ **Folded into the actionable-chat build (#93, 2026-11-22):** all four by chat (the nights split as a proposal, a new search after a yes, since the stepper is gone, #83); plus start over / back to results, and the chat answers questions before any planning.
3. ~~**Calm motion, no jumps.** Smooth fold and unfold as steps finish and the page changes; fix the last layout shift when a saved trip opens (0.03–0.08 at 1280).~~ **Done (2026-11-22, on `next`, branch `calm-motion`):** one motion module (`src/ui/motion.js`: 220 ms ease-out, transform and opacity only, a calm scroll of our own, the reader's place held; reduced motion instant): a step settles into its row and the next rises in, a row unfolds in place, the plans land where the traveler is reading, the plan, Home and chat moves (go_to, act, show) move the same way, the chat docking re-forms the page in one fade. A saved trip opening: CLS 0.077 → 0 at 1280 (0.025 → 0 at 1520). Fixes: the run is usable as soon as its plans exist (chat moves were refused ~13 s), and a late AI layout never moves the traveler (it once sent the page back to Flights).
4. ~~**Chat remembered per trip.** Reopening a trip brings its conversation back, from the store, not only the tab (north-star #7).~~ **Done (2026-11-22, on `next`, branch `chat-memory`, decision #95):** each traveler's thread is kept with the trip in the store (only what was shown, last 100 turns, owner-only), saved as it goes, drawn again as it was on a reload, its link on another device, Your trips or Back (no model call); the next message gets the last 6 turns plus a one-line summary of the rest. A shared link shows the plan only. Also fixed: a reload drew the older pre-trip thread, and opening one saved trip carried another's thread into it.
5. ~~**One-line trade-off on each option.** A code-built line against the cheapest: "+$496 for a 5★ rated 9.8; same flight".~~ **Done (2026-11-22, on `next`, branch `tradeoff-line`):** one quiet line on every flight card, hotel card and plan against the cheapest of its group (`src/curation/tradeoff.js`): "+$60 · rated 8.2, 5 min closer, free cancellation", "+$514 · Lisbon: 5★, rated 9.8 · Porto: 5★ · same flights"; the cheapest silent (its line reserved); only what differs, ≤ 3 facts, the delta in the theme ink; per leg and per city on 2-city trips; an AI line that disagrees is dropped (code wins); the chat gets each card's line and each plan's (`trade`, `tradeoff`). It replaces the cards' old reason line. Also covers the older queue's "Say the trade-off" (#2) for the cards.

6. **The AI owns the whole page (Kamal, 2026-11-22: "i really want the AI to own the whole page - eventually even dynamic location of flight cards and hotels").** The model composes the page from a small set of components (summary, steps, flight cards, hotel cards, compare, map, plan parts, notes) and decides what shows, where and how prominently, for this traveler and this moment (e.g. a family's hotel shortlist next to the flight that suits nap time; a nonstop-only traveler sees nonstops first, the rest folded). Code checks every layout (only real ids, every price from data, Book and the total always reachable, nothing hidden that the traveler asked to see) and falls back to the fixed layout. Builds on the AI-composed layout (#62), `show()` and the actionable chat (#93). Each card and section gets a stable id the chat can address, so "put the Porto hotels next to the flights" works. Ranked after 1–5 unless Kamal moves it up.
   **Phase 1 done (2026-11-22, on `next`, branch `ai-owned-page`, decision #96, `docs/design/ai-owned-page.md`):** the AI arranges every card grid (groups with a checked basis and a title, big / compact cards, featured cards with a reason, what folds) and Your plan's part order and folds, from the traveler's words; the chat changes the same arrangement (`arrange`: nonstops first, only the 5★ big, by neighbourhood, the Porto hotel above the flights; undoable); code checks every draw. **Phase 2 would add:** placing parts across steps (a hotel shortlist beside the flight that suits nap time; the Porto hotels next to the flights on the steps, not only on the plan), choosing which category opens first and writing the step headings, composing the plan's head (which facts lead), verifying descriptive title words beyond the basis ("closest", "quiet") against the data, and live evals of the arrangements (Kamal's OK, ≈ $0.05).

Ignored (Kamal): one-tap example trips, reusing a recent identical search, price source and age, the calendar file and partner summary, making the one page the main link. Still waiting for his ask: more trip questions by chat, live chat evals, trains, the rating question, nearby dates.

## North-star queue (Kamal, 2026-11-21): this list wins over the older items below
North star: a very easy flow, a clean and sleek UI, the fewest buttons and controls, and the AI in charge of changing the page whenever the traveler asks.

1. **One page, one conversation.** Home → trip check → Plans → Plan become one page that builds in place as the conversation goes. No step pages; the URL still opens a saved trip.
2. **The chat asks the questions.** "Three things to check" and its option lists become chat turns ("Which dates in late February?"). The traveler answers in words.
3. **The AI arranges the page.** One tool, `show(...)`: the chat can focus, expand, hide, reorder or compare sections ("only nonstop", "put the two cheapest side by side", "show me the Porto hotel") and scroll to them. The page follows what the traveler asked.
4. **Controls diet.** Designer audit: count every visible control per screen and remove what the chat can do. Keep Book, the chat box and a few essentials (target ≤ 3 visible controls per screen). Chips become a read-only summary.
5. **Sleek visual pass — top priority after 1–4 (Kamal, 2026-11-22: "clean and sleek user flow, with every detail at the right place, right size and right color").** A Designer pixel audit of every state of the one-page flow at 375/768/1280/1520 px, light and dark, every theme; then fix rounds until it passes. Designer review against Apple HIG: motion (calm transitions as the page changes), type, spacing, dark mode, phone first.
6. ~~**Search progress in the chat.**~~ Done 2026-11-22 (approved backlog 1). While a search runs, the chat shows calm progress and the first results as they land. Fix the stream that dropped at about 50 s on long searches (keep-alive and resume). _Reliability part done on main 2026-11-21 (ping every 10 s, resume by run id; not deployed yet); chat progress still to do._
7. ~~**Chat remembered per trip.** Reopening a trip brings its conversation back (store, not only the tab).~~ Done 2026-11-22 (approved backlog 4, decision #95).
8. ~~Voice input on phones~~ — dropped to very low (Kamal, 2026-11-22: phones already dictate into any text box).
9. **Every trip question answered by chat.** Entry rules for any country (AI, labelled, with the official link), airport-to-hotel, weather, what to pack.
10. **Chat evals, live.** Run the 32 evals against the real model once per release (about $0.05; needs Kamal's OK) and track the score.
11. **Trains between cities** (backlog): the chat offers a train for the hop where it makes sense.
12. **Which would you book?** The rating card becomes one question in the chat (closes the rating-card decision).

---

## Earlier queue: the next 12

_Owner: PM. 2026-11-20. Queue for decision #70 (never idle). Goal #67: a professional planner a traveler trusts and enjoys. Ranked by value ÷ cost, with no-new-cost items first. Size: S < one build, M = one engineer build, L > one build. "Calls" = paid API calls added per search. Already live, so not listed: share link (#69), print, trip strip (Polish 4)._

---

**1 · Same search, no new spend.** If an identical search ran in the last 3 h, show the saved result: "Prices checked 2 h ago · Check again".
- Why: it's faster, and it gives honest freshness. It also cuts what Kamal pays on repeat searches (#64).
- Size S · Calls: **saves** about 3 Ignav + 6 LiteAPI + 2 Haiku calls per repeat · Kamal: no (same Firestore; the doc id is a hash of the brief, so no index is needed).
- Files: `lib/orchestrator.ts`, `lib/store/{firestore,memory,types}.ts`, `app/api/search/route.ts`, `tests/phase1/cache.test.ts`.
- Checks:
  - (a) The same brief twice within 3 h makes 0 provider calls and logs `cache: hit`.
  - (b) Any change to dates, party, cabin, prefs or config version is a miss.
  - (c) "Check again" always runs a fresh, capped search.

**2 · Say the trade-off.** Each alternative gets one code-built line against Lowest price: "+$496 for a 5★ rated 9.8; same flight".
- Why: a professional planner explains the choice in one glance.
- Size S · Calls: none · Kamal: no.
- Files: `src/curation/{options,present,labels,present-multi}.js`, `src/curation/layout.js`.
- Checks:
  - (a) Every number comes from plan data, and only rows that differ are named.
  - (b) It works for 2-city trips.
  - (c) The AI `why_line` never contradicts it; on a conflict, the code line wins.

**3 · Nearby dates (±2 days).** "Fly Mar 2 instead: about $180 less (cached fare)". Tapping it runs a normal search.
- Why: flexible dates are the biggest saving travelers expect. Claude already reads a rough window (#57), so show this when the words allow flexibility.
- Size M · Calls: 1 **free** Travelpayouts call (within its 300/day cap), 0 paid · Kamal: no.
- Files: `lib/providers/travelpayouts.ts`, `lib/orchestrator.ts`, `src/curation/present.js`, `src/ui/app.js`, a recorded fixture.
- Checks:
  - (a) Economy only. It's hidden for other cabins and for fixed dates.
  - (b) It's labelled "cached, up to 48 h old" and never shown as a plan total.
  - (c) With no saving of at least $50, nothing shows. The Travelpayouts response shape is checked offline first.

**4 · Freshness and sources on every price.** Each row shows its age and its source: "Live, Ignav, 4 min ago" or "Cached, up to 48 h". A share link older than 24 h opens with a "prices may have changed" bar.
- Why: trust. Old prices that look current are the fastest way to lose a traveler.
- Size S · Calls: none · Kamal: no.
- Files: `lib/orchestrator.ts`, `src/curation/present.js`, `src/ui/{app,share}.js`.
- Checks:
  - (a) Every flight and stay row has a source and an age.
  - (b) The stale bar shows at 24 h or more and offers "Check prices again".
  - (c) Sample data says "Sample", never "Live".

**5 · Take it with you.** A calendar file (.ics) with each flight and the hotel check-in and check-out, plus "Send to my partner": a short plain-text summary and the link, through the phone's share sheet or a copy button.
- Why: this is the hand-off a real planner gives you.
- Size M · Calls: none (the file is made in the browser) · Kamal: no.
- Files: new `src/ui/ics.js`, `src/ui/{share,app}.js`, `styles.css`.
- Checks:
  - (a) The .ics passes an RFC 5545 validator, opens in Apple Calendar, and has correct local times across time zones.
  - (b) The summary has the dates, party, flights, hotel, total, "Prices checked" and the link, and no internal ids.
  - (c) It works for 2-city trips.

**6 · Provider failures never look like "no trips".** Add timeouts with one retry inside the caps. If Ignav fails, show the cached fares, labelled. A city whose stays fail is named. Health shows the last failure for each source.
- Why: reliability is part of trust.
- Size M · Calls: at most 1 retry, already within the caps · Kamal: no.
- Files: `lib/http.ts`, `lib/providers/*.ts`, `lib/orchestrator.ts`, `app/api/health/route.ts`, `tests/phase1/stubs`.
- Checks:
  - (a) Stubbed 500s and timeouts for each source give a named, honest page.
  - (b) A failure never goes past the daily caps.
  - (c) A designed failure block with Try again is shown, never a blank screen.

**7 · Rating UI (RL).** After Plans: "How good were these options?" (1–5) and "Which would you book?".
- Why: the reward signal for the RL layer. Kamal sees what "good" means to him.
- Size S · Calls: none · Kamal: **small OK.** While the service is private behind Cloud Run sign-in, the page rates without `ITINERA_ADMIN_TOKEN`; the token is required before gate #2. Otherwise this needs one new secret.
- Files: `src/ui/app.js`, `app/api/runs/[id]/rating/route.ts`, `lib/run-log.ts`.
- Checks:
  - (a) The rating and the chosen plan key are saved on the run.
  - (b) Sample runs are marked as sample in the log.
  - (c) There's one tap to rate, a 44 px target, and a screen reader reads it.

**8 · Critic score in code.** A 0–1 score for each plan set, built from: checks passed, number of caveats, price spread, honesty items present, and intake source = claude. Logged as `critic_score`. `npm run rl:report` prints critic against rating.
- Why: Kamal learns how a proxy reward relates to a real one, at no cost.
- Size S · Calls: none · Kamal: no.
- Files: new `src/curation/critic.js`, `lib/run-log.ts`, `scripts/rl-report.mjs`.
- Checks:
  - (a) The score is the same every time for the same input.
  - (b) Each part of the score is logged.
  - (c) The report runs on the recorded runs offline.

**9 · Hotel area in a line.** "Graça · 14 min walk to Chiado · quiet, hilly, viewpoints (AI summary)". It uses the address, coordinates and walk times we already have. Claude's few words ride on the existing layout call.
- Why: the neighbourhood is what makes a hotel choice feel safe.
- Size M · Calls: 0 extra (about 100 more tokens on the existing Haiku call) · Kamal: no.
- Files: `lib/stay-notes.ts`, `lib/providers/liteapi.ts`, `src/curation/{layout,present}.js`.
- Checks:
  - (a) A line with any number in the AI part is dropped.
  - (b) The AI part is labelled as an AI summary.
  - (c) With no address or district, the line shows the walk facts only.

**10 · Compare saved trips.** "Your trips" lists the last 10. Pick 2 to compare side by side, for example March against April.
- Why: comparing trips is what serious planners do.
- Size M · Calls: none (Firestore reads; no search) · Kamal: no.
- Files: `src/ui/{app,share}.js`, `app/api/trips/route.ts`, `styles.css`.
- Checks:
  - (a) The comparison is a #15 table that highlights the rows that differ.
  - (b) Each trip shows its price age.
  - (c) There's a designed empty state for no saved trips, and nothing scrolls sideways at 400 px.

**11 · Accessible and welcoming.**
- Accessibility: table captions and `th scope`, focus moves to each new screen's heading, an `aria-live` Searching screen, and reduced motion.
- First run: the Home page shows 3 example trips and a "what we check" line.
- Why: Apple-grade means it works by keyboard and by VoiceOver.
- Size M · Calls: none · Kamal: no.
- Files: `src/ui/{template.html,app.js,styles.css}`, `scripts/check_prototype.py` (axe).
- Checks:
  - (a) axe finds 0 serious issues on 5 screens.
  - (b) The full flow works by keyboard only.
  - (c) The VoiceOver walk-through is recorded in the review.

**12 · Team configs (RL arms).** The first real bandit arm: AI layout against the default layout, 50/50, with propensity 0.5 logged. Add `?arm=` for tests.
- Why: this is the RL loop from ORCHESTRATION. The default arm also saves a Haiku call.
- Size S · Calls: **fewer** (half the runs skip the layout call) · Kamal: no new cost; tell him the page will vary.
- Files: `lib/run-log.ts` (`pickArm`), `lib/orchestrator.ts`, `scripts/rl-report.mjs`.
- Checks:
  - (a) The arm and its propensity are on every run.
  - (b) The split is close to 50/50 over 100 simulated runs.
  - (c) The report shows the average rating and critic score per arm.

---

---

_Added 2026-11-20 by the PM (decision #70 refill). Done since: #9 area line (rev after 00054), the map snapshot and cabin buttons (#73)._

**13 · ✅ Live rev 00064. Calm loading and empty states.** Plans, Plan, share-link open and trips list open with quiet placeholder shapes in the real layout, then fade in. No layout jump.
- Size S · Calls: none · Kamal: no. Checks: (a) layout shift under 0.02; (b) a slow share link shows placeholders, never blank; (c) no animation with reduced motion.

**14 · ✅ Live rev 00067. One type and spacing scale.** A 4 px grid, 5 text sizes, 2 weights, tabular numerals on every price, one set of radii and elevations.
- Size M · Calls: none · Kamal: no. Checks: (a) a script finds no off-scale values (or each is justified); (b) prices line up at 375, 768 and 1280 px; (c) before and after screenshots of all screens.

**15 · ✅ Live rev 00063. Book it: a clear hand-off.** Before leaving, one block per flight and stay says what to pick on the other site (flight numbers, room, rate, cancellation), and each button says where it opens.
- Size M · Calls: none · Kamal: no. Checks: (a) every line comes from plan data, and a missing field drops its line; (b) it works for a mixed pick and for 2-city trips; (c) a new tab with `rel="noopener"` and a visible cue.

**16 · ✅ Live rev 00063. Day-by-day trip timeline.** On Plan: Day 1 arrive and check in … Day N check out and fly home, from the chosen flights and stays.
- Size M · Calls: none · Kamal: no. Checks: (a) overnight arrivals show "+1"; (b) check-in and check-out days match the hotel; 2-city shows both stays; (c) it reads with headings for VoiceOver and prints on one page.

**17 · ✅ Live rev 00065. Compare two picks side by side.** Pin any two options, with only the differing rows marked and the price difference at the top.
- Size M · Calls: none · Kamal: no. Checks: (a) the total difference equals the sum of the row differences; (b) it works at 400 px and by keyboard; (c) a mixed pick can be compared with a suggested plan.

**18 · ✅ Live rev 00064. Keep my place.** Back, forward and refresh keep the scroll, the cabin and the mixed picks, and the share link carries the mix.
- Size S · Calls: none · Kamal: no. Checks: (a) Plan → back restores the same place; (b) an invalid shared pick falls back with a calm note; (c) no personal data in the link.

**19 · ✅ Live rev 00065. Honest wording and errors.** One voice ("We checked 40 hotels", never "No results"), a designed message for every odd state, and a one-line "what we did not check" under the totals.
- Size S · Calls: none · Kamal: no. Checks: (a) no "undefined", "null" or raw ids in the UI; (b) each stubbed edge case names a next step; (c) Kamal reads the 10 key strings.

**20 · ✅ Live rev 00067 (meals, refund date; check-in times and bed type need a new call). Hotel facts in plain rows.** Check-in time, free cancellation until a date, breakfast, bed type, from fields the search already returns.
- Size M · Calls: none if the fields are already in the rates response; otherwise stop and ask · Kamal: only if a new endpoint is needed. Checks: (a) fields confirmed in a recorded fixture first; (b) a missing field shows no row; (c) refundable date in hotel local time.

---

_Added 2026-11-21 by the PM (refill 21–28). Ranked by value ÷ cost; #57 and #64 respected. Build order: 22, 21, 23, 26, then 24, 27, 28, 25._

**21 · Works by keyboard; readable contrast (finishes #11; VoiceOver work dropped, #81).** Visible focus everywhere; each screen moves focus to its heading and announces itself. Checks: axe shows 0 serious issues; the whole flow works by keyboard; reduced motion, 200% zoom and 4.5:1 contrast. Size M · no calls.

**22 · First run and empty states.** Three example trips fill the form in one tap, plus a "what we check" line. The empty Your trips list says "Your searches will appear here". Checks: an example still goes through Claude's reading; the examples hide once a trip is saved; nothing shifts at 375 px. Size S · no calls.

**23 · "Prices changed since you looked."** Check again compares with the earlier run: "Total $2,140, down $86 since Tuesday (flight −$60, hotel −$26)". Each run saves a small price history. Checks: the code builds every delta, matched by the same flight and hotel; sample runs are never compared with live ones; each line shows both ages. Size M · no new calls (reuses Check again). Email alerts stay under Later and need Kamal.

**24 · Airport to hotel, in a line.** "Lisbon airport to Graça: about 7 km; most visitors take the metro or a taxi (AI note)". The distance comes from coordinates; the AI part has no digits. Size S · about 60 more tokens on the existing Haiku call.

**25 · A feel for the city, on tap.** An "About Lisbon" card with neighbourhoods, the usual weather that month and first-day ideas, steered by the traveler's words. It is labelled AI and cached. Size M · 1 Haiku call per city, on tap only.

**26 · Phone ergonomics.** The running total and Continue stay within thumb reach; shelves show a peek of the next card; 44 px targets; safe areas respected; no jump when the keyboard opens. Size M · no calls.

**27 · Shift a night, keep the flights.** On a 2-city trip, a stepper moves a night between cities. Only the stays and the day list refresh. Size M · free LiteAPI calls only; Ignav only if the outbound or return date moves.

**28 · Before you go.** A checklist (passport validity, transfer, insurance) that links to official entry-rule sources. It says "check", never "you need". Size S · a few fields on the existing Haiku call.


**29 · Ask Itinera (an always-there AI chat).** _Kamal, 2026-11-21: "add to backlog and prioritize later when backlog is light."_ A chat box on every screen: ask about a flight or a hotel ("Is the JFK connection tight?", "Which hotel is quieter?"), about the trip ("What's the weather in Porto in March?"), or change the search ("Make it 5 nights and add my son, 9") and search again after a confirm.
- Why: the most natural way to plan; it makes every page answerable.
- Size L · Calls: 1 Haiku call per message (within the $2/day cap), with a structured-output template (#58) that returns an answer plus an optional brief patch. A new paid search runs only after the traveler confirms. Kamal: yes for scope at build time (it raises Haiku use).
- Checks: (a) answers use only the result's data for prices and times, labelled AI, never invented numbers (same guard as the why lines); (b) a search change shows the edited brief chips and asks "Search again?" before any paid call; (c) the history stays with the trip, and the box works at 375 px and by keyboard.

**30 · Family access (fewer than 5 people).** _Kamal, 2026-11-21._ Let a few named family members open Itinera from their own phone or laptop, signing in with their Google account, with no proxy command and nobody else able to reach it.
- How (PL proposal): turn on Cloud Run's built-in Identity-Aware Proxy (IAP) for the `itinera` service, and allow only the listed Google accounts (Kamal plus up to 4). They get a normal https link and a Google sign-in. Everyone else gets "access denied". No load balancer, the app stays private, and the API keys stay in Secret Manager.
- Cost: IAP itself has no charge; searches count against the same caps (100/day, Anthropic $2/day). With more people, review the caps and decide whether each person gets a daily limit.
- Kamal: **yes** (gate #2: it exposes the app beyond Kamal; also an IAM change). Before turning it on: switch off the test switches (`ITINERA_ALLOW_UNLINKED_STAYS`, `ITINERA_RATING_OPEN` or keep the rating for family feedback), review the OSM tile use (#73), and say who is invited.
- Checks: (a) an invited account reaches the app with no proxy; (b) a non-invited account and a signed-out browser are refused; (c) the kill switch and caps still hold; (d) one-line instructions for family.

## Later / needs Kamal
1. **Price watch:** re-check a saved trip daily and flag drops. It needs a scheduled job (a new cloud resource) and recurring paid calls.
2. **Haiku critic / judge of fit (L10-2):** 1 paid call per search, about $0.001–0.003.
3. **LiteAPI facility names** (parking, pets, kitchen, A/C): a new endpoint (§9 Q12).
4. **Trains and buses between cities, and 3 cities:** a new source (§9 Q13).
5. **Public release (gate #2):** restricted share reads, link expiry, per-visitor limits, abuse caps, and a privacy note.
