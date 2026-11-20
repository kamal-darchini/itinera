# Improvement loop (decision #40)

The PL runs the team in repeated iterations and reports to Kamal **after every 3 iterations**. Kamal adds comments at any time; they go to the top of the queue.

## One iteration
1. **Pick** (PL): up to 3 items. Kamal's open comments first, then backlog P0, then P1, then whatever the last live test showed was worst.
2. **Spec + design** (PM and Designer, in parallel): the PM writes the spec change (acceptance criteria) in `docs/specs/`. The Designer writes the flow or design change in `docs/design/`. Each one ends with a Handoff.
3. **PL check** (stands in for gate #1, within the limits below): the spec and design agree, cover the items and stay in scope. If they don't, they go back to the same agent.
4. **Build** (Engineer): code plus tests, and `docs/build-notes/loop-<n>.md`.
5. **Ship privately** (PL): the tests pass in the image build → `deploy/deploy.sh` → run the **test trips** below on the live service.
6. **Review** (PM against the acceptance criteria, Designer against the design, using the live results). Issues go to the PM, who files them in `backlog.md`.
7. **Log** (PL): one row in `docs/loop-log.md` with the scorecard, cost and what is next.

## Test trips (same every iteration, so results compare)
- T1 (Kamal's): "From Seattle, a week in Lisbon in late february with my wife. Around $4k all in. Hotel should be luxury and very walkable."
- T2: "Seattle to Lisbon, Feb 24 to Feb 27 2027, 1 adult, premium economy flight"
- T3: "Boston to Osaka in April, 2 adults and a 9 year old, 10 nights, nonstop if possible"

## Scorecard (per iteration)
- **Intake source is "claude" on every test trip.** A keyword fallback means the AI reader is broken; treat it as a P0. (Missed in loops 4–5: the reader failed with HTTP 400 for two deploys.)
- **Click through the whole flow in the browser on the deployed build** (Home → Check your trip with an edit → Find plans → Plans → Plan) before calling a deploy good. API calls alone don't catch dead buttons.
- Options shown per test trip (the target is 3 real choices when the data allows).
- Brief fidelity: every request in the text is either captured or flagged as not supported. Nothing is silently dropped.
- Flow: screens and taps from typing to seeing plans; anything a new user would get stuck on.
- Tests passing; live errors in the logs.
- Cost of the iteration (searches, provider calls, Anthropic $).

## Limits (anything outside these goes to Kamal first)
- Private service only. Gate #2 (anything public) stays with Kamal.
- No new paid services or accounts, no change to the cost caps, at most 6 live searches per iteration.
- Scope: Kamal's comments, the backlog and the approved spec. A new feature area, brand or audience question, or a change that contradicts a decision in `docs/decisions.md` → ask Kamal.
- The PL never pushes to GitHub; Kamal pushes.
