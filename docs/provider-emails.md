# Provider emails for the invite beta (B3, decision #127)

Drafts for Kamal to send from his own email. Why ask at all, though Itinera is free: the providers' terms cover how their prices and hotel content may be shown publicly, paid or not. The risk is a revoked key, which stops Itinera. One short email each, a written yes in reply, filed here.

## 1. LiteAPI (Nuitée): the one that matters

**To:** LiteAPI support (from the dashboard's support/contact page)
**Subject:** Using LiteAPI rates in a free trip planner (invite beta)

Hi LiteAPI team,

I'm building Itinera, a free AI trip planner. A traveler describes a trip in plain words and gets a few complete plans, flights plus hotels, to compare. We use LiteAPI on a production key for hotel rates and content (names, photos, reviews) and show them with their price and the time they were checked.

Today travelers don't book through LiteAPI: they choose a hotel and book it on the hotel's or a booking site's page. We're about to open an invite-only beta (25, then about 100 people).

Two questions:
1. Is this use (search and compare, no booking through LiteAPI yet) fine under your terms for a small public beta?
2. If you'd rather we book through LiteAPI, what would we need to set up?

Happy to share a test login. Thanks,
[your name]

## 2. Ignav

**To:** gus@ignav.com
**Subject:** Itinera: Ignav fares in a free trip planner (invite beta)

Hi Gus,

Itinera is a free AI trip planner that uses Ignav for live fares and booking links. We show each fare's age, mark fares Ignav returns as unverified as "not confirmed by the airline", re-check the top fares with booking-links before recommending them, and always send travelers to the booking page to pay.

We're opening an invite-only beta (25, then about 100 people). Two quick checks:
1. Is that use fine under your terms?
2. Our two sample trips show dated example fares ("Prices checked Nov 24"), never as current. Is that OK, given the 30-minute reuse guideline?

We currently use up to about 200 calls a day; is there a higher tier if the beta grows?

Thanks,
[your name]

## Not emailing

- **Travelpayouts:** cached fares only, labelled as cached, with no booking traffic sent from them. Their terms expect affiliate links only when traffic is sent. Revisit if we add booking links from these fares.
- **OpenStreetMap tiles:** the attribution is on the map. Heavy public use may need a tile provider later (a small cost; it would be gated).
