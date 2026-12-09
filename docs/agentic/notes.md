# Learning notes

_One entry per step: what we did, why, what surprised us, the interview answer. Plan: docs/agentic/plan.md._

## Step 1, day 1: what an eval is (2026-12-08)

**Did:** an eval runner in `evals/` (32 chat cases, 7 code graders, scripted mode, $0); picked the 6 scored dimensions (#125).

**Learned**
- **Test vs eval vs online eval.** A test checks our code with a scripted model (same result every run). An eval runs the real model on known cases and scores its choices. An online eval scores real production conversations, which have no answer key, so it uses code checks, a sampled LLM judge and user behavior.
- **Our "chat evals" were tests.** The 32 cases played a scripted model: they proved the loop and guards work, never what Haiku decides. Day 2's live adapter turns them into an eval.
- **Safety vs quality.** Safety dimensions are a hard gate (one failure blocks). Quality dimensions are a score with a baseline (a real drop blocks). One blended score hides a safety failure behind good averages.
- **Score the model and the system apart.** The facts guard hides an invented price from the traveler (the system passes), but the model still tried (the model fails). Measure both, or the guard silently carries a weak prompt.
- **Graders:** code where you can (free, exact, every push), a judge where you must (helpfulness, tone), and calibrate the judge against human scores. Code checks need testing too ("a couple hundred dollars" beats a digit regex).
- **Where dimensions come from:** ours were top-down (rails we already wrote, #110, #106). Real teams also go bottom-up: read real conversations, group the failures, turn each group into an eval (error analysis).
- **Isolated, but the production setup.** Evals never run in production and use no real data, but they must run the exact production prompt, model and flags. Ours ran with the one-page mode off while production runs it on: a confident score about the wrong thing.
- **Evals are not tests (structure).** They have their own folder, their datasets are product data (a PM can own them), they cost money, they score instead of pass/fail. Kamal caught the PL putting them under `tests/`; moved to `evals/` before day 2.
- **Dependency injection makes it work.** `readTrip` always calls `readWithHaiku`; only the `fetch` passed in changes (`fakeFetch` in tests, the real one in production and in live evals), so tests and evals run the real production code.
- **Wire format vs app format.** The model fills a flat, simple JSON (`"walkable": "read"`); code turns it into the app's richer brief (`toggles.walkable = {on, mark}`). That conversion layer is where many agent bugs live.

**Interview answers**
- *"How do you know your agent got better, not worse?"* (in progress) A fixed eval set run on the real model before every prompt or model change, safety as a hard gate, quality against a baseline.
- *"Why not let an LLM judge score everything?"* Safety needs exact, repeatable checks, and code is free, so it runs on every push; judges cost money, vary, and have biases (longer answers, their own style). Code where you can, a judge where you must, calibrated against human scores.
