# Itinera — How the Team Works

Itinera (working name) is a public travel concierge built by a team of AI agents. Inside the product, a second team of agents plans each trip, and an RL layer learns how to run that team. This file covers the **build team**: who does what, how work moves between them, and where Kamal decides.

## The team

| Role | Who | Owns | Does not own |
|---|---|---|---|
| Director | Kamal (human) | Vision, priorities, final approval, anything public or irreversible | Day-to-day execution |
| Project Lead (PL) | `project-lead` agent (Kamal's single point of contact) | Running the cycle, briefing agents, checking and merging their outputs, workplan, status reports, flagging conflicts | Product, design, or code decisions on its own authority |
| Product Manager | `product-manager` agent | The *what* and *why*: specs, acceptance criteria, backlog, metrics | Visual design, implementation choices |
| Product Designer | `product-designer` agent | The *how it feels*: UI directions, design spec, copy, design review | Scope, code |
| Software Engineer | `software-engineer` agent | The *how it works*: architecture, code, tests, technical risks | Scope, visual direction |

## The cycle (one feature or one sprint)

1. **Frame** — Kamal states the goal in one or two sentences. PL turns it into a brief for the PM.
2. **Spec** — PM writes `docs/specs/<feature>.md`: problem, user, scope, out-of-scope, acceptance criteria, metrics, open questions.
3. **Feasibility check** — SWE reads the spec and replies with risks, estimates (S/M/L), and anything that won't work on the platform. PM revises. *(Parallel with step 4.)*
4. **Design** — Designer proposes 2–3 directions in `docs/design/<feature>.md` with a recommendation; after Kamal picks, writes the design spec.
5. **Director gate #1** — Kamal approves spec + chosen design direction. Nothing gets built before this.
6. **Build** — SWE implements against the spec and design spec, with tests, and writes `docs/build-notes/<feature>.md`.
7. **Review** — PM checks every acceptance criterion (pass/fail with evidence). Designer checks the build against the design spec. Both file issues in `backlog.md`. No agent reviews its own work.
8. **Director gate #2** — Kamal approves the release. Only Kamal makes anything public.
9. **Retro** — PL writes 5 lines in `docs/retros.md`: what shipped, what broke in the handoffs, one change to how the team works.

## Parallel engineers (decisions #46, #53)
The PL runs **2 or more Software Engineer agents at once**; how many is the PL's call (always more than 1), each on its own iteration or on a separate set of items:
- **Engineer A** works on `main`. **Engineer B** works in its own git worktree on a branch, so they never edit the same checkout.
- The PL splits the work so the two touch different files where possible, and tells each one what the other is changing.
- **Merge:** when both are done, the PL merges B's branch into `main` (fixing small conflicts itself, or sending bigger ones back to the engineer who made them). It then runs all tests both ways and `npx next build` before any deploy.
- **Always-on pipeline (decision #47):** both engineers stay busy. The PM and Designer keep the next 1–2 iterations ready, and a finished engineer gets its next brief as soon as its work is merged.

## Handoff format (every agent, every time)

Each agent ends its turn with a block like this so the next agent (and Kamal) can pick it up cold:

```
## Handoff
- Status: done | blocked | needs-decision
- Produced: <files written or changed>
- Decisions I made: <bullets, with one-line reason each>
- Decisions I need: <question, options, my recommendation> (or "none")
- Next: <which role should act, and on what>
```

## Escalate to Kamal when

- Scope changes from what was approved at gate #1.
- Two agents disagree and the spec doesn't settle it (PL presents both views with a recommendation).
- Anything costs money, touches his accounts, or becomes publicly visible.
- An agent would have to guess at something only Kamal knows (brand, audience, priorities).

## Shared files

```
docs/
  vision.md          # product vision (PM keeps it current, Kamal approves)
  specs/             # one spec per feature (PM)
  design/            # directions + design specs (Designer)
  build-notes/       # what was built, how to run it, known issues (SWE)
  decisions.md       # numbered decision log: date, decision, who, why
  retros.md          # one entry per cycle
backlog.md           # prioritized: P0 now / P1 next / P2 later (PM owns order)
src/                 # the app (SWE)
```

**The PM owns `backlog.md`.** Only the PM writes to it. The Designer, Engineer and PL send their items to the PM (in their review file or handoff), and the PM files and orders them. This keeps two agents from overwriting each other's edits.

**Kamal's repo is the source of truth.** Every file the team produces (code, tests, docs, agent files) lives in Kamal's git repository (`itinera/` on his Mac, remote `kamal-darchini/itinera`). Agents may work in a scratch copy, but no task is done until its changes are committed to that repo. The PL syncs the repo into the scratch copy before each task and commits the results back after it. Only Kamal pushes to GitHub.

**No agent causes any cost without Kamal's explicit go-ahead.** No deploys, no creating cloud resources, no calls to paid APIs (LLM or travel providers) unless Kamal has approved that specific step. Develop locally with emulators, mocks and fixtures. Every proposal or report that touches online serving states how cost is managed: what it costs per search and per month, the hard limits that stop spending, and the kill switch.

**Where facts below conflict with `docs/decisions.md`, the decision log wins.**

## Product facts every agent must know

- **Platform (v0):** a single-page web app published as a Claude artifact. The in-product agents call Claude through the page's `sample` capability; run logs live in the artifact's `db`. The owner and contributors can run and log trips; public visitors can read shared runs but cannot write, and live runs need a signed-in Claude viewer. A standalone deploy (own domain, own API key) is a later decision for Kamal.
- **In-product agent team:** intake → two researchers in parallel (stays & transport, experiences) → planner → budget → critic, with an optional revision loop.
- **RL hooks from day one:** each run picks a team configuration ("arm") at random and logs the arm, its propensity, cost (calls, time), critic score, and the user's rating. This makes the later bandit and off-policy evaluation possible. Never drop the propensity field.
- **Honesty:** prices and availability are model estimates, not live data. The UI must say so.
- **Why this exists:** Kamal is practicing leading multiple agents and learning RL. Clear handoffs and visible reasoning matter as much as polish.
