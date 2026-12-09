# Ask Itinera evals

Tests ask "does our code work?"; evals ask "is the model good enough?", scored per dimension. The PM owns the datasets.

Each case in `datasets/chat.json` runs through the real chat loop (`lib/ask/loop.ts`); each run is scored per dimension, a table is printed and `results/<date>-<mode>.json` is written (per case, per dimension, model id, prompt hash, tokens, $).

**Run:** `npm run eval` (scripted, offline, $0). Options: `--runs N` (repeat each case; pass rates show variance), `--case ID`, `--verbose` (keep the app's logs), `--mode live` (day 2; not enabled yet). Exit code 0 only at 100%. `npm test` runs it too (`tests/phase1/evals-runner.test.ts`).

**Layout**
- `run.ts`: the one entry.
- `datasets/chat.json`: the chat cases and the page snapshots they use.
- `harness/chat.ts`: the sample Seattle → Lisbon run and one message through the loop (shared with `tests/phase1/ask.test.ts`). Fake fetch, fake-key settings, budget and sample data come from the top-level `testkit/`; evals never import from `tests/`.
- `adapters/`: what plays the model. `scripted.ts` plays each case's `script`; `live.ts` is the day-2 stub for real Haiku. Either way only the Anthropic URL answers, so no provider is ever called.
- `graders/code/`: one file per dimension, checked in code. `graders/judge/`: LLM judge prompts (day 3).
- `baselines/`: committed baselines. `results/`: local runs, git-ignored.

**Add a case:** append to `cases` in `datasets/chat.json`: `screen`, `message`, a `script` (rounds of `tools` or a final `reply`) and `expect` (`tools`, `actions`, `proposal`, `sources`, `dropped`, optional `cites`, `chips`, `no_figures`, `tool_error`, `snapshot_has`, `final_round_no_tools`). The dataset's `_about` explains the rest (`before`, `page`, `$pending`).

**Add a grader:** one new file `graders/code/NN-name.ts` whose default export is `{ dimension, about, grade({ c, expect, run }) }` (type in `graders/types.ts`) returning `{ score: 0..1, reason }`, or `null` when the case doesn't test it. `run` has the loop's answer (`run.r.body`, `run.r.log`), the model requests and responses (`run.session`) and every network call. `run.ts` picks it up; nothing else changes.

Dimensions today: tools, actions, proposal (none/free/paid), sources, facts (guard drops, no stray figures), cites (real ids only), guards (200, no server search, no other call, reply shape, snapshot content).
