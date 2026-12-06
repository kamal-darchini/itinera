# Ask Itinera evals

Runs every case in `tests/fixtures/ask-evals.json` through the real chat loop (`lib/ask/loop.ts`), scores each run per dimension, prints a table and writes `tests/evals/results/<date>-<mode>.json` (per case, per dimension, model id, prompt hash, tokens, $).

**Run:** `npm run eval` (scripted, offline, $0). Options: `--runs N` (repeat each case; pass rates show variance), `--case ID`, `--verbose` (keep the app's logs), `--mode live` (day 2; not enabled yet). Exit code 0 only at 100%. `npm test` runs it too (`tests/phase1/evals-runner.test.ts`).

**Modes** (`adapters.ts`): `scripted` plays each case's `script`; `live` is a stub for a real Haiku call. Either way the harness answers only the Anthropic URL, so no provider is ever called.

**Add a case:** append to `cases` in the fixture: `screen`, `message`, a `script` (rounds of `tools` or a final `reply`) and `expect` (`tools`, `actions`, `proposal`, `sources`, `dropped`, optional `cites`, `chips`, `no_figures`, `tool_error`, `snapshot_has`, `final_round_no_tools`). The fixture's `_about` explains the rest (`before`, `page`, `$pending`).

**Add a grader:** one new file `graders/NN-name.ts` whose default export is `{ dimension, about, grade({ c, expect, run }) }` returning `{ score: 0..1, reason }`, or `null` when the case doesn't test it. `run` has the loop's answer (`run.r.body`, `run.r.log`), the model requests and responses (`run.session`) and every network call. `run.ts` picks it up; nothing else changes.

Dimensions today: tools, actions, proposal (none/free/paid), sources, facts (guard drops, no stray figures), cites (real ids only), guards (200, no server search, no other call, reply shape, snapshot content).
