# Sharing Itinera with a guest (DEMO-1, decision #111)

## What a guest gets

- **Their own small daily caps** (per UTC day, on top of every global cap): 60 chat messages, 5 searches (a saved answer is free), 2 of them version searches, 10 discoveries, 4 cabin fare checks. The global caps still hold: Anthropic $2/day and $50/month, 100 searches/day, the provider caps. Kamal's and family logins keep today's limits.
- **Instant sample trips on Home** ("Or try a sample: Lisbon + Porto in late February · Somewhere warm in February · Prices checked Nov 22"). They open with no search and no paid call. The Lisbon + Porto trip has 4 versions: Feb 20–27, the week before, the week after, and premium economy. It also has a filled plan and 4 starred hotels. All prices are from real runs on 2026-11-21/22, and each version shows when it was checked.
- **A clean first screen:** a one-line welcome, no top banner, no look picker, no rating card. "How Itinera is built" is under About in the footer.
- **Privacy between logins:** stars, picks, versions, chat threads and settings are kept per username and checked on every read. Your trips lives in each browser. A run opens only by its id, which can't be guessed (share links). A guest never sees Kamal's trips unless Kamal sends a link.

## Add the guest login (Kamal; you type the password yourself)

Do this once DEMO-1's revision serves the URL you'll share. A revision older than DEMO-1 ignores a guest line, so the guest can't sign in there.

1. Choose a username, such as `guest-openai` (lowercase letters, digits, `.`, `_`, `-`). Add it as a guest. The script asks for the password twice and hides it. Only the hash reaches Secret Manager.

   ```
   node scripts/add-login.mjs --guest <(gcloud secrets versions access latest --secret itinera-logins --project itinera-514907) | gcloud secrets versions add itinera-logins --data-file=- --project itinera-514907
   ```

   It prints `Done: N sign-in lines (guest-openai, a guest added).` Your own line and the family lines are kept as they are.

2. Start a revision that reads the new secret, then send traffic to it. Traffic is pinned, so both commands are needed:

   ```
   gcloud run services update itinera --region us-west1 --update-secrets ITINERA_LOGINS=itinera-logins:latest
   gcloud run services update-traffic itinera --region us-west1 --to-revisions LATEST=100
   ```

   The first command copies the newest revision's image. Run it only after DEMO-1 (or later) is the newest revision; `gcloud run revisions list --service itinera --region us-west1 --limit 3` shows which one that is.

3. Check it in a private window: sign in as the guest. Home should show "Or try a sample". Open the sample trip.

4. Send the guest the URL, the username and the password, ideally through different channels.

## Remove the guest afterwards

1. Write the current lines back without the guest's line. Change `guest-openai` to the name you used:

   ```
   gcloud secrets versions access latest --secret itinera-logins --project itinera-514907 | grep -v '^guest-openai:' | gcloud secrets versions add itinera-logins --data-file=- --project itinera-514907
   ```

2. Run the same two commands as step 2 above. The guest is signed out at their next request, because the proxy checks that the name is still listed.

3. Optional: they're out without this step, but it also signs out every device. Add a new `itinera-session-key` version (decision #90), then run the same two commands.

The sample trips stay after the guest is removed. They're only shown to guests.

## Rebuild the sample trips (only if wanted)

`scripts/build-samples.mjs <firestore-copy.json> [ideas.json]` rebuilds `fixtures/demo/samples.json` from a read-only copy of recorded runs. The current file was built from runs `b730b67a` (Feb 20–27), `4b48b238` (Feb 13–20), `ba041f22` (Feb 27–Mar 6) and `d4deb906` (premium economy), plus one Discover answer captured locally on 2026-11-23 (two captures were run, about $0.003 together; the first had no fare source because of a script mistake). The four runs were read from production Firestore, read-only; they are Kamal's own searches. The script refuses personal words. An instance stores the samples once, when it starts; a run already stored is never overwritten.

## Provider terms: showing results to outside users (research only)

| Provider | What we use | What the terms and docs say | Small private demo? |
|---|---|---|---|
| **OpenStreetMap tiles** ([tile usage policy](https://operations.osmfoundation.org/policies/tiles/)) | Hotel map tiles from `tile.openstreetmap.org`, loaded by the browser | Clear attribution on the map is required ("© OpenStreetMap contributors"; DEMO-1 changed ours to this exact wording). Don't strip the Referer: our tile `<img>` sends `strict-origin-when-cross-origin`. Honour caching, and no bulk or offline downloads. Heavy use can be blocked without notice, there's no SLA, and commercial services may lose access at any time. | **Fine.** A handful of viewers is far below any heavy-use level. |
| **Ignav** ([FAQ](https://ignav.com/docs/faq), [terms](https://ignav.com/terms)) | Live flight fares, booking links | FAQ on commercial use: "Absolutely. Ignav is built for production use." Show prices as approximate and always link to a booking page that shows the current price. Results may be reused for up to 30 minutes. The full terms page wouldn't load its text for me. | **Probably fine.** We show fares with their age and link out to book. **Kamal:** the sample trips show Ignav fares from Nov 22, well past 30 minutes. They're labelled "Prices checked Nov 22" and are never presented as current. If you want to be strict, read ignav.com/terms or ask gus@ignav.com whether dated example fares are OK. |
| **LiteAPI (Nuitée)** ([docs](https://docs.liteapi.travel/docs/faq); `liteapi.travel/terms` now redirects to [nuitee.com/connect](https://nuitee.com/connect)) | Hotel rates and content (names, photos, reviews) on a production key, with no booking through LiteAPI | I couldn't reach the terms text. The model is commission on bookings, with no per-call fee. Hotel content and rates are usually licensed for selling those hotels, and we don't book (`ITINERA_ALLOW_UNLINKED_STAYS=true` shows "No booking link"). | **Flag for Kamal.** It's likely tolerated for a private demo, but a demo that never books isn't LiteAPI's intended use. Before going wider than one or two guests, ask LiteAPI or read the current terms on the dashboard. The sample trips also keep LiteAPI rates and photos from Nov 22. |
| **Travelpayouts / Aviasales Data API** ([Data API](https://support.travelpayouts.com/hc/en-us/articles/203956163), [requirements](https://support.travelpayouts.com/hc/en-us/articles/203956083-Requirements-for-Aviasales-data-API-access), [affiliate terms](https://support.travelpayouts.com/hc/en-us/articles/360004162111)) | Cached month fares (Discover, nearby dates), labelled "about … cached" | These are cached prices (kept 7 days) for affiliate partners. Docs suggest using them for static pages, and the Data API is used under the partner agreement. The requirements page returned 403 to me. | **Probably fine** for a private demo; the fares are labelled as cached. **Kamal:** the affiliate terms expect affiliate (Aviasales) links when traffic is sent. We don't send booking traffic from these fares today. |

**Decisions for Kamal:** (1) Is a private demo OK with LiteAPI's terms, given we show rates but don't book? Ask LiteAPI before sharing beyond one or two people. (2) Optional: confirm with Ignav that dated example fares in the sample trips are fine. Nothing here needs code changes.
