# Itinera v0 platform architecture

_Owner: Software Engineer. Status: approved at gate #1 (decisions #18–#27); revised 2026-11-15 (Kamal's feedback: summary first, shorter, Google Cloud; per-item links §3.5). Provider and pricing facts checked on the web 2026-11-14/15; links inline._

## Summary

- **What we're building:** a Next.js web app. The traveler types a trip, and an LLM turns it into an editable brief. Code searches flights and stays in parallel, applies the PM's 5 flight checks, 5 stay checks and traveler toggles, and picks ≤ 3 plans (Cheapest good, Fastest, Best located). LLM agents write and critique the itinerary. Progress streams live, every step is saved for "How we picked", and booking is a link to the provider. No payments.
- **Flights:** **Travelpayouts Aviasales Data API** (free, self-serve, *cached* fares shown with their age). **Ignav** adds a live check on the ≤ 3 shortlisted flights ($2 per 1,000 calls), if it confirms its data source in writing. The fallback is Travelpayouts only.
- **Stays:** **LiteAPI (Nuitée)**, with a free sandbox now; production once Nuitée confirms it, not us, takes payment. Stay22 fallback parked while affiliate links are off. **No packages:** a plan is a flight + a stay, each booked separately.
- **Links per option (§3.5):** each flight and stay row links to the page of the source that priced it. Ignav: the airline/OTA page, often with the flight preselected. LiteAPI: the hotel's page on our white-label booking site. Travelpayouts: pre-filled search results only. No "Compare on" links (D9).
- **Why so constrained:** Amadeus self-service, Kiwi Tequila, Hotellook and Booking.com's small-affiliate access all closed or became gated in 2024–26.
- **Hosting (Google Cloud, us-west1):** Cloud Run (Next.js app + API), Firestore (runs, traces, cache), Secret Manager (keys), Cloud Logging/Monitoring, reCAPTCHA + rate limits. LLM: Claude Haiku 5.5.
- **Cost:** about **$0.011 per search** typical (low $0.003, high $0.07). About **$30/month at 100 searches/day** (low $10, high $200). Google Cloud itself stays near $0 within free tiers.
- **Decided at gate #1 (§7, decisions #18–#27):** artifact prototype, then Google Cloud · Travelpayouts + Ignav · LiteAPI · no packages · affiliate links off · Haiku, $50/month cap · Kamal is the only user (no public limits or employer check yet) · no "Compare on" links.
- **Product facts this changes in `ORCHESTRATION.md`:** no RL hooks (#3); Phase 1 leaves the artifact platform (it can't call providers); prices carry source, type (`live_quote` / `cached` / `estimate`) and age instead of "model estimates".

## 1. How it works

```mermaid
flowchart LR
  UI["Browser: Next.js UI<br/>describe → brief → progress → ≤3 plans → itinerary → How we picked"]
  subgraph GCP["Google Cloud project (us-west1)"]
    RUN["Cloud Run service: Next.js app + API routes<br/>POST /trips · GET /trips/:id/events (SSE) · GET /go/:offerId"]
    ORCH["Orchestrator (plain TypeScript)<br/>step graph, timeouts, retries, spend caps"]
    INTAKE["Intake agent (LLM)"]
    ADP["Search adapters (code, parallel)<br/>flights · stays"]
    CUR["Normalize → checks → plan picker (code)<br/>rules from good-criteria.yaml"]
    PLAN["Planner agent (LLM)"]
    CRIT["Critic: code checks + LLM review"]
    FS[("Firestore<br/>runs · steps · plans · clicks · cache (TTL)")]
    SM["Secret Manager<br/>API keys"]
    OBS["Cloud Logging + Monitoring<br/>Error Reporting, budget alerts"]
  end
  REC["reCAPTCHA"]
  EXT["Travelpayouts · Ignav · LiteAPI"]
  LLM["Anthropic API (Claude)"]

  UI <--> RUN --> ORCH
  UI -. token .-> REC
  RUN -. verify .-> REC
  ORCH --> INTAKE --> LLM
  ORCH --> ADP --> EXT
  ADP <-.-> FS
  ADP --> CUR --> PLAN --> CRIT
  PLAN & CRIT --> LLM
  ORCH -- step events --> FS
  SM -. at startup .-> RUN
  RUN -.-> OBS
```

```mermaid
sequenceDiagram
  autonumber
  actor T as Traveler
  participant UI as Web app
  participant API as Cloud Run API
  participant O as Orchestrator
  participant L as Claude
  participant S as Adapters
  participant DB as Firestore

  T->>UI: types trip
  UI->>API: POST /trips {text, recaptchaToken}
  API->>API: verify reCAPTCHA, per-IP limit, monthly spend cap
  API->>O: start run
  O->>L: Intake: text → TripBrief (structured output)
  L-->>O: JSON → validated; ≤1 retry
  O->>DB: step "intake"
  API-->>UI: brief (read / inferred / default) + ≤3 one-tap questions
  T->>UI: confirm or edit
  UI->>API: POST /trips/:id/search, then GET /events (SSE)
  par flights (15 s cap)
    O->>S: Travelpayouts cached fares (cache first)
    S-->>UI: "142 flights checked"
  and stays (15 s cap)
    O->>S: LiteAPI rates (cache first)
    S-->>UI: "61 stays checked" or "LiteAPI failed"
  end
  O->>O: normalize, checks F1–F5 / S1–S5 + toggles, pick plans (code)
  O->>S: Ignav live check on ≤3 shortlisted flights
  O->>O: price changed? re-pick once, keep old → new
  O-->>UI: event: plans (numbers) shown now
  O->>L: Planner: itinerary + "why this one", citing offer IDs
  O->>O: code checks (numbers match offers, labels, banned words)
  O->>L: Critic review; ≤1 revise
  O-->>UI: event: text ready, done
  O->>DB: each step logged (ms, counts, tokens, cost)
  T->>UI: "Book on provider"
  UI->>API: GET /go/:offerId → log click → fetch link now if the provider requires it → 302
```

**Latency:** about 20–40 s typical for one city, 1–1.5 min for two; hard cap 240 s per run, the search route 270 s, Cloud Run's request timeout 300 s (round 5, 2026-11-22; it was 90 / 100 / 120 s). Plans (numbers) show before the LLM text; if an LLM step fails, plans still show with template text.

## 2. Agents and curation

The **orchestrator is code**, not an LLM: `intake → [flights ‖ stays] → checks/pick → live check → re-pick → planner → critic → (revise ≤ 1)`.

| Step | Who | Note |
|---|---|---|
| Intake | **LLM** (Haiku) | Text → `TripBrief` JSON; each field `read` / `inferred` / `default`; toggles inferred ("hate red-eyes" → No overnight flights). Code then checks limits and airport codes and settles city clashes ("Portland") |
| Search, normalize, bag estimates, checks, plan picking | **Code** | One `Offer` schema; spec AC6–AC17 are unit tests |
| Planner | **LLM** (Haiku) | Writes the itinerary and "why this one" and cites offer IDs; **code inserts every price, time and link** |
| Critic | **Code, then LLM** | Code: values match the offers, no plan fails a check, labels present, no banned words. LLM: plausibility checks |

**`config/good-criteria.yaml`** (owned by the PM; its hash is logged on every run). A check is `{id, applies_to, field, op, value}`; a toggle adds a check or overrides a threshold. No weights or scores (spec §3–4).
- `flight_checks`:
  - F1: ≤ 1 stop.
  - F2: journey ≤ 1.5 × the route's fastest.
  - F3: layover ≥ 60 min domestic, ≥ 90 min with immigration/customs or a terminal change, ≤ 5 h, same airport, one ticket.
  - F4: depart ≥ 06:00, land ≤ 23:59.
  - F5: fare known, plus the bag rules and the bag-fee table.
- `stay_checks`:
  - S1: ≤ 30 min to the anchor.
  - S2: ≥ 8.0/10 from ≥ 50 reviews.
  - S3: ≤ 2 adults per room.
  - S4: private bathroom.
  - S5: total includes taxes and fees.
- `toggles`: Nonstop only, No overnight flights, Walkable to X (≤ 15 min), Free cancellation only, and the rest of spec §3.3.
- `plans`:
  - Fastest must save ≥ 2 h.
  - Best located must be ≥ 10 min closer.
  - Each alternative ≤ 1.3 × Cheapest good and within budget.
  - Never pad to 3.
- `freshness`: "may have changed" after 60 min (flights) or 6 h (stays); drop `cached` offers past `expires_at`.

**Reliability:**
- Adapters run in parallel (`Promise.allSettled`); a failed source is named and the run continues.
- Timeouts: 15 s per adapter, 20 s per LLM call, 240 s per run (round 5). A longer limit adds no call: every provider call is bounded by count (one retry inside 2× its timeout), never polled.
- At most one retry, on timeout or 5xx only; never on a 429.
- LLM JSON is checked by schema + Zod, with one retry, then template text.
- Booking links are fetched only on click.
- Cache TTL follows each provider's rule (Ignav ≤ 30 min, Travelpayouts until `expires_at`, Stay22 never stored).

**Trace:** the same step events feed the live progress stream and Firestore:
- `runs`: brief, config hash, ms, tokens, cost, rating.
- `runs/{id}/steps`: counts dropped per check, model, tokens, cost.
- `plans`, `clicks`.
- `cache`: Firestore TTL deletes expired entries.

Raw provider payloads are kept only where the terms allow, for 30 days at most.

## 3. Data sources

**Market in brief:**
- Amadeus switched off its self-service APIs and keys on July 17, 2026 ([PhocusWire](https://www.phocuswire.com/amadeus-shut-down-self-service-apis-portal-developers)).
- Kiwi's Tequila is invite-only ([Kiwi.com](https://media.kiwi.com/articles-and-interviews/better-for-business-kiwi-com-takes-a-new-approach-to-partnerships/)).
- Hotellook closed on Oct 20, 2025 ([Travelpayouts](https://support.travelpayouts.com/hc/en-us/articles/29534131568530-FAQ-on-the-closure-of-Hotellook)).
- Booking.com's API needs a managed-affiliate contract ([Booking.com](https://developers.booking.com/demand/docs/getting-started/prerequisites)) after it cut thousands of small affiliates in 2025 ([Skift](https://skift.com/2025/05/30/why-booking-com-cut-thousands-of-affiliate-partners-and-what-comes-next/)).

No source today is self-serve, terms-safe, live and free all at once.

### 3.1 Flights: top picks

| | **1. Travelpayouts Aviasales Data API** | **2. Ignav** (live check on the shortlist) |
|---|---|---|
| Why | Legitimate, free, broad. **Cached** fares from Aviasales users' searches, kept up to 7 days (some endpoints 48 h) ([docs](https://support.travelpayouts.com/hc/en-us/articles/203956163)). Label `cached`; no bag fees | Live fare search, cheapest dates, direct airline/OTA booking URLs ([docs](https://ignav.com/docs/serpapi-alternative)) |
| Access | Sign up, get a token, no restrictions ([requirements](https://support.travelpayouts.com/hc/en-us/articles/203956083-Requirements-for-Aviasales-data-API-access)) | Self-serve key ([FAQ](https://ignav.com/docs/faq)) |
| Cost | Free (affiliate model) | 1,000 free requests once, then $2 per 1,000 successful requests ([FAQ](https://ignav.com/docs/faq)) |
| Limits | Per endpoint, e.g. 10 requests/s; defaults to RUB and the `ru` market, so set both | No per-account rate limit; results reusable for up to 30 min |
| Hand-off | Aviasales results link or partner deep link | Booking-link endpoint, called on click |
| Risk | Prices can be stale, so show their age | **Doesn't disclose its data source or legal entity.** Get a written answer before Phase 1a; drop it if it scrapes against a site's terms |

**The rest, and why they lost:**

| Source | Why not v0 |
|---|---|
| Duffel | Best legitimate live data, and self-serve ([pricing](https://duffel.com/pricing)), but **Itinera becomes merchant of record** ([Duffel](https://help.duffel.com/hc/en-gb/articles/10092979055378-Who-will-be-the-merchant-of-record-on-my-customer-s-card-statement)). Search-only use pays $0.005 per excess search ([Duffel](https://help.duffel.com/hc/en-gb/articles/4412912264466-What-is-Excess-Search)). Only if D2 flips |
| SerpApi Google Flights | Scrapes Google. Google sued; a ruling is pending and Google may refile by Nov 30, 2026 ([SE Roundtable](https://seroundtable.com/google-loses-again-against-serpapi-42508.html)). OK for private prototyping only |
| Aviasales live search | Needs ≥ 50k monthly active users ([docs](https://support.travelpayouts.com/hc/en-us/articles/30565016140434)). Later |
| Skyscanner | Commercial agreement only ([Skyscanner](https://skyscannerpartnersupport.zendesk.com/hc/en-us/articles/4687312848797-Which-services-can-I-access-and-what-are-the-rate-limits)) |
| KAYAK | Application and approval ([KAYAK](https://affiliates.kayak.com/apis)); Booking Holdings brand. Apply, but don't plan on it |
| Amadeus, Kiwi | Closed or invite-only (above) |

### 3.2 Stays: top picks

| | **1. LiteAPI (Nuitée)** | **2. Stay22** (fallback, **parked**: its links always carry an affiliate ID, D5) |
|---|---|---|
| Why | The only self-serve hotel *rates* API left: rates, content, booking, white-label checkout ([Nuitée](https://nuitee.com/connect)) | "Allez" redirect links to Booking.com, Expedia, Hotels.com, Vrbo, Agoda and Trip.com ([docs](https://dev.stay22.com/llms-full.txt)) |
| Access | Free sandbox key on signup ([Nuitée](https://nuitee.com/blog/effortlessly-test-travel-api-integrations-with-liteapis-sandbox-key)); production terms not published | Free account; **the price API has a waitlist** |
| Cost | Markup/commission model; no published fee | Free; commission on bookings |
| Limits | To confirm in the sandbox: fees, review counts, bathroom type (spec Q2), cache rules | 150 requests/min if the API opens; no storing listings |
| Risk | Must confirm **Nuitée is merchant of record**, not us | No prices, so plans would run on `estimate`s; most destinations are Expedia or Booking brands (§5) |

**The rest, and why they lost:**

| Source | Why not v0 |
|---|---|
| Booking.com Demand API | Managed-affiliate contract only (above) |
| Expedia Rapid / XAP | Partner approval and certification ([Supergood](https://supergood.ai/api-report-card/expedia-affiliate-network), third-party); **Expedia-owned (§5)** |
| Hotelbeds | Free evaluation key at 50 requests/day; going live needs certification and a resale contract ([AltexSoft](https://www.altexsoft.com/blog/hotelbeds-api-integration/)); we'd be the seller |
| Duffel Stays | Request access; we'd be merchant of record ([Duffel](https://duffel.com/docs/guides/getting-started-with-stays)) |
| SerpApi Google Hotels | Same Google scraping risk ([docs](https://serpapi.com/google-hotels-api)) |
| Hotellook | Closed (above) |

### 3.3 Packages
None in v0 (D4). A plan is one flight + one stay, each booked separately with its provider; no package concept or wording.

### 3.4 Recommended mix and gaps

| | v0 | Fallback | Later |
|---|---|---|---|
| Flights | Travelpayouts (cached) + Ignav live check | Travelpayouts only | Aviasales live search, KAYAK, Duffel if D2 flips |
| Stays | LiteAPI | Itinera `estimate` prices + pre-filled searches (Stay22 parked, D5) | Booking.com via an affiliate network, if D5 changes |

**Gaps:**
- Cached fares have no bag fees, which the spec now handles with estimates (F5, decision #12).
- No on-time data, so reliability isn't scored.
- Stay-to-anchor time is computed in code as distance × a city factor, labeled `estimate`.

### 3.5 Links to each item (Kamal's requirement)

Each flight and stay in a plan gets its own row with a link. The rule: **the link goes to the source that priced the row**, so the traveler lands on the same offer at about the same price. No links to other sites (D9).

| Source | Link to the item's own page? | Account needed | Display / ToS rules |
|---|---|---|---|
| **Ignav** (live flights) | **Yes, mostly.** Each seller link has a `specificity`: `exact_flight` (flights preselected on the airline/OTA site) or `search_results` (user picks the flight) ([docs](https://ignav.com/docs/booking-links)) | Ignav key only; no affiliate account | Treat prices as approximate and use "from $X"; always link to a page where the user sees the current price ([FAQ](https://ignav.com/docs/faq)); URLs aren't stable, so fetch from a fresh search on click |
| **Travelpayouts Aviasales Data API** (cached flights) | **Pre-filled search only.** `link` opens Aviasales results for the route and dates, not the ticket ([docs](https://support.travelpayouts.com/hc/en-us/articles/203956163)) | Travelpayouts account (we have it for the token); partner marker via their deep-link form | No display rules in the docs; don't show expired prices. Live-search links (≥ 50k MAU tier) may be fetched only on click ([docs](https://support.travelpayouts.com/hc/en-us/articles/30565016140434)) |
| **LiteAPI** (stays) | **Yes, but on our white-label site** (Nuitée-hosted, Itinera-branded), not on Booking.com or Expedia. LiteAPI documents "Deeplinking to Whitelabel" ([docs](https://docs.liteapi.travel/docs/deeplinking-to-whitelabel)); I couldn't fetch the page, so confirm the URL format in the sandbox | LiteAPI account | Checkout happens there, so who takes payment must be confirmed (D3) |
| **Stay22 Allez** (stays, unpriced; parked, D5) | **Usually the hotel page.** Booking.com supports hotel IDs and deep links. For Booking.com, Expedia, Hotels.com and Agoda, a hotel-name match resolves to a "direct deep-link"; otherwise it falls back to an address search ([providers](https://dev.stay22.com/docs/allez/providers)). Takes dates, guests, lat/lng or a direct OTA link ([parameters](https://dev.stay22.com/docs/allez/parameters)) | Free Stay22 account (`aid`) | Attribution via `aid`; listings from their API can't be stored ([docs](https://dev.stay22.com/llms-full.txt)) |
| **Booking.com direct** | Yes. The affiliate deep-link builder targets a specific property or a search ([Track360](https://track360.io/blog/booking-com-affiliate-partner-program-operator-teardown-2026), third-party) | **Booking.com affiliate account**, now gated for small sites (§3) | Brand and price rules in the affiliate terms (not public) |
| **Expedia direct** | Yes. Creator links can target a single product page or search results ([Expedia Creator help](https://help.creator.expediagroup.com/hc/en-us/articles/12480156695191)) | **Expedia Creator account** (application review) | Program terms §7 and §11 (sign-in). **Employer conflict-of-interest check first (§5)** |

**Decided (D9, #26):** each row links only to the source that priced it: Ignav item pages for live-checked flights, Aviasales pre-filled searches for cached fares, LiteAPI white-label hotel pages for stays. No Booking.com or Expedia "Compare on" links. Booking.com or Expedia item pages would need their own (gated or employer-conflicted) affiliate accounts and are out of v0.

**Offer link fields** (added to the `Offer` schema):
- `item_url`
- `link_type`: `item_page` | `prefilled_search` | `none`
- `link_host`: e.g. `aa.com`, `aviasales.com`
- `link_fetch`: `on_click` | `stored`
- `link_expires_at`
- `affiliate`: always false in v0 (D5)

`/go/:offerId` fetches on-click links fresh and logs the click.

**Note for the PM and Designer:** "every option in a table row" should mean the flight and the stay of each of the ≤ 3 plans, each as a row with its link. Showing all searched options in a table would break decision #6 and spec R7 ("never a results list or offer table"). Kamal should confirm which he means.

## 4. Hosting on Google Cloud, and cost

| Need | Choice | Why | Price checked |
|---|---|---|---|
| Web app + API | **Cloud Run** (Next.js container), us-west1, min 0 instances, 1 vCPU / 512 MiB, timeout 300 s (round 5) | One container; SSE works; scales to zero | Free each month: 180k vCPU-s, 360k GiB-s, 2M requests; then $0.000024 per vCPU-s ([Cloud Run](https://cloud.google.com/run/pricing)) |
| Runs, traces, cache | **Firestore** (default database) | About 20 writes/run fits the free tier; TTL gives a free cache. Cloud SQL costs $8+/month at minimum ([Bytebase](https://www.bytebase.com/dbcost/cloudsql/instance/db-f1-micro/)) and Memorystore more | Free: 1 GiB, 50k reads + 20k writes per day; then $0.09 per 100k writes; TTL deletes $0.01 per 100k ([Firestore](https://cloud.google.com/firestore/pricing)) |
| Secrets | **Secret Manager**, read at startup | No keys in the repo or image | 6 versions + 10k accesses free, then about $0.06/version/month ([Secret Manager](https://cloud.google.com/secret-manager/pricing)) |
| Logs, metrics | **Cloud Logging, Monitoring, Error Reporting**; $50 budget alert | Built in | 50 GiB logs/project/month free ([Observability](https://cloud.google.com/monitoring/pricing)) |
| Abuse | **reCAPTCHA** + per-IP and global limits (Firestore counters) | Free at our volume. Cloud Armor needs a load balancer, about $18/mo ([LB](https://cloud.google.com/load-balancing/pricing)) + $5/policy ([Armor](https://cloud.google.com/armor/pricing)): add only if attacked | 10k assessments/month free ([reCAPTCHA](https://docs.cloud.google.com/recaptcha/docs/billing-information)) |
| Build, deploy | Cloud Build → Artifact Registry → Cloud Run | Standard | Under $1/month (not verified) |
| LLM | **Claude Haiku 5.5** for all agents; Sonnet 5.5 only if critic scores show a gap | Cheap structured JSON | Per million tokens: Haiku $0.10 in / $0.50 out, Sonnet $2 / $10 ([Claude pricing](https://platform.claude.com/en/docs/about-claude/pricing)) |

**Cost of one search.** Assumptions: the system prompts are counted at full price (caching would cut input cost further); the critic asks for a revision on 30% of runs; Ignav has used up its one-time free 1,000; Travelpayouts is free; LiteAPI per-search cost is $0 (commission model, to confirm).

| Item | Tokens in / out (typical) | Price | Typical |
|---|---|---|---|
| Intake (Haiku) | 1,500 / 400 | $0.10 / $0.50 per M | $0.0004 |
| Planner (Haiku) | 6,000 / 1,500 | same | $0.0014 |
| Critic LLM (Haiku) | 5,000 / 600 | same | $0.0008 |
| Revise (Haiku, 30% of runs) | 7,000 / 1,500 | same | $0.0004 |
| **LLM subtotal** | | | **$0.003** |
| Ignav live checks | 3 calls (booking links on click) | $0.002/call | $0.006 |
| Travelpayouts, LiteAPI | about 4 + 2 calls | $0 | $0 |
| Cloud Run | about 65 vCPU-s, 33 GiB-s at list price (usually inside the free tier) | list | $0.0016 |
| Firestore, secrets, logs, reCAPTCHA | about 20 writes, 20 reads | inside free tiers | about $0 |
| **Total per search** | | | **about $0.011** |

**Low, about $0.003:** Haiku, no revise, cache hit (no Ignav), compute inside free tiers. **High, about $0.07:** Sonnet planner and critic plus a revise (about $0.052), 6 Ignav calls after a refine ($0.012), compute at list price.

**Per month at 100 searches/day (3,000 searches):**

| | Low | Typical | High |
|---|---|---|---|
| LLM | $8 | $9 | $156 |
| Ignav | $0 (cache, free 1k) | $18 | $36 |
| Cloud Run, Firestore, Secret Manager, Logging, reCAPTCHA, Build | $0 | about $1 | about $6 (Cloud Run at list price) |
| Domain | $1–2 | $1–2 | $1–2 |
| **Total** | **about $10** | **about $30** | **about $200** |

**Accounts and keys Kamal must create:**
- A Google Cloud project with billing and a budget alert.
- An Anthropic API key with a spend limit.
- Travelpayouts (token).
- Ignav.
- LiteAPI.
- A domain, mapped through a Cloud Run domain mapping or Firebase Hosting.

All keys go in Secret Manager.

## 5. Conflict-of-interest note
Kamal works at Expedia Group, and this design assumes no Expedia internal access.
- **Expedia-owned:** Expedia Rapid and XAP, Hotels.com and Vrbo. Stay22 links route to these.
- **Direct competitors:** Booking Holdings (Booking.com, KAYAK, Agoda), Trip.com Group (Skyscanner), Kiwi.com, Aviasales and Google's travel products.
- **Itinera itself** is a consumer travel-search product, and affiliate links would earn revenue in the same market.

While Kamal is the only user no employer check is needed (D8); it must happen before anyone else gets access.

## 6. Phasing

| Phase | What | Needs |
|---|---|---|
| **0: prototype** (about 1 week) | On the **current Claude artifact**: real intake, planner and critic via `sample`; fixture offers labeled "Sample data, not real prices"; the curation engine and `good-criteria.yaml`; ≤ 3 plans, itinerary, trace view; unit tests for the spec ACs | Nothing new |
| **1a: private backend** (about 2 weeks) | Cloud Run app, orchestrator, SSE, Firestore trace and cache; adapters for Travelpayouts, Ignav and the LiteAPI sandbox, with contract tests on recorded responses; access limited to invited users (Identity-Aware Proxy (IAP) or a shared password) | Kamal's accounts and keys; answers from Ignav and Nuitée |
| **1b: wider access (not planned yet)** | reCAPTCHA, limits, spend caps, privacy and "prices not guaranteed" pages | Employer check (D8) and public limits (D7) before anyone else gets access; Kamal's go-ahead |
| **Later** | More providers as access opens; saved trips and alerts; the RL layer (if #3 is reopened) | Approvals |

**Buildable before any provider approves us:** everything except the live adapters. That covers the schemas, fixtures, checks and plan picker, orchestrator, streaming, trace, UI and all ACs. Adapters sit behind one `SearchAdapter` interface, so moving from fixtures to a live provider is a one-file change.

## 7. Decisions (made by Kamal at gate #1, 2026-11-15)

| # | Decision | Log |
|---|---|---|
| D1 | Phase 0: clickable prototype on a published page with sample data; Phase 1: real search on Google Cloud (Cloud Run, Firestore, Secret Manager) | #18 |
| D2 | Flights: Travelpayouts cached fares + Ignav live check on the shortlist (Ignav confirms its data source in writing first); no payments | #19 |
| D3 | Stays: LiteAPI; Stay22 fallback parked while affiliate links are off | #20 |
| D4 | No packages: a plan is a flight + a stay, each booked separately; no package concept or wording | #21 |
| D5 | Affiliate links off | #22 |
| D6 | Claude Haiku for all in-product agents, $50/month hard cap | #23 |
| D7 | Kamal is the only user; public limits (reCAPTCHA, per-IP caps) designed later | #24 |
| D8 | Employer check not needed while Kamal is the only user; revisit before anyone else gets access | #25 |
| D9 | No "Compare on" links; each row links only to the source that priced it | #26 |

**Risks:**
- **Shrinking provider access:** one adapter interface, two sources per type.
- **Stale prices:** age on every price, re-check at hand-off.
- **Invented facts:** the LLM never outputs numbers.
- **Opaque Ignav:** written answer required first.
- **Storage terms:** recorded in each adapter.
