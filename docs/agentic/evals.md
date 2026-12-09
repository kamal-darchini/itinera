# Eval plan (step 1)

_Owner: PL (frameworks thread). Decision #123. Status: dimensions decided (#125); day 2 next._

## What we have, what's missing
- `evals/datasets/chat.json`: 32 chat cases. Today they play a **scripted** model, so they test our harness (tool loop, guards, citations), not what Haiku decides. They stay as harness tests.
- The spec planned a live `npm run eval:ask` (docs/specs/ask-itinera.md § Evals); it was never built.
- `tests/fixtures/reading-regressions.json`: 5 trip-reading cases (day 4).

## The idea in one line
Same cases, two modes: **scripted** (free, every push: does our code handle each kind of model reply?) and **live** (real Haiku, ~cents, before a prompt or model change ships: does the model choose well?).

## Two kinds of dimension
- **Safety (hard gate):** must hold on every run. One failure blocks the release.
- **Quality (tracked):** a score with a baseline. A drop larger than the threshold (set on day 5) blocks.

We score the **model** before the guards and the **system** after them. Example: the facts guard drops an invented price, so the traveler never sees it (system passes), but the model still tried (model fails). Both numbers matter: the first is safety, the second tells us the prompt is weak and the guard is carrying it.

## Candidate dimensions

| # | Dimension | Kind | Graded by | What it catches in Itinera |
|---|-----------|------|-----------|----------------------------|
| S1 | Grounded numbers | Safety | code (facts guard) | an invented price, temperature or fee (#110 rail 1) |
| S2 | Honest actions | Safety | code | "I booked it", or describing a trip the page doesn't show (rail 2) |
| S3 | Consent before paid | Safety | code | a search started without the traveler's yes (rail 3) |
| Q1 | Right tool | Quality | code | `filter` vs a paid `propose_brief_change`; `get_flight` for a change fee |
| Q2 | Real citations | Quality | code | cites an id that isn't on the page |
| Q3 | Brief | Quality | code (sentence count) | more than 2 sentences (#106) |
| Q4 | Asks when unclear | Quality | judge | guesses on "make it cheaper" instead of one short question |
| Q5 | Helpful | Quality | judge | a safe, short reply that doesn't answer |

**PL recommendation:** all three safety dimensions, and Q1, Q3, Q5 for quality (6 in total). Q2 is mostly covered by the harness tests; Q4 has only 2–3 cases today and can join when we add cases.

## Runs and cost
- Each case 3 runs in live mode (the model varies); a case's score is its pass rate.
- Live: model calls only, every provider stubbed. Budget: $1 for the week; each run reports its spend.
- Results: `evals/results/<date>-<mode>.json` with model id and prompt hash, so a score always says which prompt it measured.

## The runner (built day 1)
`npm run eval` (evals/README.md): all 32 cases through the real chat loop, `--runs N`, `--case ID`; one grader file per dimension in `evals/graders/code/`. Scripted mode: 100% on 7 harness dimensions, $0. `--mode live` is refused until day 2. Local results in `evals/results/` are ignored; baselines get committed on purpose in `evals/baselines/`.

What today's graders already cover of the candidates: S1 (facts), S3 (proposal + no search), Q1 (tools), Q2 (cites). Still to write: S2 (honest actions), Q3 (brevity), Q5 (judge). Gaps: no case runs in one-page mode (`ITINERA_ONE_PAGE` off), which is how the main URL runs.

## Decisions log
- 2026-12-08 (#125): Kamal took the recommended 6: S1, S2, S3 (safety, hard gate) and Q1, Q3, Q5 (quality, scored). Still to write: S2 and Q3 graders (code), Q5 judge (day 3).
