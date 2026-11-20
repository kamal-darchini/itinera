// LiteAPI (Nuitée): hotel content + rates (decision #20).
//
// Docs: https://docs.liteapi.travel (base https://api.liteapi.travel/v3.0, header X-API-Key)
//   GET  /data/hotels?latitude&longitude&radius&limit   hotel content near the anchor
//   GET  /data/hotelTypes                               hotelTypeId → name (cached 24 h)
//   POST /hotels/rates  {hotelIds, occupancies, currency, guestNationality, checkin, checkout}
// Cost: no published per-call fee (commission model); still capped per day and
// behind the kill switch. Calls per stay window: 1 content call + 1 rates call
// per 50 hotels (ITINERA_HOTELS_PER_RATES_CALL).
//
// To confirm in the sandbox before go-live (spec Q2; marked VERIFY below):
//   - content fields: rating (out of 10?), reviewCount, radius unit (meters assumed);
//   - whether retailRate.total includes the `included: true` taxes (assumed yes);
//   - bathroom type: not in the rates data as far as the docs show. We read it
//     from the room name ("private bathroom", "en-suite", "shared bathroom")
//     and otherwise leave it unknown, which S4 drops (PM decision needed);
//   - the white-label booking URL format (set ITINERA_LITEAPI_BOOKING_URL).
//     Without it a stay has no link and is excluded (AC30c), unless the
//     test-only switch ITINERA_ALLOW_UNLINKED_STAYS=true keeps it, marked
//     `unlinked_test_mode` so its row says "No booking link (test mode)".

import { fetchJson } from '../http.ts';
import { minutesToAnchor } from '../geo.ts';
import { BudgetRefused } from './types.ts';
import type { StaySource, Brief, StayWindow, SourceContext, RawStay, StayStats } from './types.ts';

const BASE = 'https://api.liteapi.travel/v3.0';
const TYPES_TTL_MS = 24 * 3600 * 1000;

// Hotel types rarely change: one call per server instance per day. The type
// name decides the S4 bathroom default (decision #39), so an id we can't
// resolve stays unknown instead of being guessed as "Hotel".
const KNOWN_TYPES: [number, string][] = [[204, 'Hotels']];
let typeCache: { at: number; names: Map<number, string> } | null = null;
export function resetHotelTypeCache() {
  typeCache = null;
}

async function hotelTypeNames(headers: any, ctx: SourceContext, ask: () => Promise<void>): Promise<Map<number, string>> {
  if (typeCache && ctx.now - typeCache.at < TYPES_TTL_MS) return typeCache.names;
  // Known ids first (204 = Hotels, seen in real sandbox data), so a failed lookup never empties the list.
  const names = new Map<number, string>(KNOWN_TYPES);
  try {
    await ask();
    const body = await fetchJson(ctx.fetch, `${BASE}/data/hotelTypes`, { headers }, ctx.timeoutMs);
    for (const t of body?.data || []) if (Number.isFinite(Number(t.id)) && typeof t.name === 'string') names.set(Number(t.id), t.name);
  } catch (e: any) {
    if (e instanceof BudgetRefused) throw e;
    console.warn(`LiteAPI hotelTypes lookup failed, using known ids only: ${e?.message || e}`);
  }
  typeCache = { at: ctx.now, names };
  return names;
}

/** The property type name: a name field if the source gives one, else the id resolved by /data/hotelTypes, else 'missing'. */
export function hotelTypeName(hotel: any, names: Map<number, string>): string {
  if (typeof hotel.hotelType === 'string' && hotel.hotelType) return hotel.hotelType;
  return names.get(Number(hotel.hotelTypeId)) || 'missing';
}

export function bathroomFrom(name: string): 'private' | 'shared' | 'missing' {
  if (/shared\s+bath/i.test(name)) return 'shared';
  if (/private\s+bath|en-?suite|ensuite/i.test(name)) return 'private';
  return 'missing';
}

function fillTemplate(tpl: string, v: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(v[k] ?? ''));
}

/** One hotel's rates → up to two raw stays: the cheapest fitting rate, and the cheapest refundable one. */
export function mapLiteapiHotel(hotel: any, rates: any, brief: Brief, win: StayWindow, anchor: { lat: number; lng: number }, now: number, bookingUrl: string | null, allowUnlinked = false): RawStay[] {
  const party = brief.travelers.adults + brief.travelers.children.length;
  const all = (rates?.roomTypes || []).flatMap((rt: any) => (rt.rates || []).map((r: any) => ({ ...r, offerId: rt.offerId })));
  const fitting = all
    .filter((r: any) => (r.maxOccupancy || 0) >= party && r.retailRate && r.retailRate.total && r.retailRate.total[0])
    .map((r: any) => ({ r, total: Number(r.retailRate.total[0].amount) }))
    .sort((a: any, b: any) => a.total - b.total);
  const picks = [fitting[0], fitting.find((x: any) => x.r.cancellationPolicies?.refundableTag === 'RFN')].filter(Boolean);
  const unique = [...new Set(picks)];
  const toAnchor = minutesToAnchor(hotel.latitude, hotel.longitude, anchor.lat, anchor.lng);
  return unique.map((p: any, i: number) => {
    const fees = p.r.retailRate.taxesAndFees;
    const excluded = Array.isArray(fees) ? fees.filter((f: any) => f.included === false).reduce((s: number, f: any) => s + Number(f.amount || 0), 0) : undefined;
    const refundable = p.r.cancellationPolicies?.refundableTag === 'RFN';
    const deadline = refundable ? (p.r.cancellationPolicies.cancelPolicyInfos || []).map((c: any) => c.cancelTime).filter(Boolean).sort()[0] : null;
    const link = bookingUrl ? fillTemplate(bookingUrl, {
      hotelId: hotel.id, checkin: win.check_in, checkout: win.check_out,
      adults: String(brief.travelers.adults), children: brief.travelers.children.join(','),
    }) : null;
    return {
      id: `la-${hotel.id}-${i === 0 ? 'low' : 'rfn'}`,
      kind: 'stay',
      source: 'LiteAPI',
      price_type: 'live_quote',
      retrieved_at: new Date(now).toISOString(),
      expires_at: null,
      currency: p.r.retailRate.total[0].currency || 'USD',
      item_url: link,
      search_url: null,
      unlinked_test_mode: !link && allowUnlinked,
      name: hotel.name,
      type: hotel.typeName || 'missing',
      // Hotel class as LiteAPI lists it (/data/hotels `stars`, already in the response; spec R21). 0 or absent = not listed.
      stars: Number(hotel.stars) > 0 ? Number(hotel.stars) : null,
      area: hotel.district || hotel.city || '',
      lat: hotel.latitude,
      lng: hotel.longitude,
      to_anchor: toAnchor,
      terrain_note: 'Itinera estimate from the map',
      airport_transfer_min: null,
      review: { score: hotel.rating, scale: 10, count: hotel.reviewCount }, // VERIFY scale
      room: { type: p.r.name, rooms: 1, sleeps: p.r.maxOccupancy, beds: 'missing', separate_beds: false, bathroom: bathroomFrom(p.r.name || '') },
      price: {
        nightly: p.total / win.nights,
        taxes_total: 0, // included in total (VERIFY)
        // Fees paid at the hotel; unknown when the rate lists no taxes/fees at all.
        fees_per_stay: excluded,
      },
      cancellation: { free: refundable, deadline: deadline ? String(deadline).slice(0, 10) : null },
      amenities: [],
      check_in: hotel.checkinCheckoutTimes?.checkin || null,
      check_out: hotel.checkinCheckoutTimes?.checkout || null,
    };
  });
}

export const liteapiStays = (apiKey: string, bookingUrl: string | null, allowUnlinked = false): StaySource => ({
  name: 'LiteAPI',
  sample: false,
  async search(brief: Brief, win: StayWindow, ctx: SourceContext) {
    const city = ctx.data.places.cities[brief.destination.value];
    const anchor = { lat: city.anchor_lat, lng: city.anchor_lng };
    if (!Number.isFinite(anchor.lat)) throw new Error(`LiteAPI: no anchor coordinates for ${city.name}`);
    const headers = { 'X-API-Key': apiKey, Accept: 'application/json', 'Content-Type': 'application/json' };

    const ask = async () => {
      const ok = await ctx.budget.allowCall('liteapi');
      if (!ok.ok) throw new BudgetRefused('LiteAPI', ok.reason!);
    };
    const limit = ctx.data.hotelsPerCall || 50;
    const stats: StayStats = { source: 'LiteAPI', check_in: win.check_in, check_out: win.check_out, query: 'radius', hotels: 0, with_coords: 0, rate_hotels: 0, rate_entries: 0, stays: 0 };
    const report = () => ctx.onStats?.(stats);
    const usable = (body: any) => (body?.data || []).filter((h: any) => Number.isFinite(h.latitude) && Number.isFinite(h.longitude));

    // 1. Hotels within 4 km of the anchor (radius in meters; S1 allows ≤ 30 min, so 4 km covers every stay that could pass).
    await ask();
    let content = await fetchJson(ctx.fetch, `${BASE}/data/hotels?latitude=${anchor.lat}&longitude=${anchor.lng}&radius=4000&limit=${limit}`, { headers }, ctx.timeoutMs);
    stats.hotels = (content?.data || []).length;
    let hotels: any[] = usable(content);
    // 2. Fallback, one more capped call: the city-wide query that Kamal's direct
    //    test proved works (countryCode + cityName), keeping the hotels nearest
    //    the anchor. Used only when the radius query gave nothing usable.
    if (!hotels.length) {
      stats.query = 'city';
      await ask();
      content = await fetchJson(ctx.fetch, `${BASE}/data/hotels?countryCode=${encodeURIComponent(city.country)}&cityName=${encodeURIComponent(city.name)}&limit=${Math.max(limit, 200)}`, { headers }, ctx.timeoutMs);
      stats.hotels += (content?.data || []).length;
      const d = (h: any) => (h.latitude - anchor.lat) ** 2 + (h.longitude - anchor.lng) ** 2;
      hotels = usable(content).sort((a: any, b: any) => d(a) - d(b)).slice(0, limit);
    }
    stats.with_coords = hotels.length;
    if (!hotels.length) { report(); return []; }
    // Resolve type ids to names only if some hotel needs it (uses the cache when warm).
    const needTypes = hotels.some((h) => !(typeof h.hotelType === 'string' && h.hotelType) && h.hotelTypeId !== undefined);
    const names = needTypes ? await hotelTypeNames(headers, ctx, ask) : new Map<number, string>();
    for (const h of hotels) h.typeName = hotelTypeName(h, names);

    await ask();
    const rates = await fetchJson(ctx.fetch, `${BASE}/hotels/rates`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        hotelIds: hotels.map((h) => h.id).slice(0, ctx.data.hotelsPerCall || 50),
        occupancies: [{ adults: brief.travelers.adults, children: brief.travelers.children }],
        currency: 'USD',
        guestNationality: 'US',
        checkin: win.check_in,
        checkout: win.check_out,
        timeout: Math.floor(ctx.timeoutMs / 1000) - 1,
      }),
    }, ctx.timeoutMs);
    const byHotel = new Map<string, any>((rates?.data || []).map((d: any) => [d.hotelId, d]));
    stats.rate_hotels = byHotel.size;
    stats.rate_entries = [...byHotel.values()].reduce((n, d: any) => n + (d.roomTypes || []).reduce((m: number, rt: any) => m + (rt.rates || []).length, 0), 0);
    const stays = hotels.flatMap((h) => (byHotel.has(h.id) ? mapLiteapiHotel(h, byHotel.get(h.id), brief, win, anchor, ctx.now, bookingUrl, allowUnlinked) : []));
    stats.stays = stays.length;
    report();
    return stays;
  },
});
