# Our process vs Anthropic's agent playbook

_Owner: PL (frameworks thread). Source: "How Anthropic's engineers turn ideas into AI agents" (claude.com/resources, 2026-12-07): 5 phases, 13 steps. Read 2026-12-08. Decision #126._

Itinera's chat agent is already live, so phases 1–2 are done after the fact (cheap, written down once) and the real work is phase 3 (evals and hillclimbing) and phase 5 (sustain).

## The 13 steps, mapped

| # | Playbook step | Itinera today | Gap → what we do | When |
|---|---|---|---|---|
| 1 | Prioritize: is it agent-shaped, ready to build? | Built in MVP mode; deterministic parts (flight checks, prices, caps) are already code, not AI | Write the agent-shaped check once: which jobs are the agent's, which stay code | Acceptance doc |
| 2 | Discover, Agent Requirement Document (ARD) | Specs per feature (docs/specs/ask-itinera.md), decisions log | No single ARD for the chat agent → **docs/agentic/ard-chat.md** | Eval day 2 |
| 3 | Agent architecture | Tool loop, 5 rails (#110), trip model (#122) | Summarize triggers, tools, decision points, escalation in the ARD | Eval day 2 |
| 4 | Agent platform (tools by task, sandbox, observability) | Tools are task-shaped (get_flight, filter, propose_brief_change); logs only | Observability is step 4 of our plan | Step 4 |
| 5 | **Acceptance criteria, locked before testing** | Dimensions picked (#125); targets were to be set on day 5, *after* the baseline | **Moved:** targets, critical errors, human checkpoints, entitlements agreed in writing **before** the first live score (the playbook's "moving bar" anti-pattern) | Eval day 2 |
| 6 | Prototype | Done (the product) | — | — |
| 7 | **Evals: golden set of real cases** | 32 hand-written cases, one synthetic trip, shared sample data | **Gap.** Real cases frozen as the agent saw them (snapshot + message), production proportions, rationale per case, versioned, a held-out part. The 32 stay as the adversarial/starter set | Eval day 4 |
| 8 | **Hillclimb** (several trials, read traces, cluster failures, fix the top one, rerun all) | Not done; fixes came from Kamal's reports one at a time | One full loop in eval week; results keep full traces; a budget and a stop rule | Eval day 6 |
| 9 | Set up prod, smoke test | Deploy script, `next` tag, health checks | Smoke test written down as part of release | Step 3 |
| 10 | **Shadow mode** (new version on live inputs, not acting, graded on the same rubric) | `next` gets no traffic but isn't shadow | Replay recorded real inputs through the candidate prompt offline and grade both versions | Step 3 |
| 11 | Go/no-go, one owner, mechanical | Kamal says "release"; PL checks health | Sign-off = the locked criteria pass; owner Kamal; written rollback trigger | Step 3 |
| 12 | Phased rollout, human review that shrinks | All-or-nothing traffic switch | With 2 users, note it; matters at public beta | Step 3 (note) |
| 13 | Maintain: owner, sampled QA, regression evals on every change incl. model upgrades, drift and cost alerts, failures → golden set | Caps and kill switch; no evals on change, no alerts | Steps 3 and 4 of our plan | Steps 3–4 |

## Rules we adopt (from the playbook)
1. **Lock the bar first.** Targets and critical errors are written before results; changing them later needs a new decision with the reason.
2. **Real over synthetic.** Golden cases come from real use, frozen exactly as the agent saw them (no cleaning). Synthetic cases are for starting out and for attacks.
3. **Keep the why.** Every case says why its expected outcome is right.
4. **Version and lock the set;** a held-out part is never used while tuning (guards against tuning to the test).
5. **Several trials per case;** compare versions only on the same set version.
6. **Hillclimb by failure mode:** read traces, group failures, fix the most common, rerun everything.
7. **Every change runs the regression evals,** prompt and model upgrades included.
8. **Failures found by people join the golden set.**
9. **One owner** signs off (Kamal); the rollback trigger is written before release.

## Open with Kamal
- Real cases need real conversations: his own recent chats in production (his yes required), or new test chats on `next` recorded as cases. Where they are kept depends on whether the repo is public (a git-ignored folder or masked text).
