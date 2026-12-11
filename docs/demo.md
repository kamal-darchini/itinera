# Sharing Itinera with a guest (DEMO-1, decision #111)

## What a guest gets

- **Their own small daily caps** (per UTC day, on top of every global cap): 60 chat messages, 5 searches (a saved answer is free), 2 of them version searches, 10 discoveries, 4 cabin fare checks. The global caps still hold: Anthropic $2/day and $50/month, 100 searches/day, the provider caps. B2 (#127): every other signed-in login has its own caps too (a member: 3 searches, 40 messages a day), except an owner (Kamal); see `docs/runbook.md`.
- **Instant sample trips on Home** ("Or try a sample: Lisbon + Porto in late April · Somewhere warm in February · Prices checked Nov 24"). They open with no search and no paid call. The Lisbon + Porto trip has 3 versions: Apr 20–26, the week after, and premium economy on the flight out. It also has a filled plan and 4 starred hotels. Each version shows when its prices were checked.
- **Where the samples come from (DEMO-2, decision #112):** one made-up trip ("Two friends from San Francisco, Lisbon 3 nights then Porto 3 nights, late April 2027, flying between, about $4,500") and one made-up idea ("Somewhere warm in February, from San Francisco"), captured on 2026-11-24 on a Mac with real providers and the in-memory store. They are nobody's trip, and no stored data was read. The first samples (DEMO-1), taken from Kamal's own runs, are gone from the current files and the app no longer serves them.
- **A clean first screen:** a one-line welcome, no top banner, no look picker, no rating card. "How Itinera is built" is under About in the footer.
- **Privacy between logins:** stars, picks, versions, chat threads and settings are kept per username and checked on every read. Your trips lives in each browser. A run opens only by its id, which can't be guessed (share links). A guest never sees Kamal's trips unless Kamal sends a link.

## Add the guest login (Kamal; you type the password yourself)

Run the steps one at a time and stop if one looks wrong. Only step 4 moves traffic, but read the note in step 2.

**Before you start.** Nothing live changes. Check which revision serves the main URL, and which one is the newest:

```
gcloud run services describe itinera --region us-west1 --format='value(status.traffic)'
gcloud run revisions list --service itinera --region us-west1 --limit 3
```

The newest revision must be DEMO-2 or later. Write down the revision that serves the main URL now; that's your rollback.

**Step 1. Choose a username**, such as `guest-openai` (lowercase letters, digits, `.`, `_`, `-`). Nothing live changes.

**Step 2. Add the guest's line to the secret.** The script asks for the password twice and hides it. Only the hash reaches Secret Manager.

```
node scripts/add-login.mjs --guest <(gcloud secrets versions access latest --secret itinera-logins --project itinera-514907) | gcloud secrets versions add itinera-logins --data-file=- --project itinera-514907
```

It must print `Done: N sign-in lines (guest-openai, a guest added).`, with N one more than before. **This can change what is live:** the service reads `itinera-logins:latest` when an instance starts, so a running revision can pick up the new lines the next time it starts an instance. A revision older than DEMO-1 ignores the guest line. Your line and the family lines are kept.

**Step 3. Make a new revision with no traffic.** Nothing on the main URL changes; only the `next` URL moves to the new revision.

```
gcloud run services update itinera --region us-west1 --update-secrets ITINERA_LOGINS=itinera-logins:latest --no-traffic --tag next
gcloud run revisions list --service itinera --region us-west1 --limit 1
```

Note the new revision's name. On the `next` URL, in a private window, sign in as the guest. Home should show "Or try a sample". Open the sample trip.

**Step 4. Send the main URL's traffic to it.** **THIS COMMAND CHANGES WHAT IS LIVE: everyone on the main URL gets this revision's code, not just the guest.** Put the name from step 3 in place of `REVISION`:

```
gcloud run services update-traffic itinera --region us-west1 --to-revisions REVISION=100
```

To undo it, run the same command with the revision you wrote down at the start. **That also changes what is live.**

**Step 5. Send the guest** the URL, the username and the password, ideally through different channels. If you'd rather not change the main URL, skip step 4 and send the `next` URL; the next deploy then replaces what the guest sees.

## Remove the guest afterwards

**Step 1. Check the lines that will stay.** Nothing changes. It prints usernames only, and the guest's must not be among them (change `guest-openai` to the name you used):

```
gcloud secrets versions access latest --secret itinera-logins --project itinera-514907 | grep -v '^guest-openai:' | cut -d: -f1
```

**Step 2. Write those lines back.** **This can change what is live** at the next instance start, as above. Only run it if step 1 printed your own name:

```
gcloud secrets versions access latest --secret itinera-logins --project itinera-514907 | grep -v '^guest-openai:' | gcloud secrets versions add itinera-logins --data-file=- --project itinera-514907
```

**Step 3. Make a new revision with no traffic** (the same commands as step 3 above).

**Step 4. Send traffic to it** (the same command as step 4 above). **THIS COMMAND CHANGES WHAT IS LIVE.** The guest is signed out at their next request, because the proxy checks that the name is still listed. A guest using the `next` URL is out after step 3.

**Step 5 (optional).** They're out without this. A new `itinera-session-key` version (decision #90) and steps 3 and 4 again sign out every device. **That signs out everyone, you included.**

The sample trips stay after the guest is removed. They're only shown to guests.

## Rebuild the sample trips (only if wanted)

`scripts/capture-samples.mjs` runs the made-up trip with real providers and the in-memory store, one step at a time (`read`, `search`, `version`, `cabin`, `discover`; each runs once, with its own hard caps; paid, so it needs Kamal's go-ahead). Then `node scripts/build-samples.mjs <state.json>` writes `data/demo/samples.json`. Neither script connects to a database or a cloud login. `tests/phase1/demo-2.test.ts` fails if the file holds a personal name, an email address or any run id other than the new samples'. An instance stores the samples once, when it starts; a run already stored is never overwritten.

The retired DEMO-1 samples (`5a3b1e00-0000-4000-8000-000000000001` to `…004`, in `runs/` and `run_results/`) were deleted from Firestore on 2026-12-11 at Kamal's request (8 documents; no step records were left).

## Provider terms: showing results to outside users (research only)

| Provider | What we use | What the terms and docs say | Small private demo? |
|---|---|---|---|
| **OpenStreetMap tiles** ([tile usage policy](https://operations.osmfoundation.org/policies/tiles/)) | Hotel map tiles from `tile.openstreetmap.org`, loaded by the browser | Clear attribution on the map is required ("© OpenStreetMap contributors"; DEMO-1 changed ours to this exact wording). Don't strip the Referer: our tile `<img>` sends `strict-origin-when-cross-origin`. Honour caching, and no bulk or offline downloads. Heavy use can be blocked without notice, there's no SLA, and commercial services may lose access at any time. | **Fine.** A handful of viewers is far below any heavy-use level. |
| **Ignav** ([FAQ](https://ignav.com/docs/faq), [terms](https://ignav.com/terms)) | Live flight fares, booking links | FAQ on commercial use: "Absolutely. Ignav is built for production use." Show prices as approximate and always link to a booking page that shows the current price. Results may be reused for up to 30 minutes. The full terms page wouldn't load its text for me. | **Probably fine.** We show fares with their age and link out to book. **Kamal:** the sample trips show Ignav fares from Nov 24, well past 30 minutes. They're labelled "Prices checked Nov 24" and are never presented as current. If you want to be strict, read ignav.com/terms or ask gus@ignav.com whether dated example fares are OK. |
| **LiteAPI (Nuitée)** ([docs](https://docs.liteapi.travel/docs/faq); `liteapi.travel/terms` now redirects to [nuitee.com/connect](https://nuitee.com/connect)) | Hotel rates and content (names, photos, reviews) on a production key, with no booking through LiteAPI | I couldn't reach the terms text. The model is commission on bookings, with no per-call fee. Hotel content and rates are usually licensed for selling those hotels, and we don't book (`ITINERA_ALLOW_UNLINKED_STAYS=true` shows "No booking link"). | **Flag for Kamal.** It's likely tolerated for a private demo, but a demo that never books isn't LiteAPI's intended use. Before going wider than one or two guests, ask LiteAPI or read the current terms on the dashboard. The sample trips also keep LiteAPI rates and photos from Nov 24. |
| **Travelpayouts / Aviasales Data API** ([Data API](https://support.travelpayouts.com/hc/en-us/articles/203956163), [requirements](https://support.travelpayouts.com/hc/en-us/articles/203956083-Requirements-for-Aviasales-data-API-access), [affiliate terms](https://support.travelpayouts.com/hc/en-us/articles/360004162111)) | Cached month fares (Discover, nearby dates), labelled "about … cached" | These are cached prices (kept 7 days) for affiliate partners. Docs suggest using them for static pages, and the Data API is used under the partner agreement. The requirements page returned 403 to me. | **Probably fine** for a private demo; the fares are labelled as cached. **Kamal:** the affiliate terms expect affiliate (Aviasales) links when traffic is sent. We don't send booking traffic from these fares today. |

**Decisions for Kamal:** (1) Is a private demo OK with LiteAPI's terms, given we show rates but don't book? Ask LiteAPI before sharing beyond one or two people. (2) Optional: confirm with Ignav that dated example fares in the sample trips are fine. Nothing here needs code changes.
