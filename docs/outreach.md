# Reaching out to OpenAI's head of travel

_Owner: PL. Written 2026-12-05. Kamal sends everything himself; nothing here is sent or published by an agent._

## 1. Before you send (in order)

| # | Step | Who | State |
|---|------|-----|-------|
| 1 | Demo fixes from guest review 5 (hotel Book links, the sample's own sentence, the 4:30 am checkout, the flight card overlap, tap-to-ask chips) land on the `next` URL | engineer (DEMO-4) | done (rev 00249) |
| 2 | Kamal walks the demo path below on `next`, says "release" | Kamal | done |
| 3 | PL promotes it to the main URL and records it | PL | done (2026-12-05) |
| 4 | Kamal creates the guest login (`guest-openai`), types the password himself: docs/demo.md § Add the guest login, steps 2–3 | Kamal | done (rev 00252 live, 2026-12-06) |
| 5 | Kamal signs in as the guest in a private window and opens both samples | Kamal | done |
| 6 | LiteAPI: confirm the terms allow an outside viewer to see rates | Kamal (email) | open |
| 7 | Yes/no on deleting the 8 old DEMO-1 sample documents | Kamal | open |
| 8 | Optional: a 90-second screen recording of the path below, in case the link isn't opened | Kamal | open |
| 9 | This week's build (one trip model for any shape, airport fallbacks, AI-chosen popups) lands on `next`; Kamal tests it and opens both samples as the guest in a private window; PL promotes it | worker / Kamal / PL | building |

## 2. The 2-minute demo path (what the guest should see)

1. **Home → "Lisbon + Porto in late April" sample.** It opens instantly (no search). Point out: the traveler's own sentence and what the AI read from it.
2. **Side by side.** Three versions of one trip (two date weeks, premium economy out), compared on one board, each with its price date. Close it with ×.
3. **The Lisbon hotel step.** Tabs: Recommended, Best value, Starred. Star a hotel.
4. **See your plan.** Flights at the top, your picks first, the total, day by day.
5. **Book.** Airline and hotel links; Itinera never takes the booking or a commission.
6. **Chat:** "why this hotel?" then "compare with Barcelona" (the proposal shows, with a Yes button; a guest's search is capped).
7. **Home → "Somewhere warm in February".** The advisor from a feeling: ideas with cached fares, each one opens the normal flow.
8. **About → How Itinera is built.** One page for the curious engineer.

## 3. The message (draft for Kamal to edit)

**Subject:** A traveler-side trip planner built on agents: 2 minutes to try

Hi [first name],

I'm Kamal Darchini. Over the last few weeks I built Itinera, a travel planner where the AI acts for the traveler: it reads a trip the way a person describes it ("late Feb or early March, walkable, not too many layovers with the kids"), searches real flights and hotels, and lays out a few complete plans you can compare side by side.

A few choices I think matter for travel in an assistant:
- **The AI interprets and code checks facts.** Claude reads what the traveler means and sets every threshold from their words. Prices, availability and times come only from providers, and any number the AI says is checked against them before it's shown.
- **Any trip shape.** One model for every trip: one city, several stops, one-way, open-jaw, flights only or hotels only. If a place has no airport, or its small airport has no flights, the AI suggests the best nearby one and asks.
- **Compare first.** Every "what if" (another week, another city, premium economy) becomes a version on one board, not a new search that loses the last one.
- **Traveler-side.** No commissions, no ranking for a partner. Your picks and preferences are yours and come with you to the next trip.

It runs on Cloud Run with real flight and hotel APIs. I built it with a small team of AI agents that I directed as product lead. It has two sample trips that open instantly:

[link] · username: guest-openai · password sent separately

I'd love 20 minutes to hear how you think about travel in ChatGPT, and where something like this fits.

Kamal
[LinkedIn] · [email]

_Notes for Kamal: send the password by a different channel. Fill in the bracketed parts. If you'd rather not name the model, change "Claude" to "the model"; leaving it in is more honest._

## 4. Likely questions and short answers

- **Which model?** Claude Haiku for every reading and chat turn, with cached prompts (about $0.002 per chat turn); a stronger model once per new place for airports and ride times.
- **Who decides what the page asks?** The AI. Each question carries whether it's big enough for a popup or just a line in the chat; one generic popup draws any of them. Code keeps hard rules only for security, cost caps and provider facts.
- **Where does the data come from?** Ignav (flights), LiteAPI (hotels and rates), Travelpayouts (cached fares for ideas).
- **How do you stop made-up prices?** The chat reply is a tool with declared fields; code checks each claimed action against what actually ran, and checks money, times, durations and ratings against the providers' data before showing them.
- **How much did it cost to build and run?** Caps in code: $2/day, $50/month on Anthropic, 100 searches/day.
- **Can I book?** Through the airline's and hotel's own links. No payments in Itinera.

## 5. Before a public beta (free)

Not needed for this one guest; needed before anyone can sign up.
1. Sign-up and per-user caps for strangers (today: hand-made logins only).
2. Provider terms for public display (LiteAPI, Ignav, Travelpayouts).
3. Privacy page and terms; a way to delete your data.
4. Cost alarms (budget alert on the cloud project) and the kill switch tested.
5. Abuse limits per IP; bot protection on sign-up.
6. Error tracking with alerts (today: `[client-error]` in the logs only).
7. A short onboarding line and a feedback button.
8. Load check: 10 searches at once without running out of memory.
