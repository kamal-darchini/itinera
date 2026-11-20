# Proposal: multi-city trips

_Owner: PM · 2026-11-19 · Status: **approved by Kamal, 2 cities first (decision #52)**. Phase 1 (backend) is spec `plan-a-trip.md` §2.9, R46–R52, Loop 7; later slices are in `backlog.md` (L8-MC, L9-MC, L10-MC). Kamal's rule: when the text doesn't say how to travel between the cities, Itinera asks (R47)._

## Summary
- **What:** one trip that visits 2–3 cities in order, for example "Seattle → Lisbon 4 nights → Porto 3 nights → home". Each city gets its own stay. The flights are one-way legs: out, between the cities, and home.
- **Why:** Kamal asked for it. Today "Lisbon and Rome" gets "not supported yet" (PM-1). It's the most common trip shape we refuse.
- **Smallest version:** 2–3 cities, flights only (no trains), one stay per city, nights per city from the text or asked, the same checks per leg and per stay, and the same plan types built per part.
- **Cost:** each search does more provider calls. 2 cities = 3 one-way flight searches + 2 stay searches, instead of 1 + 1 or 2. The caps stay as they are. Ignav's ≤ 200 calls/day then covers about 65 multi-city searches. Needs Kamal's OK (decision #35).
- **Size:** L, about 2–3 Engineer loops (intake and brief, search and curation, UI), plus a Designer pass.
- **Kamal decides:** (1) go or not; (2) max 2 or 3 cities; (3) whether trains between nearby cities matter (they would need a new source; I recommend not now).

## Scope (if approved)
1. **Intake:** read an ordered city list with nights each ("4 nights in Lisbon, then 3 in Porto"). A missing split is one question. Each city is `read` / `inferred`, as today. Limits: 2–3 cities, 2–21 nights in total, 1–6 travelers.
2. **Brief:** one row per city (dates, nights, anchor, stay wishes). Flight wishes apply to every leg.
3. **Search:** one Ignav one-way search per leg. LiteAPI per city, with the stay window from that leg's landing date to the next leg's departure date (AC32 per city).
4. **Curation:** F1–F5 per leg and S1–S5 per stay. Lowest price = the cheapest good part for each leg and each stay, if the legs fit together (each leg departs after the last one lands, with a minimum gap and on the same day plan as the stays). Alternatives change one part for one reason, as today (decision #8). Fastest picks the faster leg set. Best located and More comfort pick per city, with one alternative column per plan type, not per city.
5. **Presentation:** the comparison gets one Flight row per leg and one Stay row per city. Booking stays separate per part (R13): it becomes 3–5 links, in order.
6. **No-plan / R8:** names the leg or city that blocks. Relaxations apply to that leg or city only.

## Out of scope
Open-jaw round-trip fares (cheaper sometimes, but a different search). Trains, buses and ferries between cities. More than 3 cities. Different travelers per leg. Packages (decision #21).

## Risks and open points (Engineer to check)
- Whether Ignav has a multi-city endpoint or only one-way searches. One-way fares on long-haul routes can cost more than a round trip. The plan must say so, and must not compare against a round trip we didn't search.
- Combining legs can blow up (N³ for 3 legs). Rule: per-leg shortlists of ≤ 10, then combine.
- Time per search goes up (more calls). The p50 target of ≤ 60 s may need parallel calls.

## Handoff
- Status: needs-decision
- Produced: `docs/specs/multi-city-proposal.md`
- Decisions I made: smallest version = 2–3 cities by air, one stay each, the same rules per part; not scheduled.
- Decisions I need: Kamal: go / no-go, 2 or 3 cities, trains now or later (recommend: go after Loops 4–5, 2 cities first, no trains).
- Next: PL takes it to Kamal in the next 3-iteration report.
