// Ignav: live fare search with full itineraries (decision #19: live check).
//
// Docs: https://ignav.com/docs/round-trip, /docs/response-format, /docs/booking-links
//   POST https://ignav.com/api/fares/round-trip    header X-Api-Key
//   POST https://ignav.com/api/fares/booking-links {ignav_id}
// Cost: $2 per 1,000 successful requests after 1,000 free (FAQ). Every call
// goes through the cost guard (per-day cap, kill switch).
//
// One call per search, used two ways:
//   - as the flight source (ITINERA_FLIGHT_SOURCE=ignav), or
//   - as the live check: it fills in the connecting flights and a current
//     price for the cached Travelpayouts fares it can match (by first flight
//     number and departure date).
//
// To confirm in the sandbox before go-live (marked VERIFY below):
//   - whether price.amount is for the whole party (assumed) or per adult;
//   - request field names for children's ages and currency;
//   - whether has_mixed_carriers means separate tickets (assumed: maybe, so F3 drops it);
//   - cabin_class request values (we send economy / premium_economy / business / first,
//     matching the response's "economy"); offers in another cabin are dropped.

import { fetchJson, fetchJsonRetry } from '../http.ts';
import { utcToLocal } from '../time.ts';
import { BudgetRefused } from './types.ts';
import type { FlightSource, LiveCheck, Brief, SourceContext, RawFlight, FlightLeg } from './types.ts';

const BASE = 'https://ignav.com/api/fares';

/**
 * Ignav's traveler types (docs/one-way): adults are 12+, `children` is a count
 * of ages 2–11, infants under 2 are counted apart. Our brief keeps children's
 * ages (0–17), so a 14-year-old is sent as an adult and a 1-year-old as an
 * infant with a seat (every traveler gets a seat in our plans).
 */
export function ignavTravelers(brief: Brief) {
  const ages: number[] = brief.travelers.children || [];
  return {
    adults: brief.travelers.adults + ages.filter((a) => a >= 12).length,
    children: ages.filter((a) => a >= 2 && a <= 11).length,
    infants_in_seat: ages.filter((a) => a < 2).length,
  };
}

/** The place code Ignav searches: the city's metro code when it has one (OSA = KIX + ITM + UKB), else its airport (PM-8). */
export const ignavCode = (city: any) => city.search_code || city.airport;

/**
 * PM-10 (found live, rev 00016): BOS→OSA with 2 adults + a 9-year-old sent as
 * `children: 1`, exactly as Ignav's docs describe, returned 1 itinerary; the
 * same search with 2 adults returned 19. Ignav's child-fare search is far
 * thinner than its adult search, and its docs give no other way to send a
 * child. So every traveler with a seat is searched as an adult. The price is
 * then an adult fare for each child: never lower than the real one, and the
 * plan says so ("Child priced at the adult fare…", planWarnings). Infants on a
 * seat are searched the same way. Set CHILDREN_AS_ADULTS = false to go back.
 */
export const CHILDREN_AS_ADULTS = true;

export function ignavRequest(brief: Brief, places: any) {
  const who = ignavTravelers(brief);
  const seats = who.adults + who.children + who.infants_in_seat;
  return {
    origin: ignavCode(places.cities[brief.origin.value]),
    destination: ignavCode(places.cities[brief.destination.value]),
    departure_date: brief.dates.start,
    return_date: brief.dates.end,
    adults: CHILDREN_AS_ADULTS ? seats : who.adults,
    children: CHILDREN_AS_ADULTS ? undefined : who.children || undefined,
    infants_in_seat: CHILDREN_AS_ADULTS ? undefined : who.infants_in_seat || undefined,
    max_stops: 1, // F1 already requires ≤ 1 stop; asking for more would only cost time
    cabin_class: brief.cabin?.value || 'economy', // AC34
  };
}

/**
 * Loop 7 (multi-city, R49): one leg as a one-way search, POST /api/fares/one-way
 * (docs/one-way: the same fields as round-trip, without return_date). The legs
 * are city keys; metro codes and traveler types as for a round trip.
 */
export function ignavOneWayRequest(brief: Brief, leg: FlightLeg, places: any) {
  const req: any = ignavRequest({ ...brief, origin: { value: leg.from }, destination: { value: leg.to }, dates: { ...brief.dates, start: leg.date } }, places);
  delete req.return_date;
  return req;
}

/** One Ignav leg → our direction (segments with local time + offset). */
function mapLeg(leg: any) {
  // Ignav names one carrier per leg and gives each segment only its marketing
  // code (no operating carrier). When the segments carry different codes, the
  // leg name can't be true of all of them ("Air France" for AF + DL), so each
  // segment keeps its own code and the page says "mixed airlines".
  const codes = new Set(leg.segments.map((s: any) => s.marketing_carrier_code));
  const oneCarrier = codes.size === 1;
  const segments = leg.segments.map((s: any) => {
    const dep = utcToLocal(Date.parse(s.departure_time_utc), s.departure_timezone);
    const arr = utcToLocal(Date.parse(s.arrival_time_utc), s.arrival_timezone);
    return {
      carrier: s.marketing_carrier_code,
      airline: (oneCarrier && leg.carrier) || s.marketing_carrier_code,
      flight_no: `${s.marketing_carrier_code} ${s.flight_number}`,
      from: s.departure_airport,
      to: s.arrival_airport,
      dep: dep.local, dep_tz: dep.offset,
      arr: arr.local, arr_tz: arr.offset,
    };
  });
  return { segments };
}

/** One Ignav itinerary → raw flight. */
export function mapIgnavItinerary(it: any, brief: Brief, observedAt: string): RawFlight {
  const party = brief.travelers.adults + brief.travelers.children.length;
  // VERIFY: amount assumed to be for the whole requested party.
  const perHead = Math.round((it.price.amount / party) * 100) / 100;
  const directions = [mapLeg(it.outbound)];
  if (it.inbound) directions.push(mapLeg(it.inbound));
  return {
    id: `ig-${it.ignav_id}`,
    kind: 'flight',
    source: 'Ignav',
    price_type: 'live_quote',
    retrieved_at: observedAt,
    expires_at: null,
    currency: it.price.currency || 'USD',
    // Booking links are fetched on click (they aren't stable), through our /api/go.
    item_url: `/api/go/ignav/${encodeURIComponent(it.ignav_id)}`,
    search_url: null,
    link_fetch: 'on_click',
    carrier_type: 'missing',
    // Mixed carriers may mean separate tickets; treat as unknown so F3 doesn't pass it blindly.
    ticketing: it.has_mixed_carriers ? 'missing' : 'single',
    fare: { adult: perHead, child: perHead },
    // PM-10: children were searched as adults, so their fare is the adult fare (an upper bound).
    children_priced_as_adults: CHILDREN_AS_ADULTS && brief.travelers.children.length > 0,
    bags: {},
    directions,
  };
}

// Roadmap #6: a timeout or a 5xx gets one more try, within two provider
// timeouts. Each try goes through the cost guard, so the retry is counted and
// refused at the cap like any other call. A second failure throws.
async function roundTrip(apiKey: string, brief: Brief, ctx: SourceContext, leg?: FlightLeg) {
  const path = leg ? 'one-way' : 'round-trip';
  const body = await fetchJsonRetry(ctx.fetch, `${BASE}/${path}`, {
    method: 'POST',
    headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(leg ? ignavOneWayRequest(brief, leg, ctx.data.places) : ignavRequest(brief, ctx.data.places)),
  }, ctx.timeoutMs, {
    beforeTry: async () => {
      const ok = await ctx.budget.allowCall('ignav');
      if (!ok.ok) throw new BudgetRefused('Ignav', ok.reason!);
    },
    onRetry: (e) => console.log(`[ignav] ${path}: ${e.message}; retrying once`),
  });
  if (!body || !Array.isArray(body.itineraries)) throw new Error('Ignav: unexpected response');
  if (body.itineraries.some((i: any) => i.price && i.price.currency && i.price.currency !== 'USD')) throw new Error('Ignav: prices not in USD');
  return body;
}

export const ignavFlights = (apiKey: string): FlightSource => ({
  name: 'Ignav',
  sample: false,
  async search(brief: Brief, ctx: SourceContext) {
    const body = await roundTrip(apiKey, brief, ctx);
    const observed = body.observed_at || new Date(ctx.now).toISOString();
    const kept = body.itineraries.filter((it: any) => sameCabin(it, brief));
    // PM-8: log what Ignav sent and what we kept, so a thin result can be told apart from our filter.
    const req = ignavRequest(brief, ctx.data.places);
    console.log(`[ignav] ${req.origin}→${req.destination} ${req.departure_date}/${req.return_date} adults=${req.adults} children=${req.children ?? 0}: itineraries=${body.itineraries.length} kept=${kept.length} (cabin ${req.cabin_class})`);
    return kept.map((it: any) => mapIgnavItinerary(it, brief, observed));
  },
  // Loop 7: one call per leg; the response has the same itineraries, outbound only (VERIFY on the first live run).
  async searchOneWay(brief: Brief, leg: FlightLeg, ctx: SourceContext) {
    const body = await roundTrip(apiKey, brief, ctx, leg);
    const observed = body.observed_at || new Date(ctx.now).toISOString();
    const kept = body.itineraries.filter((it: any) => sameCabin(it, brief));
    console.log(`[ignav] one-way ${leg.from}→${leg.to} ${leg.date}: itineraries=${body.itineraries.length} kept=${kept.length}`);
    return kept.map((it: any) => mapIgnavItinerary(it, brief, observed));
  },
});

/** A fare in another cabin than asked (if Ignav says) is not a match for this trip. */
function sameCabin(it: any, brief: Brief): boolean {
  return !it.cabin_class || it.cabin_class === (brief.cabin?.value || 'economy');
}

/** Key for matching a cached fare to a live itinerary: first flight number + departure date. */
function matchKey(dir: any): string {
  const s = dir.segments[0];
  return `${String(s.flight_no).replace(/\s+/g, '')}@${s.dep.slice(0, 10)}`;
}

export const ignavLiveCheck = (apiKey: string): LiveCheck => ({
  name: 'Ignav',
  async enrich(brief: Brief, flights: RawFlight[], ctx: SourceContext) {
    const body = await roundTrip(apiKey, brief, ctx);
    const observed = body.observed_at || new Date(ctx.now).toISOString();
    const live = new Map<string, RawFlight>();
    for (const it of body.itineraries.filter((i: any) => sameCabin(i, brief))) {
      const f = mapIgnavItinerary(it, brief, observed);
      const k = matchKey(f.directions[0]);
      // Keep the cheapest live itinerary per key.
      if (!live.has(k) || live.get(k).fare.adult > f.fare.adult) live.set(k, f);
    }
    let matched = 0;
    let updatedPrices = 0;
    const out = flights.map((f) => {
      const hit = live.get(matchKey(f.directions[0]));
      if (!hit) return f;
      matched += 1;
      if (hit.fare.adult !== f.fare.adult) updatedPrices += 1;
      // The live itinerary replaces the cached one: real segments (so F3 can be
      // checked), a current price and an on-click booking link. The id stays.
      // Its links now go to Ignav only, the source that priced it (AC31).
      return { ...hit, id: f.id };
    });
    return { flights: out, matched, updatedPrices };
  },
});

/** On click: fetch a fresh booking link (exact flight preferred). Costs one Ignav call. */
export async function ignavBookingLink(apiKey: string, ignavId: string, ctx: SourceContext): Promise<string | null> {
  const ok = await ctx.budget.allowCall('ignav');
  if (!ok.ok) throw new BudgetRefused('Ignav', ok.reason!);
  const body = await fetchJson(ctx.fetch, `${BASE}/booking-links`, {
    method: 'POST',
    headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ignav_id: ignavId }),
  }, ctx.timeoutMs);
  const links = (body.booking_options || []).flatMap((o: any) => o.links || []);
  const exact = links.find((l: any) => l.specificity === 'exact_flight');
  const pick = exact || links[0];
  return pick && typeof pick.url === 'string' && /^https:\/\//.test(pick.url) ? pick.url : null;
}
