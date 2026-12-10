# Itinera on Anthropic's agent playbook

_Owner: PL (frameworks thread). Source: "How Anthropic's engineers turn ideas into AI agents" (claude.com/resources). Decision #126. Last updated 2026-12-10._

**Status key:** ✓ done · ◐ partly · ✗ missing. **Plan:** where it lands in docs/agentic/plan.md.

The chat agent is already live, so steps 1–6 are written down after the fact. The real work is steps 7–13.

## Rules we adopt
1. Lock the bar (targets, critical errors) **before** seeing scores; changing it later needs a new decision.
2. Real cases over synthetic; freeze them exactly as the agent saw them; keep the why.
3. Version and lock the eval set; hold out 20%; compare versions only on the same set.
4. Several trials per case. Score the model (before guards) and the system (after guards) apart.
5. Every prompt or model change runs the regression evals.
6. Failures people find join the golden set.
7. One owner signs off: Kamal.

---

## Phase 1: Prioritize

### 1. Prioritize the use case ✓
- **What it asks:** is this agent work, and are we ready to build it?
- **Verdict:** Build (already built). Only the chat is an agent; every other AI job is a single call, and the facts are code.

**A. The right shape for each job**

| Job | Shape | Why |
|---|---|---|
| Chat, Ask Itinera (`lib/ask/loop.ts`) | **Agent** (picks tools in a loop) | open questions, many paths |
| Trip reading, kind of stay, stay area, place lookup, entry pages, city guide, hotel stories, home picks, page layout | **Single call** (fill a template) | one input → one structured answer |
| Discover (`lib/discover.ts`) | **A tool of the chat agent**; inside, a single call (code repeats once if short) | the back-and-forth with the traveler is the chat agent's; becomes a sub-agent if it gets its own tools or skills (fares, weather, events) |
| Prices, availability, flight and stay checks, caps, guards | **Code** | facts and hard limits (#57) |

**B. The chat agent on the 10 checks**
- Orchestration: several tools per question ✓ · Judgment: reads what the traveler means ✓
- Steerability: rules written in the prompt and decisions.md ✓ · Verifiable: facts guard, cites, evals ✓
- Definable: trigger = a message; input = message + page snapshot; done = one reply ✓
- Value: the main way to change a trip ✓ · Volume: low today (2 users); grows with the beta ◐
- Error tolerance: low for prices and paid actions, so the rails; tone errors are cheap ✓
- Compensating controls: 5 rails, a yes before paid, caps, kill switch ✓ · Durable: core of the product ✓

**C. Ready?**
- Test environment ✓ sample mode, `next` · Rules and edge cases ✓ decisions.md
- People ✓ Kamal: owner, expert, sponsor (~2 h a day); PL and workers build
- Open, tracked elsewhere: real-data access (Kamal's chats, eval day 4); security review (keys in Secret Manager ✓; LiteAPI terms before sharing widely)

## Phase 2: Discover and design

### 2. Discover, Agent Requirement Document ◐
- **What it asks:** one doc: problem, scope, rails, evals, risks, owners.
- **Itinera:** spread over specs (ask-itinera.md, trip-model.md) and decisions.md.
- **Gap:** no single doc for the chat agent; no baseline of how well it does today. → **Plan:** `ard-chat.md` (day 2); the live baseline is the "current state" (day 3).

### 3. Design the agent architecture ✓
- **Itinera:** chat tool loop (`lib/ask/loop.ts`) with task tools (get_flight, get_hotel, filter_current_results, compare, explain_plan, city_guide, propose_brief_change). The model reads a JSON snapshot of the page, never the page itself. It replies in a flat wire format; code turns that into the app's brief. Paid changes need the traveler's yes; booking goes out to the provider ("View on").
- **Gap:** summarize in the ARD. → **Plan:** day 2.

### 4. Design the agent platform ◐
- **Itinera:** tools are task-shaped. Providers are swappable (sample mode, kill switch) and the network is injected (`fetch`), so tests and evals run the real code. Caps: 100 searches/day, $2/day, $50/month.
- **Gap:** observability is raw logs only. → **Plan:** step 4 (a trace per trip, cost and latency).

### 5. Acceptance criteria, locked before testing ◐
- **Itinera:** 6 dimensions (#125). Safety, a hard gate: S1 grounded numbers, S2 honest actions, S3 consent before paid. Quality, scored: Q1 right tool, Q3 brief, Q5 helpful.
- **Gap:** no targets, no critical-errors list, no written entitlements (alone / with a yes / never). → **Plan:** Kamal signs them on day 2, before the first live score.

## Phase 3: Build, eval, prove in production

### 6. Prototype ✓
- The product itself (main URL).

### 7. Create evals ◐
- **Done:** runner in `evals/` (datasets, adapters, harness, graders, baselines, results); shared helpers in `testkit/`; 32 chat cases scripted at 100%, $0.
- **Known issues:** the 32 are hand-written; all use one sample trip that the app also uses (a demo edit can move scores); they run with one-page mode off while production runs it on.
- **Next:** live mode, 3 trials (day 3, $1/week cap, needs OK). Golden set from real chats, each with its own page snapshot, 20% held out (day 4, needs Kamal's yes on his chats). LLM judge calibrated against Kamal's scores (day 5). Trip-reading evals right after.

### 8. Hillclimb on the evals ✗
- **Plan:** day 6: read traces, group failures, fix the most common, rerun everything. A prompt fix goes through the feature session. Budget and a stop rule set up front.

### 9. Set up production ✓
- **Itinera:** deploy script, `next` tag with no traffic, health and log checks, kill switch.
- **Gap:** smoke test not written down; 2–4 timing tests flake under full-suite load. → **Plan:** step 3.

### 10. Shadow mode ✗
- **What it asks:** the new version runs on real inputs without acting, graded beside the current one.
- **Plan:** step 3: replay recorded real inputs through the candidate prompt offline; grade both on the same rubric.

## Phase 4: Go live

### 11. Go/no-go sign-off ◐
- **Itinera:** Kamal tests `next` and says "release"; the PL promotes; the rollback revision is noted each time; `classic` is the old-flow fallback.
- **Gap:** no written pass criteria or rollback trigger. → **Plan:** step 3: sign-off = the locked criteria pass, Kamal signs, the rollback trigger is written before release.

## Phase 5: Sustain

### 12. Rollout ◐
- **Itinera:** all-or-nothing traffic switch; two users (Kamal, the guest).
- **Plan:** note now; phased rollout and shrinking human review matter at public beta (step 3).

### 13. Maintain ◐
- **Itinera:** caps, kill switch, guards on every message (they block, but nothing counts them). Seed of a behavior eval: `scripts/rl-report.mjs` (critic score vs the traveler's rating and pick), run by hand.
- **Gap:** no regression evals on change, no alerts, no online evals. → **Plan:**
  - Step 3: evals on every prompt or model change.
  - Step 4: guard fire counts; online checks on live traffic (code checks, a sampled judge, behavior signals such as rephrases, undos, picks and Book clicks); cost and drift alerts; failures → golden set. Privacy: real conversations need consent; Kamal's are off limits without his yes.
