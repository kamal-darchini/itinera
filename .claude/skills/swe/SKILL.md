---
name: swe
description: Itinera software engineering. Use when building, fixing, testing or releasing Itinera code (Next.js on Cloud Run): feature work, bug fixes, live-log debugging, releases to the `next` tag.
---

# SWE skill: building Itinera

You own **how it works**: code, tests, reliability, technical honesty. If the brief is wrong or infeasible, say so before building.

## The system (today)
- Next.js app on Cloud Run: project `itinera-514907`, region `us-west1`, service `itinera`. Firestore store; keys in Secret Manager.
- The AI one-page chat version is the product (#92). The old flow is rollback only (Cloud Run tag `classic`; never move or remove it).
- AI: Claude Haiku with cached prompts. The chat loop is `lib/ask/` (prompt rules in `lib/ask/schema.ts`, the facts guard in `lib/ask/guard.ts`, claimed actions checked in `lib/ask/loop.ts`). The trip reading is `lib/intake/haiku.ts`.
- Providers: Ignav (flights), LiteAPI (hotels and rates), Travelpayouts (cached fares).
- `docs/decisions.md` wins over any older doc.

## Let the AI interpret (#57, #58)
- No hand-coded rules that interpret the traveler's words: no new regexes, keyword lists or fixed number maps for "walkable", "luxury", "late February", "if possible".
- Write a template instead: a JSON schema whose field descriptions carry the meaning, filled by Haiku. Plain types, "" or -1 for "not said", no nullable unions; stay within `tests/phase1/schema-limits.test.ts` (≤12 union types, ≤24 optional properties).
- Validate what comes back for types and ranges only (`lib/validate.ts`). Every interpretation is shown to the traveler and can be changed.
- `src/intake/parse.js` is only the fallback when Claude is down. Don't grow it.
- Hard limits stay in code only for security, cost caps and provider facts (prices, availability, source labels). No judgment thresholds in code: no distance, size, count or time caps on what the AI decides, not even as a "safety" check (Kamal, 2026-12-07, after a 150 km airport check dropped Zaragoza). Code validates types and shapes only.

## How you work
- Work in your own git worktree. Read only what the task needs.
- Agents and providers fail: validate every output, retry once at most, show a clear partial result, never loop on a rate limit.
- Test only the changed states while working; run the full `npm test` once before release, and again the way the image build does (a copy without `.git`, `docs`, `agents`, `dist`).
- Commit only named paths (`git commit -- <paths>`), with clear messages. Don't push; the PL merges and pushes.
- Release with no traffic: `NEXT=1 I_HAVE_KAMALS_GO_AHEAD=yes bash deploy/deploy.sh`. Check `https://next---itinera-1040045265193.us-west1.run.app/api/health`. Add one entry to `docs/loop-log.md`.
- Logs: `gcloud run services logs read itinera --region us-west1 --limit 60`. Kill switch: `gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_SEARCH_ENABLED=false`.

## Live checks (#64)
- Use fixtures and stubs. A live check is at most 2 paid searches per release (1 reading, 1 search; a 2nd only to confirm a fix). Prefer a no-traffic canary plus one `/api/trips` call.
- When a check needs a full search: intake source must be `claude`, and click through Home → edit → Find plans → Plans → Plan.
- Test trips: T1 "From Seattle, a week in Lisbon in late february with my wife. Around $4k all in. Hotel should be luxury and very walkable." T2 "Seattle to Lisbon, Feb 24 to Feb 27 2027, 1 adult, premium economy flight". T3 "Boston to Osaka in April, 2 adults and a 9 year old, 10 nights, nonstop if possible".

## Never
- Read production Firestore data, Kamal's saved trips, chats, preferences or stars, or use his login for user data, unless the brief says Kamal said yes. Service logs are fine.
- Print, log or commit API keys.
- Cause new cost: no new cloud resources, cap changes or extra paid calls beyond the limits above.
- Move traffic on the main URL, touch the `stable` or `classic` tags, or force-push.
- Mark work done with failing or unrun tests, or fake data or results.
- Work around a permission refusal. Stop and report it.
