// Ignav: live fare search with full itineraries (decision #19: live check).
//
// Docs: https://ignav.com/docs/round-trip, /docs/response-format, /docs/booking-links
//   POST https://ignav.com/api/fares/round-trip    header X-Api-Key
//   POST https://ignav.com/api/fares/booking-links {ignav_id}
// Cost: $2 per 1,000 successful requests after 1,000 free (FAQ). Every call
// goes through the cost guard (per-day cap, kill switch).
//
// Decision #86: booking-links also re-checks, by id, a flight the last search of the same
// brief offered and this one didn't list (ignavRecheck; lib/flight-recheck.ts).
//
// One call per search, used two ways:
//   - as the flight source (ITINERA_FLIGHT_SOURCE=ignav), or
//   - as the live check: it fills in the connecting flights and a current
//     price for the cached Travelpayouts fares it can match (by first flight
//     number and departure date).
//
// To confirm in the sandbox before go-live (marked VERIFY below):
//   - price.amount is the whole party's total (confirmed live 2026-12-10, PRICE-TRUST: adults=2 is exactly 2x adults=1);
//   - request field names for children's ages and currency;
//   - whether has_mixed_carriers means separate tickets (assumed: maybe, so F3 drops it);
//   - cabin_class request values (we send economy / premium_economy / business / first,
//     matching the response's "economy"); offers in another cabin are dropped.

import { fetchJson, fetchJsonRetry } from '../http.ts';
import { utcToLocal } from '../time.ts';
import { gatewayOf } from '../../src/curation/prefs.js';
import { BudgetRefused } from './types.ts';
import type { FlightSource, FlightSearchOpts, FlightTrouble, LiveCheck, FlightRecheck, RecheckResult, Brief, SourceContext, RawFlight, FlightLeg } from './types.ts';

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

/** RESORT-2: a stay region's flights go to its gateway airport (the closest to it); every other trip to the city's own code. */
function destinationCode(brief: Brief, places: any): string {
  const city = places.cities[brief.destination.value];
  const gate = gatewayOf(brief, places);
  return gate && gate.airport !== city.airport ? gate.airport : ignavCode(city);
}

export function ignavRequest(brief: Brief, places: any) {
  const who = ignavTravelers(brief);
  const seats = who.adults + who.children + who.infants_in_seat;
  return {
    origin: ignavCode(places.cities[brief.origin.value]),
    destination: destinationCode(brief, places),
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
  const req: any = ignavRequest({ ...brief, gateway: undefined, origin: { value: leg.from }, destination: { value: leg.to }, dates: { ...brief.dates, start: leg.date } }, places);
  delete req.return_date;
  // Trip model P5 (NOAIR per stop): a stop flown to another airport is searched there, in and out.
  if (leg.from_airport && /^[A-Z]{3}$/.test(leg.from_airport)) req.origin = leg.from_airport;
  if (leg.to_airport && /^[A-Z]{3}$/.test(leg.to_airport)) req.destination = leg.to_airport;
  return req;
}

/** One Ignav leg → our direction (segments with local time + offset). */
function mapLeg(leg: any) {
  // Ignav names one carrier per leg and gives each segment its marketing code
  // (the operating airline's name only on some codeshares). When the segments carry different codes, the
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
      // Roadmap Now #1: the operating airline when Ignav names it (a codeshare); null otherwise.
      ...(typeof s.operating_carrier_name === 'string' && s.operating_carrier_name.trim() ? { operating: s.operating_carrier_name.trim() } : {}),
      from: s.departure_airport,
      to: s.arrival_airport,
      dep: dep.local, dep_tz: dep.offset,
      arr: arr.local, arr_tz: arr.offset,
      // Kamal round 6: the cabin of each flight, only when Ignav lists it per segment (it may not).
      ...(typeof (s.cabin_class ?? s.cabin) === 'string' ? { cabin: String(s.cabin_class ?? s.cabin) } : {}),
    };
  });
  return { segments };
}

/** Kamal round 6: a fare brand only as Ignav names it ("Basic Economy"); none is ever made up. */
const brandOf = (v: any): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** PRICE-TRUST: our on-click booking route for an Ignav id, with the fare shown (whole party, USD) and the party size. */
export function goLink(ignavId: string, amount: number, party: number): string {
  const q = Number.isFinite(amount) && amount > 0 && party > 0 ? `?seen=${Math.round(amount)}&n=${party}` : '';
  return `/api/go/ignav/${encodeURIComponent(ignavId)}${q}`;
}

/** One Ignav itinerary → raw flight. */
export function mapIgnavItinerary(it: any, brief: Brief, observedAt: string): RawFlight {
  const party = brief.travelers.adults + brief.travelers.children.length;
  // PRICE-TRUST (live, 2026-12-10): amount is the whole party's total. The same SEA→SIN business search with adults=1
  // and adults=2 gave 34 itineraries each, every one exactly 2.00× (KE $4,545 → $9,090, SQ27/28 $3,824 → $7,648).
  const perHead = Math.round((it.price.amount / party) * 100) / 100;
  // PRICE-TRUST: Ignav marks a price it didn't confirm with a seller "unverified" (docs/response-format). Such a
  // fare is shown, but never as a confirmed live price (labels.js priceLabel), and the Book link checks it again.
  const status = it.price && typeof it.price.status === 'string' ? it.price.status : '';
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
    // PRICE-TRUST: the link carries the fare the card shows and the party it is for, so /api/go can compare the
    // seller's price before sending the traveler on (goLink).
    item_url: goLink(it.ignav_id, it.price.amount, party),
    search_url: null,
    link_fetch: 'on_click',
    carrier_type: 'missing',
    // Mixed carriers may mean separate tickets; treat as unknown so F3 doesn't pass it blindly.
    ticketing: it.has_mixed_carriers ? 'missing' : 'single',
    fare: { adult: perHead, child: perHead },
    ...(status && status !== 'verified' ? { price_unconfirmed: true } : {}),
    // PM-10: children were searched as adults, so their fare is the adult fare (an upper bound).
    children_priced_as_adults: CHILDREN_AS_ADULTS && brief.travelers.children.length > 0,
    bags: {},
    // Kamal round 6: the fare's cabin as Ignav states it, and its fare brand if Ignav names one.
    ...(typeof it.cabin_class === 'string' ? { cabin_class: it.cabin_class } : {}),
    ...(brandOf(it.fare_brand ?? it.fare_name) ? { fare_brand: brandOf(it.fare_brand ?? it.fare_name) } : {}),
    directions,
  };
}

// Roadmap #6: a timeout or a 5xx gets one more try. Each try goes through the cost guard, so the retry is counted
// and refused at the cap like any other call. A second failure throws.
// FLIGHT-RELY: the first try waits the flight timeout (25 s: a fresh Ignav search answers in just over 15 s); the
// retry gets up to one provider timeout (15 s) more, since Ignav has usually finished by then and answers at once.
async function roundTrip(apiKey: string, brief: Brief, ctx: SourceContext, leg?: FlightLeg, over: Record<string, any> = {}, once = false, opts?: FlightSearchOpts) {
  const path = leg ? 'one-way' : 'round-trip';
  const firstMs = ctx.flightTimeoutMs || ctx.timeoutMs;
  const t0 = Date.now();
  const body = await fetchJsonRetry(ctx.fetch, `${BASE}/${path}`, {
    method: 'POST',
    headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(leg ? ignavOneWayRequest(brief, leg, ctx.data.places) : ignavRequest(brief, ctx.data.places)), ...over }),
  }, firstMs, {
    budgetMs: once ? 0 : firstMs + ctx.timeoutMs, // CABIN-3: the cabin fallback is one request, never retried
    beforeTry: async () => {
      const ok = await ctx.budget.allowCall('ignav');
      if (!ok.ok) throw new BudgetRefused('Ignav', ok.reason!);
    },
    onRetry: (e) => { console.log(`[ignav] ${path}: ${e.message}; retrying once`); opts?.onTrouble?.(troubleOf(path, e)); },
  });
  // FLIGHT-RELY: how long Ignav took (both tries), so the timeout can be set from the logs.
  console.log(`[ignav] ${path}${over.max_stops === 0 ? ' nonstop' : ''}: answered in ${Date.now() - t0} ms`);
  if (!body || !Array.isArray(body.itineraries)) throw new Error('Ignav: unexpected response');
  if (body.itineraries.some((i: any) => i.price && i.price.currency && i.price.currency !== 'USD')) throw new Error('Ignav: prices not in USD');
  return body;
}

/** NOAIR-3: a failed or timed-out call in words for the run's log and its outcome ("timeout", else "error"). */
export function troubleOf(where: string, e: any): FlightTrouble {
  const message = String(e?.message || e || '').slice(0, 120);
  return { kind: /timeout|timed out|abort/i.test(message) ? 'timeout' : 'error', where, message };
}

/**
 * FLIGHT-1 (Kamal, live: "NYC to Barcelona Jan 15–18 has 2 direct flights, but the app couldn't find them"): Ignav's answer
 * with max_stops 1 is a capped set of the cheapest fares (33 one-stop fares: 30 ITA via Rome, 3 Air Europa, from $1,470), and the nonstops a few
 * percent dearer never came back; asked with max_stops 0 the same route has 13 (UA, AA, BA, IB…). When the traveler wants
 * nonstops (the reading's nonstop wish, firm or soft) and the first answer has none, one more call asks for them only.
 */
// STOPS-1: also a stops limit of 0 from their words (prefs.max_stops). "Any is fine" (toggle off) -> no extra call.
export const wantsNonstop = (brief: Brief) => Boolean((brief as any)?.toggles?.nonstop_only?.on || (brief as any)?.prefs?.max_stops?.value === 0);
const nonstopIt = (it: any) => [it.outbound, it.inbound].filter(Boolean).every((l: any) => Array.isArray(l.segments) && l.segments.length === 1);
const itKey = (it: any) => [it.outbound, it.inbound].filter(Boolean).map((l: any) => (l.segments || []).map((s: any) => `${s.marketing_carrier_code}${s.flight_number}@${s.departure_time_utc || s.departure_time_local || ''}`).join('>')).join('|');
async function withNonstops(apiKey: string, brief: Brief, ctx: SourceContext, body: any, leg?: FlightLeg, opts?: FlightSearchOpts): Promise<any> {
  if (!wantsNonstop(brief) || body.itineraries.some(nonstopIt)) return body;
  let more: any = null;
  try { more = await roundTrip(apiKey, brief, ctx, leg, { max_stops: 0 }, false, opts); } catch (e: any) { console.log(`[ignav] nonstop call: ${e?.message || e}`); opts?.onTrouble?.(troubleOf('nonstop call', e)); return body; }
  const seen = new Set(body.itineraries.map(itKey));
  const add = more.itineraries.filter((it: any) => !seen.has(itKey(it)));
  console.log(`[ignav] nonstop call${leg ? ` ${leg.from}→${leg.to}` : ''}: itineraries=${more.itineraries.length} added=${add.length}`);
  return { ...body, itineraries: [...body.itineraries, ...add] };
}

/**
 * CABIN-3 (Kamal, live: Big Island from Seattle in premium economy → Ignav had 0 fares SEA→KOA, so no stay was searched
 * and the trip had no plan, though economy flies the route nonstop): when the asked cabin brings back fewer than
 * CABIN_FALLBACK_MIN fares, ONE more request in economy (the round trip, or that one leg), never retried, through the
 * cost guard like any call. The economy fares join the search marked economy (their cards say so), and the run is told
 * (onCabinFallback) so the plans carry the fact and the AI's note says it. Only when the caller asks (the main search):
 * never for the better-cabin search, a cabin tap or a fare check; never when economy was asked.
 */
export const CABIN_FALLBACK_MIN = 3;
async function withCabinFallback(apiKey: string, brief: Brief, ctx: SourceContext, flights: RawFlight[], opts: FlightSearchOpts | undefined, leg?: FlightLeg): Promise<RawFlight[]> {
  const asked = brief.cabin?.value || 'economy';
  if (!opts?.onCabinFallback || asked === 'economy' || flights.length >= CABIN_FALLBACK_MIN) return flights;
  const eco: Brief = { ...brief, cabin: { value: 'economy', mark: 'read' } };
  const req = leg ? ignavOneWayRequest(eco, leg, ctx.data.places) : ignavRequest(eco, ctx.data.places);
  const route = `${req.origin}→${req.destination}`;
  let body: any;
  try { body = await roundTrip(apiKey, eco, ctx, leg, {}, true, opts); } catch (e: any) {
    console.log(`[ignav] cabin fallback ${route}: ${asked}=${flights.length} economy call failed: ${e?.message || e}`);
    opts.onTrouble?.(troubleOf('economy call', e));
    return flights;
  }
  const observed = body.observed_at || new Date(ctx.now).toISOString();
  const have = new Set(flights.map((f) => f.id));
  const more = body.itineraries.filter((it: any) => sameCabin(it, eco))
    .map((it: any) => mapIgnavItinerary({ ...it, cabin_class: 'economy' }, eco, observed))
    .filter((f: RawFlight) => !have.has(f.id));
  console.log(`[ignav] cabin fallback ${route}${leg ? ` ${leg.date}` : ''}: ${asked}=${flights.length} economy=${more.length} (1 extra call)`);
  opts.onCabinFallback({ asked_cabin: asked, found: flights.length, fallback: 'economy', fallback_found: more.length, ...(leg ? { leg: { from: leg.from, to: leg.to } } : {}) });
  return [...flights, ...more];
}

/** NOAIR-2: a trip searched again after "no flights" to its airport (brief.no_flights names the airports tried). */
export const noFlightsRetry = (brief: Brief) => Array.isArray((brief as any)?.no_flights) && (brief as any).no_flights.length > 0;

export const ignavFlights = (apiKey: string): FlightSource => ({
  name: 'Ignav',
  sample: false,
  async search(brief: Brief, ctx: SourceContext, opts?: FlightSearchOpts) {
    // NOAIR-2: the search the traveler asked for after "no flights" (another airport) is ONE request, never retried,
    // with no extra nonstop or economy call.
    const once = noFlightsRetry(brief);
    if (once) console.log(`[ignav] airport after no flights: tried=${(brief as any).no_flights.join(',')} searching=${ignavRequest(brief, ctx.data.places).destination} (one request)`); // NOAIR-3: the airport searched
    const first = await roundTrip(apiKey, brief, ctx, undefined, {}, once, opts);
    const body = once ? first : await withNonstops(apiKey, brief, ctx, first, undefined, opts);
    const observed = body.observed_at || new Date(ctx.now).toISOString();
    const kept = body.itineraries.filter((it: any) => sameCabin(it, brief));
    // PM-8: log what Ignav sent and what we kept, so a thin result can be told apart from our filter.
    const req = ignavRequest(brief, ctx.data.places);
    console.log(`[ignav] ${req.origin}→${req.destination} ${req.departure_date}/${req.return_date} adults=${req.adults} children=${req.children ?? 0}: itineraries=${body.itineraries.length} kept=${kept.length} (cabin ${req.cabin_class})`);
    return withCabinFallback(apiKey, brief, ctx, kept.map((it: any) => mapIgnavItinerary(it, brief, observed)), once ? undefined : opts);
  },
  // Loop 7: one call per leg; the response has the same itineraries, outbound only (VERIFY on the first live run).
  async searchOneWay(brief: Brief, leg: FlightLeg, ctx: SourceContext, opts?: FlightSearchOpts) {
    const body = await withNonstops(apiKey, brief, ctx, await roundTrip(apiKey, brief, ctx, leg, {}, false, opts), leg, opts);
    const observed = body.observed_at || new Date(ctx.now).toISOString();
    const kept = body.itineraries.filter((it: any) => sameCabin(it, brief));
    console.log(`[ignav] one-way ${leg.from}→${leg.to} ${leg.date}: itineraries=${body.itineraries.length} kept=${kept.length}`);
    return withCabinFallback(apiKey, brief, ctx, kept.map((it: any) => mapIgnavItinerary(it, brief, observed)), opts, leg);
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

/** POST /api/fares/booking-links for one Ignav id: one call through the cost guard (cap, kill switch), no retry. */
async function bookingLinks(apiKey: string, ignavId: string, ctx: SourceContext): Promise<any> {
  const ok = await ctx.budget.allowCall('ignav');
  if (!ok.ok) throw new BudgetRefused('Ignav', ok.reason!);
  return fetchJson(ctx.fetch, `${BASE}/booking-links`, {
    method: 'POST',
    headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ignav_id: ignavId }),
  }, ctx.timeoutMs);
}

const httpsUrl = (u: any): string | null => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

/** PRICE-TRUST: on click, the booking link with its seller and price facts. Costs one Ignav call. */
export async function ignavBookingPick(apiKey: string, ignavId: string, ctx: SourceContext): Promise<BookingPick> {
  return pickBooking(await bookingLinks(apiKey, ignavId, ctx));
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;
export const NOTE_CSS = 'body{font:16px/1.5 system-ui,-apple-system,sans-serif;margin:0;color:#1d1d1f;background:#fbfbfd}main{max-width:520px;margin:64px auto;padding:0 24px}h1{font-size:22px;font-weight:600;margin:0 0 16px}p{margin:0 0 12px}.n{font-variant-numeric:tabular-nums}.a{display:inline-block;margin-top:12px;padding:10px 18px;border-radius:10px;background:#1d1d1f;color:#fff;text-decoration:none;font-weight:500}.s{color:#6e6e73;font-size:14px}';

/** PRICE-TRUST: the page shown before the seller's site when its price isn't confirmed at the fare we showed. */
export function priceNotePage(pick: BookingPick, seen: number, n: number | null): string {
  const who = n === null ? '' : n === 1 ? ' for 1 traveler' : ` for ${n} travelers`;
  const each = n && n > 1 ? ` (about ${usd(seen / n)} each)` : '';
  const seller = pick.seller || 'The seller';
  const site = pick.seller ? `the ${pick.seller} site` : 'the booking site';
  const diff = pick.price !== null && Math.round(pick.price) !== Math.round(seen)
    ? ` Ignav's latest figure is ${usd(pick.price)}${who}${pick.price > seen ? `, ${usd(pick.price - seen)} more` : ''}.` : '';
  const now = pick.verified
    ? `${seller} now shows ${usd(pick.price!)}${who} through Ignav${pick.price! > seen ? `, ${usd(pick.price! - seen)} more` : ''}.`
    : `${seller} hasn't confirmed this fare to Ignav, so the price there may be higher.${diff}`;
  return `<h1>Check the price before you book</h1>
<p class="n">Itinera showed ${usd(seen)}${who}${each}.</p>
<p class="n">${esc(now)}</p>
<p>The price on ${esc(site)} is the one you pay. Airline sites often show the fare for one person, so compare per person.</p>
<a class="a" href="${esc(pick.url!)}" rel="noopener noreferrer">Continue to ${esc(pick.seller || 'the booking site')}</a>
<p class="s" style="margin-top:20px">If it costs much more, go back to Itinera and ask for other flights.</p>`;
}

/** On click: fetch a fresh booking link (exact flight preferred). Costs one Ignav call. */
export async function ignavBookingLink(apiKey: string, ignavId: string, ctx: SourceContext): Promise<string | null> {
  return pickBooking(await bookingLinks(apiKey, ignavId, ctx)).url;
}

export type BookingPick = {
  url: string | null;
  seller: string;
  /** The seller's price for the link (or its option, or the itinerary), whole party, USD; null when none was given. */
  price: number | null;
  /** True only when Ignav says that price was checked with a seller ("verified"). */
  verified: boolean;
  cabin: string;
};

/** PRICE-TRUST: a booking-links answer → the link we send to (exact flight preferred), its seller and its price facts. */
export function pickBooking(body: any): BookingPick {
  const opts = body && Array.isArray(body.booking_options) ? body.booking_options : [];
  const all = opts.flatMap((o: any) => (o && Array.isArray(o.links) ? o.links : []).map((l: any) => ({ o, l })));
  const hit = all.find((x: any) => x.l && x.l.specificity === 'exact_flight' && httpsUrl(x.l.url)) || all.find((x: any) => x.l && httpsUrl(x.l.url));
  const it = body && body.itinerary && typeof body.itinerary === 'object' ? body.itinerary : {};
  const ok = (p: any) => p && Number.isFinite(p.amount) && p.amount > 0 && (!p.currency || p.currency === 'USD');
  const p = [hit && hit.l.price, hit && hit.o.price, it.price].find(ok) || null;
  const seller = String((hit && (hit.l.provider_name || hit.o.provider_name)) || '').trim().slice(0, 60);
  return { url: hit ? httpsUrl(hit.l.url) : null, seller, price: p ? p.amount : null, verified: Boolean(p && p.status === 'verified'), cabin: typeof it.cabin_class === 'string' ? it.cabin_class : '' };
}

/**
 * PRICE-TRUST (Kamal, live: SEA→SIN business for 2, card $7,648 for 2; Singapore Airlines' site about $8K a person):
 * Ignav's search fare for SQ27/28 was $7,648 for 2, but its booking-links answer marked that price "unverified" and the
 * airline link carried no price. Sending the traveler straight on hid that. Now the redirect happens only when the
 * seller's price is verified and equals the fare the card showed; otherwise a short page says what we showed, what Ignav
 * knows now, and that the airline's price is the one that counts, with the link one tap away.
 */
export function needsPriceNote(pick: BookingPick, seen: number | null): boolean {
  if (!pick.url || seen === null) return false; // an old link without the shown fare: straight on, as before
  return !pick.verified || pick.price === null || Math.round(pick.price) !== Math.round(seen);
}

/** The first https link an airline itself gives (provider_type on the link, or on its booking option); else null. */
export function airlineLink(body: any): string | null {
  for (const o of (body && Array.isArray(body.booking_options) ? body.booking_options : [])) {
    for (const l of (o && Array.isArray(o.links) ? o.links : [])) {
      if (l && (l.provider_type || o.provider_type) === 'airline' && httpsUrl(l.url)) return l.url;
    }
  }
  return null;
}

/** Ignav ids as our own links and records carry them (the /api/go route's rule). */
export const IGNAV_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Decision #86: a booking-links answer → the itinerary as a raw flight, through the same mapping
 * as a search result (mapIgnavItinerary), with `rechecked: true`. The answer has no ignav_id
 * inside, so the id asked for is put back (its on-click link is the same /api/go route). Only a
 * priced USD itinerary of the right shape counts: outbound + inbound for the trip's round trip,
 * outbound only for a 2-city leg, in the cabin asked for. Recorded live: tests/recorded/ignav-booking-links-recheck.json.
 */
export function mapRecheck(body: any, ignavId: string, brief: Brief, observedAt: string, oneWay: boolean): RecheckResult {
  const link = airlineLink(body);
  const it = body && body.itinerary;
  const no = (why: string): RecheckResult => ({ flight: null, link, why });
  if (!it || typeof it !== 'object') return no('no_itinerary');
  if (!it.price || !Number.isFinite(it.price.amount) || it.price.amount <= 0) return no('no_price');
  if (it.price.currency && it.price.currency !== 'USD') return no('not_usd');
  const legOk = (l: any) => Boolean(l && Array.isArray(l.segments) && l.segments.length);
  if (!legOk(it.outbound) || (oneWay ? Boolean(it.inbound) : !legOk(it.inbound))) return no('other_shape');
  if (!sameCabin(it, brief)) return no('other_cabin');
  try {
    // Kamal round 6: the links priced exactly at this fare name it ("Basic Economy"); kept only when they agree.
    const names = new Set((body.booking_options || []).flatMap((o: any) => (o && Array.isArray(o.links) ? o.links : []))
      .filter((l: any) => l && l.price && l.price.amount === it.price.amount && brandOf(l.fare_name)).map((l: any) => brandOf(l.fare_name)));
    const brand = !brandOf(it.fare_brand ?? it.fare_name) && names.size === 1 ? { fare_brand: [...names][0] } : {};
    return { flight: { ...mapIgnavItinerary({ ...it, ignav_id: ignavId, ...brand }, brief, observedAt), rechecked: true }, link, why: 'back' };
  } catch {
    return no('other_shape');
  }
}

/** Decision #86: re-check a missing flight by its Ignav id (1 capped call, $0.002 after the free 1,000, #85). */
export const ignavRecheck = (apiKey: string): FlightRecheck => ({
  name: 'Ignav',
  async recheck(brief: Brief, ignavId: string, ctx: SourceContext, leg?: FlightLeg) {
    if (!IGNAV_ID_RE.test(ignavId)) return { flight: null, link: null, why: 'bad_id' };
    const body = await bookingLinks(apiKey, ignavId, ctx);
    return mapRecheck(body, ignavId, brief, (body && body.observed_at) || new Date(ctx.now).toISOString(), Boolean(leg));
  },
});
