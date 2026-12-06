// Travelpayouts Aviasales Data API: cached round-trip fares (decision #19).
//
// Docs: https://support.travelpayouts.com/hc/en-us/articles/203956163
//   GET https://api.travelpayouts.com/aviasales/v3/prices_for_dates
//   token as X-Access-Token header; currency/market set explicitly (defaults are RUB / ru).
// Cost: free (affiliate model). Still capped per day (rate limits) and still
// behind the kill switch, so "off" means off.
//
// What the data can and can't tell us:
//   + price for one adult incl. taxes, airline + first flight number,
//     departure time with offset, outbound/return durations, stop counts,
//     a relative link to Aviasales search results.
//   - no connecting flights or layover times → F3 can't be checked until the
//     live check (Ignav) fills them in; until then such fares are dropped as
//     "connection times unknown".
//   - no bag fees → estimated (F5), labeled "Fare excl. bags".
//   - no child fares → a party with children gets no Travelpayouts offer.
//   - no "seen at" per fare: the docs say "found by users in the last 48 hours",
//     so we date every fare 48 h back (the honest upper bound).
//   - no cabin parameter on this endpoint: fares are economy. For premium
//     economy, business or first we don't call it at all (no economy fare
//     passed off as another cabin); use ITINERA_FLIGHT_SOURCE=ignav.

import { fetchJson } from '../http.ts';
import { splitIso, utcToLocal } from '../time.ts';
import { gatewayOf } from '../../src/curation/prefs.js';
import { BudgetRefused, SourceUnsupported } from './types.ts';
import type { FlightSource, Brief, SourceContext, RawFlight } from './types.ts';

const BASE = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';
const MAX_AGE_MIN = 48 * 60;

export function travelpayoutsUrl(brief: Brief, places: any): string {
  const o = places.cities[brief.origin.value].airport;
  const d = (gatewayOf(brief, places) || places.cities[brief.destination.value]).airport;
  const q = new URLSearchParams({
    origin: o,
    destination: d,
    departure_at: brief.dates.start,
    return_at: brief.dates.end,
    one_way: 'false',
    direct: 'false',
    sorting: 'price',
    unique: 'false',
    currency: 'usd',
    market: 'us',
    limit: '30',
    page: '1',
  });
  return `${BASE}?${q}`;
}

/** One Data API item → raw flight (or null if it can't be placed on a clock). */
export function mapTravelpayoutsItem(item: any, airports: any, now: number): RawFlight | null {
  const fromAp = item.origin_airport;
  const toAp = item.destination_airport;
  if (!airports[fromAp] || !airports[toAp] || !item.departure_at || !item.return_at) return null;
  const leg = (depIso: string, minutes: number, from: string, to: string, stops: number, flightNo: string | null) => {
    const dep = splitIso(depIso);
    const arr = utcToLocal(dep.utcMs + minutes * 60000, airports[to].tz);
    return {
      // One synthetic segment for the whole direction: the true segments are unknown.
      segments: [{ carrier: item.airline, airline: item.airline, flight_no: flightNo || `${item.airline} ?`, from, to, dep: dep.local, dep_tz: dep.offset, arr: arr.local, arr_tz: arr.offset }],
      stops,
      connections_known: stops === 0,
    };
  };
  const outFlight = item.flight_number ? `${item.airline} ${item.flight_number}` : null;
  const directions = [
    leg(item.departure_at, item.duration_to, fromAp, toAp, item.transfers, outFlight),
    leg(item.return_at, item.duration_back, toAp, fromAp, item.return_transfers, null),
  ];
  return {
    id: `tp-${item.airline}${item.flight_number || ''}-${item.departure_at.slice(0, 16)}-${item.return_at.slice(0, 10)}`,
    kind: 'flight',
    source: 'Aviasales',
    price_type: 'cached',
    retrieved_at: new Date(now - MAX_AGE_MIN * 60000).toISOString(),
    age_is_max: true, // roadmap #4: "Cached, Aviasales, up to 48 h old
    expires_at: null,
    currency: 'USD',
    item_url: null,
    // Pre-filled Aviasales results for this route and dates. No partner marker (decision #22).
    search_url: item.link ? `https://www.aviasales.com${item.link.startsWith('/') ? '' : '/'}${item.link}` : null,
    carrier_type: 'missing',
    ticketing: 'single',
    fare: { adult: typeof item.price === 'number' ? item.price : null },
    bags: {},
    directions,
  };
}

export const travelpayoutsFlights = (token: string): FlightSource => ({
  name: 'Aviasales',
  sample: false,
  async search(brief: Brief, ctx: SourceContext) {
    if (brief.cabin && brief.cabin.value !== 'economy') {
      throw new SourceUnsupported('Aviasales cached fares are economy only. Premium economy, business and first need live search (ITINERA_FLIGHT_SOURCE=ignav).');
    }
    const ok = await ctx.budget.allowCall('travelpayouts');
    if (!ok.ok) throw new BudgetRefused('Aviasales', ok.reason!);
    const body = await fetchJson(ctx.fetch, travelpayoutsUrl(brief, ctx.data.places), { headers: { 'X-Access-Token': token, Accept: 'application/json' } }, ctx.timeoutMs);
    if (!body || body.success !== true || !Array.isArray(body.data)) throw new Error('Aviasales: unexpected response');
    if (body.currency && String(body.currency).toLowerCase() !== 'usd') throw new Error(`Aviasales: prices in ${body.currency}, expected USD`);
    return body.data.map((it: any) => mapTravelpayoutsItem(it, ctx.data.airports, ctx.now)).filter(Boolean);
  },
});

// ---- Roadmap #3: nearby dates (±2 days) ------------------------------------------
// One month-level query covers every departure in the month: departure_at=YYYY-MM,
// return_at=YYYY-MM. Same endpoint and cached data as above, so the same facts
// hold: `price` is for ONE adult passenger incl. taxes (the endpoint has no
// passenger-count parameter; the docs describe the fare of one ticket), economy
// only, found by users in the last 48 hours.

/** The month-level URL. Months as YYYY-MM; limit is the API's largest page (1,000). */
export function travelpayoutsMonthUrl(origin: string, destination: string, departMonth: string, returnMonth: string): string {
  const q = new URLSearchParams({
    origin,
    destination,
    departure_at: departMonth,
    return_at: returnMonth,
    one_way: 'false',
    direct: 'false',
    sorting: 'price',
    unique: 'false',
    currency: 'usd',
    market: 'us',
    limit: '1000',
    page: '1',
  });
  return `${BASE}?${q}`;
}

export type MonthFareQuery = { origin: string; destination: string; departMonth: string; returnMonth: string };

export interface MonthFareSource {
  name: string;
  /** Raw Data API items for one month pair: one call, through the cost guard (a refusal throws BudgetRefused before any call). */
  monthFares(q: MonthFareQuery, ctx: SourceContext): Promise<any[]>;
}

export const travelpayoutsMonthFares = (token: string): MonthFareSource => ({
  name: 'Aviasales',
  async monthFares(q: MonthFareQuery, ctx: SourceContext) {
    const ok = await ctx.budget.allowCall('travelpayouts');
    if (!ok.ok) throw new BudgetRefused('Aviasales', ok.reason!);
    const body = await fetchJson(ctx.fetch, travelpayoutsMonthUrl(q.origin, q.destination, q.departMonth, q.returnMonth), { headers: { 'X-Access-Token': token, Accept: 'application/json' } }, ctx.timeoutMs);
    if (!body || body.success !== true || !Array.isArray(body.data)) throw new Error('Aviasales: unexpected response');
    if (body.currency && String(body.currency).toLowerCase() !== 'usd') throw new Error(`Aviasales: prices in ${body.currency}, expected USD`);
    return body.data;
  },
});
