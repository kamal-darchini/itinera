# Runbook: money and limits (B2, decision #127)

## Kill switch: stop every paid call

**Careful: the one-liner alone does not stop the live site.** The main URL is pinned to one revision (`--to-revisions REV=100`), so `gcloud run services update itinera --update-env-vars ITINERA_SEARCH_ENABLED=false` only makes a new revision with no traffic, and it is built from the service's latest image, which may be `next`'s code. Drill finding, 2026-12-10. To stop paid calls on the main URL, **keeping the same code**:

```
# 1. The live revision: the entry with "percent: 100"
gcloud run services describe itinera --region us-west1 --format='yaml(status.traffic)'
# 2. Its image (put the revision name in place of LIVE)
gcloud run revisions describe LIVE --region us-west1 --format='value(spec.containers[0].image)'
# 3. A new revision of that same image with the switch off, no traffic yet (put the image in place of IMAGE)
gcloud run services update itinera --region us-west1 --image IMAGE --update-env-vars ITINERA_SEARCH_ENABLED=false --no-traffic
gcloud run services describe itinera --region us-west1 --format='value(status.latestCreatedRevisionName)'
# 4. THIS CHANGES WHAT IS LIVE: send the main URL to it (put the new name in place of OFF)
gcloud run services update-traffic itinera --region us-west1 --to-revisions OFF=100
```

Then tag it `stable` (`--update-tags stable=OFF`) so the records match. Back on (Kamal's call): the same steps with `=true`, or promote the next release. Anything but exactly `true` is off. Note: step 3 changes the service template's image and switch, so the next `NEXT=1` deploy keeps `ITINERA_SEARCH_ENABLED=false` until it is turned back on (fail-safe).

**What stops:** every call that costs money (Ignav flights and fare checks, LiteAPI hotels, Travelpayouts fares, every Claude call: chat, trip reading, places lookup, city guides, discoveries). They all pass one gate (`Budget` in `lib/cost.ts`), which refuses with the switch off; `tests/phase1/kill-switch.test.ts` proves it offline and fails if a new module calls the network without that gate.

**What the traveler sees:** searches run on sample data, labelled "Sample"; a refused search says "Searches are paused." and keeps the trip; the chat says "The assistant is switched off for now." and what still works; a cabin check says "Live prices are off". No error pages.

**Check it worked:** `curl -s https://itinera-1040045265193.us-west1.run.app/api/health` shows `"paid_calls_enabled": false`, and a search on the main URL shows the "Sample" label.

## Per-person daily caps

Every signed-in person has a role (`lib/user-caps.ts`), on top of the global caps (100 searches/day, Anthropic $2/day and $50/month, the provider caps), which never change here:

| Role | Who | Per UTC day |
|---|---|---|
| owner | a sign-in line ending in `owner`, or a username in `ITINERA_OWNERS` (comma-separated) | no own caps |
| guest | a line ending in `guest` (`docs/demo.md`) | 60 messages, 5 searches, 2 versions, 10 discoveries, 4 cabin checks |
| member | everyone else signed in (family, invite beta) | 40 messages, 3 searches, 1 version, 5 discoveries, 2 cabin checks |

- **Mark Kamal's login as owner** before promoting a revision with B2, or his own login gets 3 searches a day. Easiest, no secret change (nothing live changes; the name is not a secret):
  `gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_OWNERS=<his-username> --no-traffic --tag next`
  Later deploys keep it.
- **Change a member cap:** `ITINERA_USER_SEARCHES_PER_DAY`, `ITINERA_USER_ASK_PER_DAY`, `ITINERA_USER_VERSIONS_PER_DAY`, `ITINERA_USER_DISCOVER_PER_DAY`, `ITINERA_USER_CABIN_PER_DAY` (a bad value falls back to the default). Raising them is a cost decision (Kamal).
- At a cap the person sees what happened and when it resets (midnight UTC, 4 pm Pacific); nothing else is refused. The log says `[user-cap] member searches 3/day reached` (no username).

## Cost alarms

When global spend crosses 50% and 80% of a cap, one warning line per threshold per period, e.g.

```
[cost-alarm] anthropic_month 80% ($40.12 of $50) period=2026-12
[cost-alarm] searches_day 50% (50 of 100) period=2026-12-10
```

Names: `searches_day`, `anthropic_day`, `anthropic_month`, `ignav_calls_day`, `liteapi_calls_day`, `travelpayouts_calls_day`. Read them with:

```
gcloud run services logs read itinera --region us-west1 --limit 200 | grep cost-alarm
```

**To get an email or a phone push (needs Kamal's OK; none of this exists yet):**
1. A log-based alert policy in Cloud Monitoring on `resource.type="cloud_run_revision" AND textPayload:"[cost-alarm]"` (free at this volume).
2. A notification channel: his email, or the Google Cloud mobile app for push.
3. Separately, a Cloud Billing budget with email at 50/90/100% (free; a billing-account setting) as a backstop for spend outside the app's counters.

## Google sign-in with invite codes (B1)

Off until Kamal sets it up (`ITINERA_GOOGLE_SIGNIN`, default off): the sign-in page is the password form, as before. On, it shows "Continue with Google"; a new Google account must enter an invite code once; the password logins keep working behind "Use a username and password". Method: Google Identity Services ID token, checked on the server (no Firebase project, no SDK, nothing stored but the account's id and email). Free.

**Setup (Kamal, about 15 minutes, all in project `itinera-514907`):**
1. Console → **Google Auth Platform** (APIs & Services → OAuth consent screen) → Get started.
   - App name `Itinera`, user support email: yours. Audience: **External**. Contact email: yours. Agree, Create.
   - **Branding:** App home page `https://itinera-1040045265193.us-west1.run.app`, privacy policy `https://itinera-1040045265193.us-west1.run.app/privacy` (the page must be live before publishing), terms optional. Leave the logo empty (a logo starts Google's brand review).
   - **Data access:** add nothing; the button asks only for `openid`, `email`, `profile` (no review needed).
   - **Audience:** Publish app → **In production** (Testing would also require each person on a test-user list; the invite codes are the gate).
2. Console → Google Auth Platform → **Clients** → Create client → **Web application**, name `Itinera web`.
   - Authorized JavaScript origins:
     `https://itinera-1040045265193.us-west1.run.app`
     `https://next---itinera-1040045265193.us-west1.run.app`
     `http://localhost:3000` and `http://localhost` (local testing only)
   - Authorized redirect URIs: **none** (the button uses a popup and hands the token to the page).
   - Create; copy the **Client ID** (`…apps.googleusercontent.com`). It is not a secret; there is no client secret to keep.
   - Later, the own domain: add `https://<domain>` here and use it for the home page and privacy links.
3. Turn it on for `next` only (no traffic moves; later deploys keep env vars):
   `gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_GOOGLE_CLIENT_ID=<client-id>,ITINERA_GOOGLE_SIGNIN=on --no-traffic --tag next`
4. Make codes (first time: `gcloud auth application-default login`):
   `node scripts/invite-codes.mjs create 5 --label beta-1` → prints ABCD-EFGH codes. Also `list [--label beta-1]`, `revoke <CODE>`, `revoke --label beta-1` (unused only).
5. Test on the `next` URL in a private window: Continue with Google → invite code → Home. Then `list` shows the code used by your email. Sign out and back in: no code asked.
6. It goes live with the next promote (the env var is on the service). Off again: `--update-env-vars ITINERA_GOOGLE_SIGNIN=off`.

**What it stores (for the privacy page):** Firestore `accounts/g.<Google id>` {email, invite code, batch, admitted date} and `invites/<CODE>` {batch, used by, email, dates}. Trips' chats, prefs, stars and caps are keyed by `g.<Google id>` as by a username. "Delete my data" (B4) must also remove the `accounts` record and the email on the used invite.

**Limits:** a new Google account is a `member` (the B2 caps); to make one an owner, add `g.<id>` (from `list`) to `ITINERA_OWNERS`. To shut one out, set `disabled: true` on its `accounts/` document in the Firestore console: it applies at their next sign-in; a session already open lasts up to 30 days unless the session key is rotated (which signs everyone out). Failed Google tries count toward the same per-IP and daily limits as passwords. Your trips list stays in the browser for now (the spec's "trips on the account" item).
