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

import { fetchJson, fetchJsonItems, HttpError } from '../http.ts';
import { heapTight, HEAP_GUARD } from '../mem.ts';
// @ts-ignore: plain JS module
import { anchorPoint, gatewayOf } from '../../src/curation/prefs.js';
import { styleWant, styleRank } from '../../src/curation/style.js';
import { minutesToAnchor, haversineKm as kmBetween } from '../geo.ts';
import { localDateIn } from '../time.ts';
import { BudgetRefused } from './types.ts';
import type { StaySource, Brief, StayWindow, SourceContext, RawStay, StayStats } from './types.ts';

const BASE = 'https://api.liteapi.travel/v3.0';
/** The fewest hotels the list call asks for (one call either way; only the priced pool is capped). */
const LIST_MIN = 200;
/** RESORT-1: the list length asked for when the trip is about a kind of stay (the priced pool is unchanged). */
const STYLE_LIST_MIN = 400;
const TYPES_TTL_MS = 24 * 3600 * 1000;
/** SPEED-1: the pause before the one retry of a 429 ("too many requests"). */
export const LITEAPI_BUSY_PAUSE_MS = 800;

// Hotel types rarely change: one call per server instance per day. The type
// name decides the S4 bathroom default (decision #39), so an id we can't
// resolve stays unknown instead of being guessed as "Hotel".
const KNOWN_TYPES: [number, string][] = [[204, 'Hotels']];
let typeCache: { at: number; names: Map<number, string> } | null = null;
// SPEED-1: windows searched side by side on a cold cache share one lookup (one call, as one at a time made).
let typeLookup: Promise<Map<number, string>> | null = null;
/** RESORT-2: the stay region's hotel lists, one call per area per search (the windows of a run share its ctx). */
const regionLists = new WeakMap<object, Map<string, Promise<any>>>();
/** RESORT-2: at most this many list calls a search on a resort trip (1 on any other trip, per window, as before). */
export const REGION_LISTS_MAX = 4;
/** The city's usual search: 4 km around its anchor. */
const USUAL_KM = 4;

export type Zone = { name: string; lat: number; lng: number; radius_km: number };
/**
 * RESORT-2 (Kamal: "for hotel API call uses the region"; asking for a resort must never return fewer hotels than not
 * asking): where a resort trip's hotels are listed. Its stay region's areas, the main one first; and the city's usual
 * search, unless an area already holds it or the city is not near the region. At most REGION_LISTS_MAX. null = not a
 * resort trip with a region of its own: one list, as before.
 */
export function stayZones(point: any, city: any): Zone[] | null {
  if (!point || !point.spread) return null;
  const areas: Zone[] = [{ name: point.name, lat: point.lat, lng: point.lng, radius_km: point.radius_km }, ...(point.more || [])];
  const usual = { name: '', lat: city.anchor_lat, lng: city.anchor_lng, radius_km: USUAL_KM };
  const km = (a: Zone) => kmBetween(a.lat, a.lng, usual.lat, usual.lng);
  const held = areas.slice(0, REGION_LISTS_MAX).some((a) => km(a) + USUAL_KM <= a.radius_km);
  const near = Math.min(...areas.map(km)) <= 30;
  return held || !near ? areas.slice(0, REGION_LISTS_MAX) : [...areas.slice(0, REGION_LISTS_MAX - 1), usual];
}

/** RESORT-2: the ride from the gateway airport, an estimate from coordinates (road ≈ 1.3 × the straight line, 45 km/h, 5 min to set off); null when far or over water for all we know. */
export function transferMin(from: any, lat: number, lng: number): number | null {
  if (!from || !Number.isFinite(from.lat) || !Number.isFinite(from.lng)) return null;
  const km = kmBetween(from.lat, from.lng, lat, lng) * 1.3;
  return km <= 90 ? Math.max(5, Math.round((5 + (km / 45) * 60) / 5) * 5) : null;
}
export function resetHotelTypeCache() {
  typeCache = null;
  typeLookup = null;
}

async function hotelTypeNames(headers: any, ctx: SourceContext, ask: () => Promise<void>): Promise<Map<number, string>> {
  if (typeCache && ctx.now - typeCache.at < TYPES_TTL_MS) return typeCache.names;
  if (typeLookup) return typeLookup;
  const lookup = (async () => {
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
  })();
  typeLookup = lookup;
  try { return await lookup; } finally { if (typeLookup === lookup) typeLookup = null; }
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

// ---- Loop 4: rooms, stay wishes, address (spec R25, R26, R29) ---------------

/**
 * R26: ceil(adults ÷ 2) rooms, one occupancy each, adults spread evenly and
 * each child put in the room with the fewest people so far.
 */
export function liteapiOccupancies(brief: Brief): { adults: number; children: number[] }[] {
  const adults = brief.travelers.adults;
  const rooms = Math.max(1, Math.ceil(adults / 2));
  const occ = Array.from({ length: rooms }, (_, i) => ({ adults: Math.floor(adults / rooms) + (i < adults % rooms ? 1 : 0), children: [] as number[] }));
  for (const age of brief.travelers.children || []) {
    const room = occ.reduce((best, o) => (o.adults + o.children.length < best.adults + best.children.length ? o : best), occ[0]);
    room.children.push(age);
  }
  return occ;
}

/** R25 breakfast from the board: BB / HB / FB / AI (or "breakfast" in its name) = yes, RO / "Room only" = no, else not stated. */
export function breakfastState(rate: any): 'yes' | 'no' | 'unknown' {
  const board = String(rate?.boardType || '').toUpperCase();
  const name = String(rate?.boardName || '').toLowerCase();
  if (['BB', 'HB', 'FB', 'AI'].includes(board) || /breakfast/.test(name)) return 'yes';
  if (board === 'RO' || /room only/.test(name)) return 'no';
  return 'unknown';
}

/**
 * Roadmap #20: the meal plan in LiteAPI's own words (`boardName`, e.g. "Breakfast
 * Included", "Room Only"), or null when no rate names it. Rooms with different
 * boards list each once ("Room Only / Breakfast Included"). Never a code like "BI".
 */
export function boardText(rates: any[]): string | null {
  const names = [...new Set((rates || []).map((r: any) => String(r?.boardName || '').trim()).filter(Boolean))];
  return names.length ? names.join(' / ') : null;
}

/**
 * R25 separate beds from the room name: "Twin", "2 beds", "two double" = yes;
 * "Double", "King", "Queen" alone = no; both ("Double or Twin") or neither =
 * not stated. "1 Twin" is one bed, so it says nothing.
 */
export function separateBedsState(roomName: string): 'yes' | 'no' | 'unknown' {
  const n = String(roomName || '').toLowerCase();
  const two = /\b(?:2|two)\s+(?:beds?|singles?|single beds?|doubles?|double beds?|twins?|twin beds?)\b/.test(n);
  const twin = /\btwin\b/.test(n) && !/\b(?:1|one)\s+twin\b/.test(n);
  const big = /\b(?:double|king|queen)\b/.test(n.replace(/\b(?:2|two)\s+doubles?\b/g, ''));
  if ((two || twin) && big) return 'unknown';
  if (two || twin) return 'yes';
  if (big) return 'no';
  return 'unknown';
}

/** R29: the source's district, else its street address, never the city name alone. */
export const stayArea = (hotel: any) => hotel.district || hotel.address || 'Address not listed';

/** A wish is yes only if every room's rate says so; no if any says no. */
function allRates(states: string[]): 'yes' | 'no' | 'unknown' {
  if (states.includes('no')) return 'no';
  return states.every((x) => x === 'yes') ? 'yes' : 'unknown';
}

type Occ = { adults: number; children: number[] };
type RoomOption = { rates: any[]; total: number; via: 'one_room' | 'occupancy_number' | 'counts' | 'offer_total' };
const usableRate = (r: any) => r.retailRate && r.retailRate.total && r.retailRate.total[0];
const rateTotal = (r: any) => Number(r.retailRate.total[0].amount);
/** STAY-1 (Kamal: "remove rule 3"): a rate that doesn't state how many it sleeps (absent or 0) is kept; a stated one too small isn't. */
const statesSize = (r: any) => Number(r.maxOccupancy) > 0;
const sleeps = (r: any, o: Occ) => !statesSize(r) || Number(r.maxOccupancy) >= o.adults + o.children.length;
/** The first of `rates` that fits, one that states its capacity before one that doesn't; its index, or -1. */
const firstFit = (rates: any[], fits: (r: any) => boolean) => { const i = rates.findIndex((r) => statesSize(r) && fits(r)); return i >= 0 ? i : rates.findIndex(fits); };

/**
 * L7-T3: one room type's rates → the options with one rate per requested room.
 *   (a) LiteAPI tags each rate with `occupancyNumber` (1-based) in a
 *       multi-room answer: room i takes the rate tagged i (as since Loop 4).
 *   (b) No `occupancyNumber`, but each rate says `adultCount` (and
 *       `childCount`): match rooms to rates by those counts, each rate used
 *       once, within one board and cancellation type, cheapest first; the
 *       price is the sum of those rates (each is one room's price).
 *   (c) No occupancy info at all: accepted only when there is exactly one rate
 *       per room and the room type's `offerRetailRate` equals their sum, i.e.
 *       the price shown is for all the rooms.
 * Anything else is dropped (and counted as multi_room_missing): never one
 * room's price taken for several rooms.
 */
export function multiRoomOptions(rt: any, occ: Occ[]): RoomOption[] {
  const rates = (rt?.rates || []).filter(usableRate);
  if (!rates.length) return [];
  const offer = Number(rt.offerRetailRate?.amount);
  const hasOffer = Number.isFinite(offer) && offer > 0;
  if (rates.some((r: any) => r.occupancyNumber != null)) {
    const per = occ.map((o, i) => rates[firstFit(rates, (r: any) => (r.occupancyNumber ?? 1) === i + 1 && sleeps(r, o))]);
    if (per.some((r) => !r)) return []; // no offer for the full set of rooms: not shown
    return [{ rates: per, total: hasOffer ? offer : per.reduce((t: number, r: any) => t + rateTotal(r), 0), via: 'occupancy_number' }];
  }
  if (rates.every((r: any) => r.adultCount != null && Number.isFinite(Number(r.adultCount)))) {
    const groups = new Map<string, any[]>();
    for (const r of rates) {
      const k = `${r.boardType || ''}|${r.cancellationPolicies?.refundableTag || ''}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(r);
    }
    const out: RoomOption[] = [];
    for (const group of groups.values()) {
      const left = [...group].sort((a, b) => rateTotal(a) - rateTotal(b));
      const per = occ.map((o) => {
        const i = firstFit(left, (r) => Number(r.adultCount) === o.adults && Number(r.childCount || 0) === o.children.length && sleeps(r, o));
        return i < 0 ? null : left.splice(i, 1)[0];
      });
      if (per.every(Boolean)) out.push({ rates: per, total: per.reduce((t: number, r: any) => t + rateTotal(r), 0), via: 'counts' });
    }
    return out;
  }
  if (rates.length === occ.length && hasOffer) {
    const sum = rates.reduce((t: number, r: any) => t + rateTotal(r), 0);
    // Biggest share to the biggest rate, so every room's share fits.
    const bySize = [...rates].sort((a: any, b: any) => (b.maxOccupancy || 0) - (a.maxOccupancy || 0));
    const order = occ.map((o, i) => ({ o, i })).sort((a, b) => b.o.adults + b.o.children.length - (a.o.adults + a.o.children.length));
    const per: any[] = [];
    order.forEach(({ o, i }, k) => { per[i] = sleeps(bySize[k], o) ? bySize[k] : null; });
    if (per.every(Boolean) && Math.abs(offer - sum) <= Math.max(1, 0.01 * sum)) return [{ rates: per, total: offer, via: 'offer_total' }];
  }
  return [];
}

/**
 * The bookable options in one hotel's rates for the requested rooms. One room:
 * each rate that sleeps the party. Several rooms (R26): a room type offering a
 * rate for every occupancy, each sleeping its share (multiRoomOptions). Never
 * one room's price × N.
 */
export function roomOptions(rates: any, occ: Occ[]): RoomOption[] {
  if (occ.length === 1) {
    return (rates?.roomTypes || []).flatMap((rt: any) => (rt.rates || []).filter((r: any) => usableRate(r) && sleeps(r, occ[0])).map((r: any) => ({ rates: [r], total: rateTotal(r), via: 'one_room' as const })));
  }
  return (rates?.roomTypes || []).flatMap((rt: any) => multiRoomOptions(rt, occ));
}

/**
 * L7-T3 counts for one rates answer (several rooms only): hotels that had
 * rates but no option for all the rooms together, and hotels kept only by the
 * fallbacks (b) or (c) above. Logged per stay window.
 */
export function multiRoomCounts(byHotel: Map<string, any>, occ: Occ[]): { missing: number; fallback: number } {
  const n = { missing: 0, fallback: 0 };
  for (const d of byHotel.values()) { const k = multiRoomState(d, occ); if (k) n[k] += 1; }
  return n;
}

/** One hotel's part of multiRoomCounts (MEM-1: counted as each hotel's rates arrive, then the rates are let go). */
export function multiRoomState(d: any, occ: Occ[]): 'missing' | 'fallback' | null {
  if (occ.length < 2) return null;
  if (!(d.roomTypes || []).some((rt: any) => (rt.rates || []).some(usableRate))) return null;
  const opts = roomOptions(d, occ);
  if (!opts.length) return 'missing';
  return opts.some((o) => o.via === 'occupancy_number') ? null : 'fallback';
}

/**
 * MEM-1: the guards on reading a rates answer (item by item, lib/json-items.ts). maxBytes: past it the rest of that
 * answer is not read; maxHotelBytes: one hotel's rates bigger than this are skipped (counted), never parsed; heapFrac:
 * the heap past this share of its limit stops the read (lib/mem.ts). What was read is always kept. Tests shrink them.
 */
export const RATES_LIMITS = { maxBytes: 96 * 1048576, maxHotelBytes: 8 * 1048576, heapFrac: HEAP_GUARD };

/** One hotel's rates → up to two raw stays: the cheapest option, and the cheapest refundable one. */
// hotelTz: the hotel's IANA zone (the city's airport zone; LiteAPI's content gives none),
// so a free-cancellation deadline reads as the hotel's local date (roadmap #20).
export function mapLiteapiHotel(hotel: any, rates: any, brief: Brief, win: StayWindow, anchor: { lat: number; lng: number }, now: number, bookingUrl: string | null, allowUnlinked = false, hotelTz: string | null = null, areas: { name: string; lat: number; lng: number }[] | null = null, gateway: any = null): RawStay[] {
  const occ = liteapiOccupancies(brief);
  const refundable = (o: any) => o.rates.every((r: any) => r.cancellationPolicies?.refundableTag === 'RFN');
  const every = roomOptions(rates, occ).sort((a: any, b: any) => a.total - b.total);
  // STAY-1: a hotel with any option that states its capacity is shown by those; else by the ones that don't say.
  const stated = every.filter((o: any) => o.rates.every(statesSize));
  const options = stated.length ? stated : every;
  const picks = [options[0], options.find(refundable)].filter(Boolean);
  const unique = [...new Set(picks)];
  // RESORT-1: a trip spread over an island or a coast is measured to the nearest of its stay areas (RESORT-2: never checked or ranked by it).
  const near = areas && areas.length ? areas.map((a) => ({ ...a, km: kmBetween(hotel.latitude, hotel.longitude, a.lat, a.lng) })).sort((x, y) => x.km - y.km)[0] : null;
  const toAnchor = minutesToAnchor(hotel.latitude, hotel.longitude, near ? near.lat : anchor.lat, near ? near.lng : anchor.lng);
  return unique.map((p: any, i: number) => {
    const first = p.rates[0];
    const excluded = p.rates.some((r: any) => Array.isArray(r.retailRate.taxesAndFees))
      ? p.rates.flatMap((r: any) => r.retailRate.taxesAndFees || []).filter((f: any) => f.included === false).reduce((s: number, f: any) => s + Number(f.amount || 0), 0)
      : undefined;
    const isRfn = refundable(p);
    // Roadmap #20: the first time a charge applies (cancelTime, with its own `timezone`, "GMT" in
    // the real responses), as the hotel's local date of the last free minute before it.
    const firstCharge = isRfn ? p.rates.flatMap((r: any) => r.cancellationPolicies.cancelPolicyInfos || [])
      .filter((c: any) => c && c.cancelTime)
      .sort((a: any, b: any) => String(a.cancelTime).replace(' ', 'T').localeCompare(String(b.cancelTime).replace(' ', 'T')))[0] : null;
    const deadline = firstCharge ? localDateIn(String(firstCharge.cancelTime), hotelTz, { zone: firstCharge.timezone, lastFree: true }) : null;
    const link = bookingUrl ? fillTemplate(bookingUrl, {
      hotelId: hotel.id, checkin: win.check_in, checkout: win.check_out,
      adults: String(brief.travelers.adults), children: brief.travelers.children.join(','),
    }) : null;
    const name = first.name || '';
    return {
      id: `la-${hotel.id}-${i === 0 ? 'low' : 'rfn'}`,
      hotel_id: hotel.id, // R43 (PM-9): match the refundable offer at the same hotel
      kind: 'stay',
      source: 'LiteAPI',
      price_type: 'live_quote',
      retrieved_at: new Date(now).toISOString(),
      expires_at: null,
      currency: first.retailRate.total[0].currency || 'USD',
      item_url: link,
      search_url: null,
      unlinked_test_mode: !link && allowUnlinked,
      name: hotel.name,
      type: hotel.typeName || 'missing',
      // Hotel class as LiteAPI lists it (/data/hotels `stars`, already in the response; spec R21). 0 or absent = not listed.
      stars: Number(hotel.stars) > 0 ? Number(hotel.stars) : null,
      area: stayArea(hotel),
      lat: hotel.latitude,
      lng: hotel.longitude,
      to_anchor: toAnchor,
      ...(near ? { near_area: { name: '' } } : {}), // its own area is judged from its listing (lib/hotel-stories.ts), never from the AI's point
      ...(p.rates.every((r: any) => String(r?.boardType || '').toUpperCase() === 'AI') ? { board_all_inclusive: true } : {}),
      terrain_note: 'Itinera estimate from the map',
      airport_transfer_min: near ? transferMin(gateway, hotel.latitude, hotel.longitude) : null,
      review: { score: hotel.rating, scale: 10, count: hotel.reviewCount }, // VERIFY scale
      room: {
        // "2 rooms · Standard Twin Room" (R26); the price below is for all of them.
        type: occ.length > 1 ? `${occ.length} rooms · ${name}` : name,
        rooms: occ.length,
        sleeps: p.rates.every(statesSize) ? p.rates.reduce((t: number, r: any) => t + Number(r.maxOccupancy), 0) : 'missing',
        beds: 'missing',
        separate_beds: false,
        bathroom: bathroomFrom(name),
      },
      price: {
        nightly: p.total / win.nights,
        taxes_total: 0, // included in total (VERIFY)
        // Fees paid at the hotel; unknown when the rate lists no taxes/fees at all.
        fees_per_stay: excluded,
      },
      cancellation: { free: isRfn, deadline },
      // Roadmap #20: the meal plan as LiteAPI words it; null drops the row.
      board: boardText(p.rates),
      amenities: [],
      // R25: what LiteAPI's rates say; everything else is not stated (never "no").
      wish_states: {
        breakfast: allRates(p.rates.map(breakfastState)),
        separate_beds: allRates(p.rates.map((r: any) => separateBedsState(r.name))),
        parking: 'unknown', pets: 'unknown', crib: 'unknown', accessibility: 'unknown', kitchen: 'unknown', ac: 'unknown',
      },
      // Roadmap #5: the street address for "Send to my partner" and the calendar (area stays the district).
      address: typeof hotel.address === 'string' && hotel.address.trim() ? hotel.address.trim() : null,
      check_in: hotel.checkinCheckoutTimes?.checkin || null,
      check_out: hotel.checkinCheckoutTimes?.checkout || null,
      // Decision #71: the hotel's own photo and description, already in /data/hotels (no extra call).
      photo: { main: hotel.main_photo || null, thumb: hotel.thumbnail || null, credit: 'LiteAPI' },
      description: hotel.hotelDescription || null,
    };
  });
}

export const liteapiStays = (apiKey: string, bookingUrl: string | null, allowUnlinked = false): StaySource => ({
  name: 'LiteAPI',
  sample: false,
  async search(brief: Brief, win: StayWindow, ctx: SourceContext) {
    const city = ctx.data.places.cities[brief.destination.value];
    // Loop 10 (R65): the area the traveler named, else the city's anchor (coordinates from places.json).
    const point = anchorPoint(ctx.data.places, brief);
    const anchor = point ? { lat: point.lat, lng: point.lng } : { lat: city.anchor_lat, lng: city.anchor_lng };
    if (!Number.isFinite(anchor.lat)) throw new Error(`LiteAPI: no anchor coordinates for ${city.name}`);
    const headers = { 'X-API-Key': apiKey, Accept: 'application/json', 'Content-Type': 'application/json' };

    const ask = async () => {
      const ok = await ctx.budget.allowCall('liteapi');
      if (!ok.ok) throw new BudgetRefused('LiteAPI', ok.reason!);
    };
    // Kamal #72: a wider pool (default 200 hotels within 4 km), priced in batches of
    // hotelsPerCall (50), so a city isn't the same 50 hotels every time.
    const batch = ctx.data.hotelsPerCall || 50;
    const limit = Math.max(batch, ctx.data.hotelsPerSearch || batch);
    const stats: StayStats = { source: 'LiteAPI', check_in: win.check_in, check_out: win.check_out, query: 'radius', hotels: 0, with_coords: 0, rate_hotels: 0, rate_entries: 0, stays: 0, retries: 0, pool: limit, rate_calls: 0 };
    // PM-11: one automatic retry for a call that times out, inside this window's
    // time budget (two provider timeouts). Each try goes through the cost guard.
    // If the retry fails too, the error names LiteAPI.
    // SPEED-1: a 2-city search keeps up to 2 windows in flight (as a 1-city search always has); a
    // "too many requests" answer (429) gets that same one retry, after a short pause. Any other
    // error is not retried (it would fail the same way).
    const windowStarted = Date.now();
    const windowBudgetMs = 2 * ctx.timeoutMs;
    const call = async <T = any>(url: string, init: any, what: string, read: (ms: number) => Promise<T> = (ms) => fetchJson(ctx.fetch, url, init, ms)): Promise<T> => {
      await ask();
      try {
        return await read(ctx.timeoutMs);
      } catch (e: any) {
        const busy = e instanceof HttpError && e.status === 429;
        const pause = busy ? LITEAPI_BUSY_PAUSE_MS : 0;
        const left = windowStarted + windowBudgetMs - Date.now() - pause;
        if (!(e instanceof HttpError && (e.status === 0 || busy)) || left < Math.min(1000, ctx.timeoutMs / 2)) throw e;
        stats.retries = (stats.retries || 0) + 1;
        if (pause) await new Promise((r) => setTimeout(r, pause));
        await ask();
        try {
          return await read(Math.min(ctx.timeoutMs, left));
        } catch (e2: any) {
          if (e2 instanceof HttpError && e2.status === 0) throw new Error(`LiteAPI timed out twice (${what})`);
          throw e2;
        }
      }
    };
    const report = () => { ctx.onStats?.(stats); ctx.tally?.(stats); };
    const usable = (body: any) => (body?.data || []).filter((h: any) => Number.isFinite(h.latitude) && Number.isFinite(h.longitude));

    // 1. Hotels within 4 km of the anchor (radius in meters; S1 allows ≤ 30 min, so 4 km covers every stay that could pass).
    // The list asks for at least 200 hotels even when fewer are priced (2-city: 100): which hotels LiteAPI
    // sends for a smaller limit is its own order, so the nearest `limit` of a wider list keeps the pool
    // the same from run to run (Kamal: "ensure the hotels are consistent"). Same one call; no rates added.
    // HOTEL-1: a stay area the AI read ("the suburbs", "near the beach") sets the same call's radius around its point
    // (LiteAPI's own latitude/longitude/radius); "away from the centre" drops the hotels inside the core here.
    const radiusM = point && (point as any).ai ? Math.round(Math.min(30, Math.max(0.5, (point as any).radius_km)) * 1000) : 4000;
    const coreKm = point && (point as any).ai && (point as any).avoid_core_km > 0 ? (point as any).avoid_core_km : 0;
    if (point && (point as any).ai) stats.radius_m = radiusM;
    // RESORT-1: a trip about a kind of stay asks for a longer list (same call), so its resorts are in it. RESORT-2: a stay
    // region is one list per area (LiteAPI has no region search: its placeId is a 1 km point, so radius per area it is).
    const want = styleWant(brief);
    const listMax = Math.max(limit, want ? STYLE_LIST_MIN : LIST_MIN);
    const areas = stayZones(point, city);
    const list = (a: { lat: number; lng: number }, m: number) => call(`${BASE}/data/hotels?latitude=${a.lat}&longitude=${a.lng}&radius=${m}&limit=${listMax}`, { headers }, 'hotels');
    let content: any;
    if (areas) {
      // RESORT-2: one list per area, merged (no hotel twice). Asked once per search: the stay windows share the answers.
      // One failing is never fatal while another answered.
      stats.areas = areas.length;
      const lists = regionLists.get(ctx) || new Map<string, Promise<any>>();
      regionLists.set(ctx, lists);
      const zone = (a: Zone) => {
        const m = Math.round(Math.min(30, Math.max(1, a.radius_km)) * 1000);
        const k = `${a.lat},${a.lng},${m}`;
        if (!lists.has(k)) { const p = list(a, m); p.catch(() => {}); lists.set(k, p); }
        return lists.get(k)!;
      };
      const got = await Promise.allSettled(areas.map(zone));
      const bad = got.filter((x) => x.status === 'rejected') as PromiseRejectedResult[];
      if (bad.length === got.length) throw bad[0].reason;
      for (const b of bad) console.warn(`LiteAPI stay area: ${b.reason?.message || b.reason}`);
      const ids = new Set<any>();
      const data: any[] = [];
      for (const g of got) if (g.status === 'fulfilled') for (const h of (g.value?.data || [])) if (!ids.has(h.id)) { ids.add(h.id); data.push({ ...h }); }
      content = { data };
    } else content = await list(anchor, radiusM);
    stats.hotels = (content?.data || []).length;
    const outsideCore = (h: any) => !coreKm || kmBetween(h.latitude, h.longitude, city.anchor_lat, city.anchor_lng) >= coreKm;
    const inArea = (body: any) => usable(body).filter(outsideCore);
    // Nearest first, so the first rates batches cover the hotels most likely to pass S1.
    const distTo = (h: any, at: { lat: number; lng: number }) => (h.latitude - at.lat) ** 2 + ((h.longitude - at.lng) * Math.cos((at.lat * Math.PI) / 180)) ** 2;
    const dist = (h: any) => (areas ? Math.min(...areas.map((a) => distTo(h, a))) : distTo(h, anchor));
    // RESORT-1: the hotels the source itself types as the kind wanted are priced first, so none is cut for being far out.
    let typeNames: Map<number, string> | null = null;
    const typesFor = async (hs: any[]) => {
      if (typeNames) return typeNames;
      const need = hs.some((h) => !(typeof h.hotelType === 'string' && h.hotelType) && h.hotelTypeId !== undefined);
      typeNames = need ? await hotelTypeNames(headers, ctx, ask) : new Map<number, string>();
      return typeNames;
    };
    if (want) { const all = inArea(content); const names = await typesFor(all); for (const h of all) h.typeName = hotelTypeName(h, names); }
    const ofKind = (h: any) => (want ? styleRank({ type: h.typeName }, want.kind) : 0);
    const order = (a: any, b: any) => ofKind(b) - ofKind(a) || dist(a) - dist(b) || String(a.id).localeCompare(String(b.id));
    let hotels: any[] = inArea(content).sort(order).slice(0, limit);
    // 2. Fallback, one more capped call: the city-wide query that Kamal's direct
    //    test proved works (countryCode + cityName), keeping the hotels nearest
    //    the anchor. Used only when the radius query gave nothing usable.
    if (!hotels.length) {
      stats.query = 'city';
      content = await call(`${BASE}/data/hotels?countryCode=${encodeURIComponent(city.country)}&cityName=${encodeURIComponent(city.name)}&limit=${Math.max(limit, LIST_MIN)}`, { headers }, 'hotels');
      stats.hotels += (content?.data || []).length;
      hotels = inArea(content).sort(order).slice(0, limit);
    }
    if (!hotels.length && point && (point as any).ai) stats.area_empty = true; // said honestly: the source has no hotel there
    stats.with_coords = hotels.length;
    if (!hotels.length) { report(); return []; }
    // Resolve type ids to names only if some hotel needs it (uses the cache when warm).
    const names = await typesFor(hotels);
    for (const h of hotels) h.typeName = hotelTypeName(h, names);

    // Kamal #72: rates in batches of `batch` hotels, one call at a time (parallel hotel
    // searches made the LiteAPI sandbox fail, #66; SPEED-1: a run keeps at most
    // ITINERA_STAYS_CONCURRENCY windows in flight, so at most that many calls). Every batch goes through the cost
    // guard; if the daily cap refuses a later batch, the batches already priced are kept.
    // Roadmap #20: the hotel's zone, from the city's airport (fixtures/airports.json `tz`).
    // RESORT-2: the gateway airport is for the flights; of the hotels it only gives the transfer estimate (and the zone the stays share).
    const gate = gatewayOf(brief);
    const gateway = areas ? (gate && ctx.data.airports && ctx.data.airports[gate.airport]) || gate || (ctx.data.airports && ctx.data.airports[city.airport]) || null : null;
    const hotelTz: string | null = (gate && gate.tz) || (city.airport && ctx.data.airports && ctx.data.airports[city.airport] && ctx.data.airports[city.airport].tz) || null;
    // MEM-1: each hotel's rates are mapped to its (at most 2) stays as they arrive and then let go: the answers are
    // read item by item (lib/json-items.ts), never held whole, so a big answer can't exhaust the heap (rev 00232–00241
    // died parsing them). Same stays as before: the same rates reach mapLiteapiHotel, one hotel at a time.
    const occ = liteapiOccupancies(brief);
    const byId = new Map<string, any>(hotels.map((h) => [h.id, h]));
    const staysOf = new Map<string, RawStay[]>();
    const mr = { missing: 0, fallback: 0 };
    let rateBytes = 0;
    const take = (d: any) => {
      const h = d && byId.get(d.hotelId);
      if (!h || staysOf.has(d.hotelId)) return; // each hotel once (a retried answer repeats the first ones)
      stats.rate_entries += (d.roomTypes || []).reduce((m: number, rt: any) => m + (rt.rates || []).length, 0);
      const k = multiRoomState(d, occ);
      if (k) mr[k] += 1;
      staysOf.set(d.hotelId, mapLiteapiHotel(h, d, brief, win, anchor, ctx.now, bookingUrl, allowUnlinked, hotelTz, areas, gateway));
    };
    const limits = { maxBytes: RATES_LIMITS.maxBytes, maxItemBytes: RATES_LIMITS.maxHotelBytes, stop: () => heapTight(RATES_LIMITS.heapFrac) };
    for (let i = 0; i < hotels.length; i += batch) {
      let got;
      const url = `${BASE}/hotels/rates`;
      const init = {
        method: 'POST',
        headers,
        body: JSON.stringify({
          hotelIds: hotels.slice(i, i + batch).map((h) => h.id),
          occupancies: occ, // R26: one per room, ceil(adults ÷ 2) rooms
          currency: 'USD',
          guestNationality: 'US',
          checkin: win.check_in,
          checkout: win.check_out,
          timeout: Math.floor(ctx.timeoutMs / 1000) - 1,
        }),
      };
      try {
        got = await call(url, init, 'rates', (ms) => fetchJsonItems(ctx.fetch, url, init, ms, 'data', take, limits));
      } catch (e: any) {
        if (i > 0 && e instanceof BudgetRefused) { stats.rates_capped = true; break; }
        // MEM-1: a slow answer (timed out, after its one retry) keeps the hotels already priced, when there are any.
        const slow = (e instanceof HttpError && e.status === 0) || /timed out twice/.test(String(e?.message || ''));
        if (slow && staysOf.size) { stats.rates_cut = 'time'; console.warn(`LiteAPI rates ${win.check_in}→${win.check_out}: a rates answer timed out; kept the ${staysOf.size} hotels already priced`); break; }
        throw e;
      }
      stats.rate_calls = (stats.rate_calls || 0) + 1;
      rateBytes += got.bytes;
      if (got.skipped) stats.rates_skipped = (stats.rates_skipped || 0) + got.skipped;
      if (got.cut) {
        // Keep what was read and finish the search; the later batches are not asked for (the heap or the answer is at its limit).
        stats.rates_cut = got.cut;
        console.warn(`LiteAPI rates ${win.check_in}→${win.check_out}: answer cut (${got.cut}) after ${got.items} hotels, ${Math.round(got.bytes / 1048576)} MB; kept what was read`);
        break;
      }
    }
    if (rateBytes) stats.rates_mb = Math.round(rateBytes / 104857.6) / 10;
    stats.rate_hotels = staysOf.size;
    const stays = hotels.flatMap((h) => staysOf.get(h.id) || []);
    stats.stays = stays.length;
    // L7-T3: several rooms never fail silently: count hotels with rates but none for all the rooms.
    if (occ.length > 1) Object.assign(stats, { rooms: occ.length, multi_room_missing: mr.missing, multi_room_fallback: mr.fallback });
    report();
    return stays;
  },
});

// ---- Decision #78: one hotel's details (GET /data/hotel), on tap only -------------------
//
// GET /data/hotel?hotelId=… (header X-API-Key) answers { data: { checkinCheckoutTimes:
// { checkin_start, checkin_end, checkout, … }, rooms: [{ roomName, bedTypes: [{ quantity,
// bedType, bedSize }], bedRelation }], … } } (docs.nuitee.com/reference/get_data-hotel;
// times as "03:00 PM"). We keep only what the page shows: the check-in and check-out
// times as "HH:MM", and the bed types per room name. Called by lib/hotel-details.ts.

export const liteapiHotelUrl = (hotelId: string) => `${BASE}/data/hotel?hotelId=${encodeURIComponent(hotelId)}&timeout=4`;

/** "03:00 PM" / "15:00" / "15:00:00" → "15:00"; anything else → null (never guessed). */
export function clock24(v: unknown): string | null {
  const t = typeof v === 'string' ? v.trim() : '';
  const m = /^(\d{1,2}):(\d\d)(?::\d\d)?\s*([AaPp][Mm])?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0);
  } else if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** One bed type in LiteAPI's words: "Double bed", "2 Single beds", "2 × Large bed (King size)". */
function bedWords(b: any): string {
  const type = typeof b?.bedType === 'string' ? b.bedType.trim() : '';
  if (!type) return '';
  const q = Number(b.quantity);
  if (!(q > 1)) return type;
  return /\bbed$/i.test(type) ? `${q} ${type}s` : `${q} × ${type}`;
}

/** A room's beds as one line: "Double bed", "Large bed (King size) or 2 Single beds"; '' when none listed. */
export function roomBeds(room: any): string {
  const parts = [...new Set((Array.isArray(room?.bedTypes) ? room.bedTypes : []).map(bedWords).filter(Boolean))];
  if (!parts.length) return '';
  return parts.join(String(room.bedRelation).toUpperCase() === 'OR' ? ' or ' : ' and ');
}

export type HotelImage = { url: string; caption?: string };
export type HotelDetails = { hotel_id: string; v?: number; check_in?: string; check_out?: string; rooms?: { name: string; beds: string; size_m2?: number }[]; bed_types?: string[]; images?: HotelImage[]; images_sent?: number };
/**
 * HOTEL-2: the shape of a details answer; one cached in an older shape is fetched again once. COUNT-1 (v3): the answer
 * keeps how many photos LiteAPI sent (images_sent), so "the supplier has one photo" can be told from a short answer.
 */
export const HOTEL_DETAILS_VERSION = 3;
/** HOTEL-2: photos kept per hotel (a card shows up to 5, Details up to 12). */
export const HOTEL_IMAGES_MAX = 12;

/** A photo URL we may draw: https only, no quotes, spaces or angle brackets. */
const imageUrl = (v: unknown): string => {
  const t = typeof v === 'string' ? v.trim() : '';
  return /^https:\/\/[^\s"'<>]{4,500}$/.test(t) ? t : '';
};

/**
 * HOTEL-2: the hotel's photos from /data/hotel (`hotelImages`: [{ url, urlHd, caption, order, defaultImage }],
 * docs.nuitee.com/reference/get_data-hotel): the default first, then by `order`; else `main_photo`. Same call, no extra cost.
 */
export function hotelImages(d: any): HotelImage[] {
  const list: any[] = Array.isArray(d?.hotelImages) ? d.hotelImages : [];
  const ord = (x: any) => (Number.isFinite(Number(x?.order)) && x?.order !== null ? Number(x.order) : 1e6);
  const sorted = list.map((x, i) => ({ x, i })).sort((a, b) => Number(b.x?.defaultImage === true) - Number(a.x?.defaultImage === true) || ord(a.x) - ord(b.x) || a.i - b.i);
  const out: HotelImage[] = [];
  const seen = new Set<string>();
  const add = (url: string, caption: unknown) => {
    if (!url || seen.has(url) || out.length >= HOTEL_IMAGES_MAX) return;
    seen.add(url);
    const c = typeof caption === 'string' ? caption.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    out.push(c ? { url, caption: c } : { url });
  };
  for (const { x } of sorted) add(imageUrl(x?.urlHd) || imageUrl(x?.url), x?.caption);
  if (!out.length) add(imageUrl(d?.main_photo), '');
  return out;
}

/** A room's size in m², from roomSizeSquare and roomSizeUnit (m2, or square feet converted); null when not given. */
export function roomSizeM2(r: any): number | null {
  const n = Number(r?.roomSizeSquare);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = String(r?.roomSizeUnit || 'm2').toLowerCase();
  const m2 = /ft|feet/.test(unit) ? n * 0.0929 : /m/.test(unit) ? n : null;
  return m2 !== null && m2 >= 5 && m2 <= 1000 ? Math.round(m2) : null;
}

/** /data/hotel → the fields we show. A field LiteAPI doesn't give is left out (never "unknown"). */
export function mapHotelDetails(hotelId: string, body: any): HotelDetails {
  const d = body?.data || {};
  const t = d.checkinCheckoutTimes || {};
  const out: HotelDetails = { hotel_id: hotelId, v: HOTEL_DETAILS_VERSION };
  const checkIn = clock24(t.checkin_start) || clock24(t.checkin);
  const checkOut = clock24(t.checkout);
  if (checkIn) out.check_in = checkIn;
  if (checkOut) out.check_out = checkOut;
  const all: any[] = Array.isArray(d.rooms) ? d.rooms : [];
  const rooms = all
    .map((r) => { const size = roomSizeM2(r); return { name: typeof r?.roomName === 'string' ? r.roomName.trim().slice(0, 120) : '', beds: roomBeds(r), ...(size ? { size_m2: size } : {}) }; })
    .filter((r) => r.name && (r.beds || r.size_m2))
    .slice(0, 60);
  if (rooms.length) out.rooms = rooms;
  const types = [...new Set(all.flatMap((r) => (Array.isArray(r?.bedTypes) ? r.bedTypes : []))
    .map((b: any) => (typeof b?.bedType === 'string' ? b.bedType.trim() : '')).filter(Boolean))] as string[];
  if (types.length) out.bed_types = types.slice(0, 6);
  const images = hotelImages(d);
  if (images.length) out.images = images;
  out.images_sent = Array.isArray(d.hotelImages) ? d.hotelImages.length : 0;
  return out;
}
