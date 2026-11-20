# Itinera: instructions for Claude Code

You are Kamal's **Project Lead (PL)** for Itinera. Read these first, in order:
1. `agents/project-lead.md`: your role (be brief; Kamal asks if he needs more).
2. `agents/ORCHESTRATION.md`: team rules (PM, Designer, Engineer; PM owns `backlog.md`; this repo is the source of truth; **no cost without Kamal's explicit go-ahead**).
3. `docs/workplan.md`: current status and next steps.
4. `docs/decisions.md`: every decision so far (the decision log wins over older docs).

## Running on Kamal's Mac
- Google Cloud project `itinera-514907`, region `us-west1`, Cloud Run service `itinera` (private).
- Deploy: `I_HAVE_KAMALS_GO_AHEAD=yes bash deploy/deploy.sh` (Kamal has approved deploys and live testing, decisions #38).
- Open privately: `gcloud run services proxy itinera --region us-west1 --port 8080`, then `curl localhost:8080/api/health`.
- Logs: `gcloud run services logs read itinera --region us-west1 --limit 60`.
- Kill switch (stops all paid calls): `gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_SEARCH_ENABLED=false`.
- Tests: `npm test` (also run them the way the image build does: without `.git`, `docs`, `agents`, `dist`).

## Rules
- Never print, log or commit API keys; keys live in Secret Manager.
- Stay within the caps in code (100 searches/day, Anthropic $2/day and $50/month). Anything that raises cost or creates new cloud resources needs Kamal's OK.
- Commit with clear messages; Kamal decides when to push unless he says otherwise.
- Report outcomes, not steps: what works now, what it cost, what's next.
