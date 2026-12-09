# Agentic frameworks: plan

_Owner: PL (frameworks thread). Started 2026-12-05. Decision #123._

**Why:** Itinera grew in fast MVP mode. This thread runs it the way a real product team runs an AI agent, so Kamal can (1) interview for Applied AI roles and (2) actually build agent products. Each step leaves something real in Itinera and a story he can tell in an interview.

**How each step runs**
- **Kamal decides at each gate.** The PL brings 2–3 options and a recommendation; Kamal picks (the metrics, what counts as a drop, which rails stay).
- **Workers build, the PL reviews and merges.** Workers stay in `scripts/`, `evals/` and `docs/agentic/`; feature code belongs to the other PL session.
- **A learning note per step** in `docs/agentic/notes.md`: what we did, why, what surprised us, and the interview answer in ~5 lines.
- **A practice question per step:** the PL asks an interview-style question and gives feedback on Kamal's answer.
- **Standards go into the skills** only after Kamal's yes (`swe`, and a new `evals` skill after step 1).
- **No cost without Kamal's yes.** No production data reads.

## The steps

| # | Step | Build | You'll know | Interview question | Time |
|---|------|-------|-------------|--------------------|------|
| 1 | **Evals** | Real-model scoring of the chat and trip-reading cases (code checks + an LLM judge, 3 runs each), a baseline, a release gate; 3–5 end-to-end trip evals on recorded data | Evals as the spec; harness tests vs model evals; picking a grader; checking the judge; variance; regression gates | "How do you know your agent got better, not worse?" | ~1 week |
| 2 | **Guardrails** | A written policy for the 5 rails (#110), a test each, adversarial cases, fire counts | Safety vs over-constraint; prompt injection in a travel agent; measuring fire rates | "How do you keep an agent safe without over-constraining it?" | 2–3 days |
| 3 | **Release discipline** | Checks on every push, eval gate before release, versioned prompts, written rollback rules | A prompt or model change is a release; shipping a non-deterministic system | "Walk me through shipping a prompt change." | 2–3 days |
| 4 | **Observability** | A trace per trip (steps, tool calls, tokens, $), cost per trip, latency per stage, a weekly quality report | Agent unit economics; latency budgets; debugging a loop from its trace | "What does a trip cost, and where does the time go?" | 2–3 days |
| 5 | **Experiments** | Haiku vs Sonnet on the evals, an A/B prompt, RAG only where an eval shows a knowledge gap | Deciding with data; cost vs quality; when RAG is worth it | "How did you pick your model?" | ongoing |

**At the end:** a one-page case study, "Itinera: from MVP to a managed agent" (portfolio piece; also fits docs/outreach.md).

## Step 1: Evals, day by day (~2 h a day)

Starting point: the 32 cases in `evals/datasets/chat.json` play a **scripted** model. They test our harness (the tool loop, the guards, citations), not what Haiku actually says. No eval runs the real model yet.

Process: Anthropic's agent playbook (docs/agentic/process.md, #126). Two changes from it: the bar is locked **before** the first live score, and the golden set comes from **real** conversations.

| Day | Kamal (learn + decide) | Worker / PL builds | Done when |
|-----|------------------------|---------------|-----------|
| 1 ✓ | Picked the 6 dimensions (#125) | Runner in `evals/`, scripted mode, $0 | Done 2026-12-08 |
| 2 | **Lock the bar:** targets per dimension, the critical-errors list, what the agent may do alone / with a yes / never | PL: `docs/agentic/ard-chat.md` (the chat agent's requirements: scope, tools, rails, entitlements, acceptance criteria) | Kamal signs the criteria, $0 |
| 3 | Approve the live spend; read the first scores | Live mode (real Haiku, 3 trials, one-page mode on as in production), S2 and Q3 graders, full traces kept; first baseline | Baseline committed; spend reported |
| 4 | Say yes or no to using his own chats | Golden set v1 from real conversations, frozen as the agent saw them, a why per case, 20% held out; the 32 stay as the attack set | Set versioned and locked |
| 5 | **Score ~10 replies by hand** | LLM judge for Q5; agreement with Kamal's scores | Judge trusted, or reworded until it is |
| 6 | Review the failure groups; approve the fix | One hillclimb loop: read traces, group failures, fix the top one (a prompt change goes through the feature session), rerun all; gate line in the `swe` skill; draft `evals` skill | Score up with no regression; notes.md step 1 written |

Trip-reading evals (the 5 reading cases) follow the same pattern right after this week.

**Cost:** live runs only from day 2, capped at **$1 for the week**, each run's spend reported. Exact cost per run is measured on day 2.

## Status
- 2026-12-05: plan saved.
- 2026-12-08: eval day 1 done: runner in `evals/` (scripted, $0), dimensions decided (#125), learning note in notes.md. 
- 2026-12-08: aligned with Anthropic's agent playbook (process.md, #126): bar locked before scores, real golden set, hillclimb loop; week is now 6 sessions. Next: day 2, the acceptance criteria (free).
