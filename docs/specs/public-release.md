# Public release plan (PUBLIC-1)

_Owner: PL (pm skill). Written 2026-12-11 at rev 00272. Kamal: "put public release as a new priority". Nothing here is built or decided yet._

## Summary
- **Recommended shape: an invite beta behind a public front door.** Anyone can open the site, read what Itinera is and open the two sample trips (0 paid calls), then join a waitlist. Kamal lets people in by invite in small batches (25, then 100). Open sign-up comes only after a month of beta data on cost, abuse and provider OKs.
- **Why not open sign-up now:** every search costs money and the caps are global (100 searches/day, Anthropic $2/day), so 20 eager strangers could use up Kamal's day. LiteAPI hasn't said yes, and sign-in today is a secret file that needs a new revision for each person.
- **5 true blockers:** (B1) self-serve sign-in with invite codes; (B2) per-user caps, cost alarms and a tested kill switch; (B3) written OK from LiteAPI (and Ignav for outside users); (B4) privacy and terms pages plus "delete my data"; (B5) fare truth: the top plans' fares checked before they are called the plan.
- **Kamal decides:** the shape (invite beta, yes/no); the sign-in method and its Google account setup; beta caps and any budget raise; the domain and name; the legal text and the contact address; sending the LiteAPI and Ignav emails.
- **Rough size:** 3 L-ish weeks of worker time, but the gates (emails, accounts, legal text) set the calendar. Start the gates now.

## What "public" means here
| Option | What it is | Good | Bad |
|---|---|---|---|
| A. Open sign-up | Anyone signs in with Google and searches | Most reach; real usage fast | Cost and abuse unbounded within global caps; the first busy day hits the caps for everyone; provider terms unanswered |
| **B. Invite beta (recommended)** | Public landing + samples + waitlist; invite codes let people in, in batches | Cost bounded by people × per-user caps; real strangers' feedback; each batch is a checkpoint | Slower growth; Kamal sends invites (by hand at first) |
| C. More guest logins | Today's `guest-openai` model for more people | No new build | A secret-file line and a new revision per person; not public at all |

**Batches:** Beta 1 = 25 people × 3 searches a day (worst case 75 searches, inside the 100/day cap). Beta 2 = 100 people once Beta 1's real cost per active user is known. Open sign-up = a later decision.

## Must-haves, by group
Size: S ≈ a day, M ≈ 2–4 days, L ≈ a week. **Blocker** = no invite goes out without it. **Gate** = needs Kamal's decision, money or an account.

### 1. Trust and accuracy
- **B5 Fare truth on the top plans** (M, **blocker**, gate: ~$0.01 a search on Ignav). Re-check the fares of the plans we recommend (Ignav booking links, as the Book check page does) before the page calls them the plan; an unverified fare ranks after a verified one at the same price. *Why:* a stranger who sees $3,800 and pays $8,000 (Kamal's SEA→SIN case) won't come back, and will tell people.
- **The chat knows a fare is unconfirmed** (S). *Why:* today the chat can say "$7,648" with no caveat, while the page says "Not confirmed by the airline".
- **Flight-only round trip priced as two one-ways** (M). *Why:* it shows a price nobody can buy.
- **Plan total says what's in it** (S): flights for N people, hotel nights with taxes and fees (or "taxes not included"), what isn't included. *Why:* the total is the number people act on.
- **The eval safety gate is green** on the release (S, exists, #125): grounded numbers, no claimed actions.

### 2. Accounts and sign-in
- **B1 Self-serve sign-in with invite codes** (L, **blocker**, gate: account). Recommend Google sign-in (one button, no passwords to store, no email sender needed) through Firebase Authentication on the existing project; first sign-in asks for an invite code; codes are single-use, made by Kamal with a script. Kamal's and family's username logins keep working. *Why:* today each person is a secret-file line plus a new revision (#90). *Gate:* enabling Firebase Auth / an OAuth consent screen (free tier, but a new configured service and Google's app-verification page needing the privacy link).
- **Your trips saved to the account, not the browser** (M). *Why:* strangers switch devices; losing a trip on a new laptop reads as a bug.
- **Sign out, and "Delete my account"** (S; with group 6).

### 3. Cost control at public scale
- **B2 Per-user caps, alarms and the kill switch** (M, **blocker**, gate: the numbers). Generalise `lib/guest.ts` into a `beta` role (proposal: 3 searches, 40 chat messages, 1 version search, 5 discoveries, 2 cabin checks a day). Daily cost alarm to Kamal at 50% and 80% of each global cap (Anthropic $/day and $/month, searches, Ignav, LiteAPI). Rehearse the kill switch on `next` and write the one-line runbook. *Why:* a global cap protects money but not the other users; one heavy user should hit only their own wall.
- **Abuse** (S): invite codes stop bot sign-ups; per-user and per-IP request limits on the paid routes; a cap on chat message length; the sign-in tries limit already exists (#90).
- **Budget decision** (gate: money). At ~$0.01–0.03 Anthropic a search plus chat, Beta 1 fits in $2/day only if usage is light. Recommend: keep $2/day and $50/month for Beta 1, read the real cost per active user after a week, then decide.
- **A Google Cloud billing budget alert** (S, gate: billing setting, free).

### 4. Provider terms and attribution
- **B3 Written OKs** (S for us, **blocker**, gate: Kamal emails). LiteAPI/Nuitée: showing rates and content to outside users without booking (open since DEMO-1). Ignav: outside users, and sample fares older than their 30-minute reuse window. Without LiteAPI's OK there are no hotels, so there's no product.
- **Travelpayouts** (S, gate: decision): their terms expect affiliate links when traffic is sent. Recommend keeping cached fares as hints only (no booking traffic), as today, and saying so to them, so the no-commission promise holds.
- **OpenStreetMap tiles** (S now, M later): attribution is in place; the tile policy allows blocking commercial or heavy use. Fine for Beta 1; before open sign-up, move to a tile provider with a free tier (gate: account).
- **Attribution lines** (S): "Flights: Ignav · Hotels: LiteAPI · Map © OpenStreetMap contributors" in the footer and near each source, with each price's age (exists).
- **Share links and samples** (S): a shared run older than 30 minutes shows its age and offers "Check prices again" (exists); confirm it does for strangers.

### 5. Legal pages
- **B4a Privacy policy and terms of use** (M, **blocker**, gate: Kamal approves the text and the operator name and contact address; a lawyer's read is his call). Terms: Itinera never books or takes commission; prices come from providers and can change; the AI can be wrong, so check before paying; beta caps; acceptable use. Privacy: what's stored (group 6), the processors (Google Cloud, Anthropic, Ignav, LiteAPI, Travelpayouts), retention, deletion, contact. Linked from the footer, sign-in and the waitlist form.
- **No cookie banner** if we stay with essential cookies only (the session) and cookieless analytics (group 10). State it in the privacy page.

### 6. Data and privacy
- **B4b "Delete my data"** (M, **blocker**, with B4a): one action that deletes the account's chats, stars, picks, versions, prefs and runs, and the waitlist entry. *Why:* the privacy page has to be true.
- **Retention** (S): runs and chats of non-signed-in share links expire after N days (proposal: 90); waitlist emails deleted when invited or after 6 months.
- **Logs hold no traveler text** (S): audit Cloud Run log lines for trip sentences, emails and names (LLM log lines are already counts only).
- **Share links stay unguessable** (exists) and the page says "anyone with this link can see this trip".

### 7. Reliability and monitoring
- **Capacity** (S, gate: small cost): the service runs `--max-instances 1 --concurrency 10`; about 10 people searching at once would queue or fail. Raise to 3 instances for the beta (cost is per request; no min instances). Memory headroom per search was fixed in #119; re-check under 10 parallel fixture searches.
- **Alerts** (S, gate: free Monitoring setup): uptime check on /api/health; alert on 5xx rate, on provider-health failures, and on caps reached.
- **Observability** (M, the frameworks workstream step 4, #123): a trace per trip with cost and latency per stage, so a stranger's bad run can be found from their trip id.
- **A status line in the app** (S): when a provider is down, the page says so before a search, not after.

### 8. First-run experience and onboarding
- **Signed-out front door** (M, designer): one calm page: what Itinera is in one line, the no-commission promise, the two samples (open without sign-in, 0 paid calls), "Request an invite" (email only). *Why:* today a stranger sees only a sign-in box.
- **First signed-in visit** (S): one example sentence in the input, the daily limits said once in plain words, and the samples still there.
- **Every limit and failure state designed** (S/M): "You've used today's 3 searches. Your trips and the samples are still open; new searches return tomorrow"; provider down; timeout; no flights. *Why:* strangers meet these on day one.

### 9. Domain and brand
- **A domain** (S, gate: money ~$15–40/yr and the name). Check the "Itinera" name for clashes before buying; map it to Cloud Run (domain mapping is free; check it's offered in us-west1, else a load balancer at ~$18/month, which is Kamal's call).
- **Share card and favicon** (S): an Open Graph image and title so a shared link looks like a product.

### 10. Analytics
- **Cookieless funnel counts in our own logs** (S, no vendor, no new cost): landing → sample opened → invite requested → signed in → first search → plan picked → Book clicked, plus cost per active user. Log-based metrics in Cloud Logging. *Why:* to know whether Beta 1 works without tracking anyone. A vendor (e.g. Plausible, ~$9/month) only if Kamal wants a dashboard: gate.

## Order of work
1. **Now, in parallel (Kamal, no build):** the LiteAPI and Ignav emails; yes/no on the shape; the sign-in method; the name and domain; who the operator and contact are.
2. **Builds with no gate:** B2 per-user caps and alarms, the chat knowing unconfirmed fares, the log audit, the limit and failure states, attribution lines.
3. **Builds after Kamal's yes:** B5 fare truth (cost), B1 sign-in (account), B4 legal and deletion (text), the front door and waitlist, capacity.
4. **Beta 1 go/no-go:** the 5 blockers met, the eval safety gate green, a UX review of the signed-out path as a stranger (#98), the kill switch rehearsed. Kamal says "invite".

## Out of scope for Beta 1
Open sign-up, paid plans, email sending from the app (Kamal sends invites himself), mobile layouts (desktop first), booking inside Itinera, other languages, a marketing site beyond the front door.

## Acceptance (Beta 1 is ready when)
- Given a stranger on the main URL, when they open it signed out, then they see what Itinera is, can open both samples, and can leave an email; no paid call is made (logs show 0).
- Given an invite code, when a new person signs in with Google and enters it, then they get the `beta` limits; a used code is refused.
- Given a beta user at their daily search limit, when they start a search, then they see the limit state and no paid call is made; other users can still search.
- Given any global cap at 80%, then Kamal gets an alert within 15 minutes.
- Given a recommended plan, when its fare wasn't verified by the airline's booking page, then it isn't labelled the plan without "Not confirmed by the airline", and the chat says the same.
- Given "Delete my data", when confirmed, then the account's records are gone from Firestore (checked on a test account, not a real one).
- Privacy and terms pages are reachable from every page, and LiteAPI's written OK is on file in docs/demo.md.

## Open questions (with recommendations)
1. Invite beta or open sign-up? **Invite beta (B).**
2. Google sign-in or email magic link? **Google first** (no email sender, no passwords); magic link later if people ask.
3. Beta caps? **3 searches a day per person, the global caps unchanged** for Beta 1; revisit with a week of data.
4. Who is the operator on the legal pages? **Kamal decides** (his name, or a project name with a contact email).
5. Is LiteAPI's silence a no? **Treat it as a no** for strangers; hotels-only-from-another-source is a big change, so chase the email first.
