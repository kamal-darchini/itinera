// Two trip shapes end to end, as a traveler would meet them (Kamal, 2026-12-16): (1) flight only, round trip and one
// way; (2) several stays and flights with a train hop. Chat text → the AI reading (stubbed Claude) → the brief → the
// units searched → the plans → what the page draws → a chat edit → only the changed parts searched again.
// No network: Claude, Ignav and LiteAPI are stubs (synthetic fares for any route, the recorded hotels moved to each
// stop's centre). No paid call.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { validateBrief } from '../../lib/validate.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { resetLearnedForTests, mergeLearned } from '../../lib/places-learned.ts';
import { resetStoriesForTests } from '../../lib/hotel-stories.ts';
import { resetHotelTypeCache } from '../../lib/providers/liteapi.ts';
import { toTrip } from '../../src/trip/model.js';
import { setBriefField } from '../../src/intake/parse.js';
import { tripBar } from '../../src/curation/trip-bar.js';
import { multiTripDays, multiHandoffBlocks, beforeYouGo } from '../../src/curation/handoff.js';
import { planBlocks } from '../../src/trip/blocks.js';
import { multiBookPanel, multiBreakdown, multiPlanHeader } from '../../src/trip/present.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const MIN = 60_000;
const OW = 'https://ignav.com/api/fares/one-way';
const RT = 'https://ignav.com/api/fares/round-trip';
const RATES = 'https://api.liteapi.travel/v3.0/hotels/rates';
const ENV = { ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_RESULT_CACHE_MIN: '0', ITINERA_PART_CACHE_MIN: '180' };
const BOOK = { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' };
beforeEach(() => { resetLearnedForTests(); resetStoriesForTests(); resetHotelTypeCache(); });

// ---- Stubs -------------------------------------------------------------------------------------------------------
const BARCELONA = {
  kind: 'city', found: true, ask: '', name: 'Barcelona', reading: '', country: 'ES', own_airport: true, airport: 'BCN', airport_city: 'Barcelona', search_code: '',
  airport_tz: 'Europe/Madrid', airport_lat: 41.2971, airport_lng: 2.0785, ground_minutes: 0, ground_mode: 'none', airport_why: '', airports_compared: '', other_airports: [],
  airports_ask_as: ASK_DEFAULT(), center: 'Gothic Quarter', center_lat: 41.3833, center_lng: 2.1777, center_aliases: ['old town', 'city center'],
  areas: [{ name: 'Gothic Quarter', lat: 41.3833, lng: 2.1777 }, { name: 'Eixample', lat: 41.3917, lng: 2.1649 }, { name: 'El Born', lat: 41.3851, lng: 2.1834 }],
  aliases: ['barcelona'], region: 'Europe', sure: true,
};
function ASK_DEFAULT() { return 'chat'; }
const anthropicBody = (obj: any) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 400, output_tokens: 300 }, stop_reason: 'end_turn' });

/** The reading Claude would write, on the recorded one with this trip's fields. */
function reading(p: { dest: string; start: string; end: string; nights: number; multi: any }) {
  const r = JSON.parse(recorded('anthropic-intake.json').content[1].text);
  r.origin = { city: 'seattle', mark: 'read' };
  r.destination = { city: p.dest, ambiguous: null, mark: 'read' };
  r.other_places = [];
  r.dates = { start: p.start, end: p.end, nights: p.nights, window_start: '', window_end: '', window_quote: '' };
  r.travelers = { adults: 2, children_ages: [], mark: 'read' };
  r.budget_usd = null;
  r.anchor = { said: '', walkable: 'off' };
  r.toggles = { nonstop_only: 'off', no_overnight: 'off', checked_bags: 'off', free_cancellation_only: 'off', separate_beds: 'off' };
  r.multi_city = p.multi;
  return r;
}
const claudeRoute = (r: any) => ({
  match: (u: string) => u.includes('anthropic.com'),
  respond: (_u: string, init: any) => {
    const m = String(JSON.parse(init.body).messages[0].content);
    if (m.startsWith('Place: Barcelona')) return { body: anthropicBody(BARCELONA) };
    if (m.startsWith('Country:')) return { body: anthropicBody({ found: false, name: '', url: '', publisher: '' }) };
    if (/"gateway"/.test(String(init.body))) return { status: 500, body: {} }; // the stay-style read: not needed here
    return { body: { ...recorded('anthropic-intake.json'), content: [{ type: 'text', text: JSON.stringify(r) }] } };
  },
});

/** Where an airport (or metro code) is, from our data and what was learned. */
function airportOf(code: string, d: any) {
  if (d.airports[code]) return { code, tz: d.airports[code].tz };
  const c: any = Object.values(d.places.cities).find((x: any) => x.search_code === code);
  return c ? { code: c.airport, tz: d.airports[c.airport]?.tz || 'UTC' } : { code, tz: 'UTC' };
}
const local = (iso: string, tz: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: tz }).replace(' ', 'T');
/** One nonstop leg leaving at 09:00 UTC on that day, 3 h. */
function leg(from: string, to: string, date: string, d: any, n: number) {
  const a = airportOf(from, d); const b = airportOf(to, d);
  const dep = `${date}T09:00:00Z`; const arr = new Date(Date.parse(dep) + 180 * MIN).toISOString().replace('.000', '');
  return { carrier: 'Test Air', duration_minutes: 180, segments: [{ marketing_carrier_code: 'TA', flight_number: String(100 + n), departure_airport: a.code, departure_time_local: local(dep, a.tz), departure_timezone: a.tz, departure_time_utc: dep, arrival_airport: b.code, arrival_time_local: local(arr, b.tz), arrival_timezone: b.tz, arrival_time_utc: arr, duration_minutes: 180 }] };
}
function fares(d: any) {
  return [
    { match: (u: string) => u === OW, respond: (_u: string, init: any) => {
      const q = JSON.parse(init.body);
      return { body: { origin: q.origin, destination: q.destination, departure_date: q.departure_date, observed_at: '2026-11-16T17:00:00Z',
        itineraries: [0, 1].map((i) => ({ price: { amount: 200 + 50 * i, currency: 'USD', status: 'verified' }, cabin_class: 'economy', has_mixed_carriers: false, ignav_id: `ow-${q.origin}-${q.destination}-${i}`, outbound: leg(q.origin, q.destination, q.departure_date, d, i) })) } };
    } },
    { match: (u: string) => u === RT, respond: (_u: string, init: any) => {
      const q = JSON.parse(init.body);
      return { body: { origin: q.origin, destination: q.destination, departure_date: q.departure_date, return_date: q.return_date, observed_at: '2026-11-16T17:00:00Z',
        itineraries: [0, 1].map((i) => ({ price: { amount: 1100 + 100 * i, currency: 'USD', status: 'verified' }, cabin_class: 'economy', has_mixed_carriers: false, ignav_id: `rt-${q.origin}-${q.destination}-${i}`, outbound: leg(q.origin, q.destination, q.departure_date, d, i), inbound: leg(q.destination, q.origin, q.return_date, d, 10 + i) })) } };
    } },
  ];
}
/** The recorded LiteAPI hotels, moved to the centre asked about (so every stop has hotels near its centre). */
function nearAnchor(u: string) {
  const body = recorded('real-liteapi-hotels.json');
  const q = new URL(u).searchParams;
  const lat = Number(q.get('latitude')); const lng = Number(q.get('longitude'));
  const hs = body.data.filter((h: any) => Number.isFinite(h.latitude));
  const mLat = hs.reduce((s: number, h: any) => s + h.latitude, 0) / hs.length;
  const mLng = hs.reduce((s: number, h: any) => s + h.longitude, 0) / hs.length;
  return { ...body, data: body.data.map((h: any) => (Number.isFinite(h.latitude) ? { ...h, latitude: h.latitude - mLat + lat, longitude: h.longitude - mLng + lng } : h)) };
}
const hotels = () => [
  { match: (u: string) => u.includes('/data/hotels?'), respond: (u: string) => ({ body: nearAnchor(u) }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u === RATES, respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
];

/** One traveler session: read the text, then search the brief (and edits of it) on one store and clock. */
function session(r: any) {
  const d = { ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) };
  const settings = liveSettings(ENV);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([claudeRoute(r), ...fares(d), ...hotels()]);
  let t = NOW; let n = 0;
  return {
    d, f, advance: (ms: number) => { t += ms; },
    read: async (text: string) => {
      const x = await readTrip(text, TODAY, { settings, budget, fetch: f.fn as any, places: d.places, data: d, store });
      if (x.learned) mergeLearned(d, x.learned);
      return x;
    },
    search: async (brief: any) => {
      resetHotelTypeCache();
      const b = validateBrief(structuredClone(brief), d.places, TODAY, { multiCity: true });
      const before = f.calls.length;
      const events: any[] = [];
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
      const log = console.log; console.log = () => {};
      try {
        await runSearch(b, {}, { settings, budget, store, sources: chooseSources(settings, { ...BOOK, ...ENV } as any), fetch: f.fn as any, data: d, now: () => t, newId: () => id }, (e) => events.push(e));
      } finally { console.log = log; }
      const calls = f.calls.slice(before).map((c: any) => ({ url: c.url, body: c.init && c.init.body && c.url !== 'x' ? safeJson(c.init.body) : null }));
      return { brief: b, events, calls, result: events.find((e) => e.type === 'result')?.result, error: events.find((e) => e.type === 'error'), run: await store.getRun(id) };
    },
  };
}
const safeJson = (s: any) => { try { return JSON.parse(String(s)); } catch { return null; } };
const flightsAsked = (calls: any[]) => calls.filter((c) => c.url === OW || c.url === RT).map((c) => `${c.url === RT ? 'rt' : 'ow'} ${c.body.origin}>${c.body.destination} ${c.body.departure_date}${c.body.return_date ? `/${c.body.return_date}` : ''}`);
const windows = (calls: any[]) => [...new Set(calls.filter((c) => c.url === RATES).map((c) => `${c.body.checkin}>${c.body.checkout}`))].sort();
const ctx = (d: any) => ({ airports: d.airports, now: NOW, config: d.config });

// ---- (1) Flight only ---------------------------------------------------------------------------------------------
const TOKYO = 'Flight only, Seattle to Tokyo, round trip, 2 adults, March 10–20, I have a place to stay';

test('flight only, round trip: one round-trip fare, nothing hotel-shaped, the total is the fare', async () => {
  const s = session(reading({ dest: 'tokyo', start: '2027-03-10', end: '2027-03-20', nights: 10, multi: { cities: [], itinerary: 'own=tokyo' } }));
  const read = await s.read(TOKYO);
  assert.equal(read.source, 'claude');
  assert.deepEqual([read.brief.destination.value, read.brief.own_stays, read.brief.trip_end, read.brief.dates.nights], ['tokyo', ['tokyo'], undefined, 10]);
  const trip: any = toTrip(validateBrief(read.brief, s.d.places, TODAY, { multiCity: true }), s.d.places);
  assert.deepEqual(trip.segments.map((x: any) => `${x.kind}:${x.kind === 'stay' ? `${x.place}/${x.nights}/${x.book}` : x.mode}`), ['move:flight', 'stay:tokyo/10/own', 'move:flight']);
  const r = await s.search(read.brief);
  assert.equal(r.error, undefined, JSON.stringify(r.error));
  assert.deepEqual(flightsAsked(r.calls), ['rt SEA>TYO 2027-03-10/2027-03-20']);
  assert.equal(windows(r.calls).length, 0, 'no hotel searched');
  assert.equal(r.calls.filter((c) => c.url.includes('liteapi')).length, 0, 'no hotel call at all');
  const p = r.result.plans[0];
  assert.deepEqual([p.flights.length, p.stays.length, p.total], [1, 0, p.flights[0].total]);
  const blocks = planBlocks(p, r.brief, s.d.places)!;
  assert.deepEqual(blocks.map((x: any) => x.kind), ['flight', 'own']);
  const brk = multiBreakdown(p, r.brief, s.d.places);
  assert.ok(!brk.some((x: any) => /hotel|stay/i.test(x.item)), `the total says only flights: ${JSON.stringify(brk)}`);
  assert.match(multiBookPanel(p, r.brief, s.d.places, ctx(s.d)).not_booked, /your own place in Tokyo/);
});

test('flight only, one way: one one-way fare, no flight home, no hotel', async () => {
  const s = session(reading({ dest: 'tokyo', start: '2027-03-10', end: '', nights: -1, multi: { cities: [], itinerary: 'own=tokyo;one_way' } }));
  const read = await s.read('One-way flight only, Seattle to Tokyo on March 10, 2 adults, I have a place to stay');
  assert.deepEqual([read.brief.own_stays, read.brief.trip_end], [['tokyo'], 'none']);
  const r = await s.search(read.brief);
  assert.equal(r.error, undefined, JSON.stringify(r.error));
  assert.deepEqual(flightsAsked(r.calls), ['ow SEA>TYO 2027-03-10']);
  assert.equal(r.calls.filter((c) => c.url.includes('liteapi')).length, 0, 'no hotel call');
  const p = r.result.plans[0];
  assert.deepEqual([p.flights.length, p.stays.length, p.total], [1, 0, p.flights[0].total]);
  assert.deepEqual(planBlocks(p, r.brief, s.d.places)!.map((x: any) => x.kind), ['flight', 'own']);
  // The page: one day with the flight and their place; no stay drawn, no "0 nights", no return date.
  const cp = { ...ctx(s.d), brief: r.brief, places: s.d.places };
  assert.deepEqual([read.brief.dates.start, read.brief.dates.end, read.brief.dates.nights], ['2027-03-10', '2027-03-10', 0], 'the departure day read is kept (it used to be dropped and asked again as a date range)');
  assert.ok(!(read.brief.questions || []).some((q: any) => q.id === 'dates'), 'no dates question');
  assert.deepEqual(multiPlanHeader(p, r.brief, s.d.places, '2 adults'), { title: 'Seattle to Tokyo, Mar 10', meta: ['2 adults'] });
  const bar = tripBar(p, cp);
  assert.deepEqual(bar.segs.map((x: any) => x.kind), ['fly']);
  assert.equal(bar.label, 'Your trip at a glance: Wed Mar 10');
  const days = multiTripDays(p, cp);
  assert.deepEqual(days.map((d: any) => d.kind), ['day']);
  assert.ok(!JSON.stringify(days).includes('undefined') && !JSON.stringify(days).includes('NaN'));
  assert.match(multiBookPanel(p, r.brief, s.d.places, ctx(s.d)).lead, /^You book the flight on its own site\./);
});

test('flight only, round trip with 1 night at their place: the trip days name the dates (no "undefined")', async () => {
  const s = session(reading({ dest: 'tokyo', start: '2027-03-10', end: '2027-03-11', nights: 1, multi: { cities: [], itinerary: 'own=tokyo' } }));
  const read = await s.read('Seattle to Tokyo and back, March 10–11, flight only, 2 adults');
  const r = await s.search(read.brief);
  const days = multiTripDays(r.result.plans[0], { ...ctx(s.d), brief: r.brief, places: s.d.places });
  assert.ok(!JSON.stringify(days).includes('undefined') && !JSON.stringify(days).includes('NaN'), JSON.stringify(days));
});

// ---- (2) Several stays and flights -------------------------------------------------------------------------------
const EURO = 'Seattle to Lisbon 4 nights, then Porto 3 nights, then Barcelona 3 nights, then home, 2 adults, May 4 to 14';
const euroReading = (itinerary = '') => reading({ dest: 'lisbon', start: '2027-05-04', end: '2027-05-14', nights: 10,
  multi: { cities: [{ city: 'lisbon', nights: 4 }, { city: 'porto', nights: 3 }, { city: 'Barcelona', nights: 3 }], itinerary } });
const nightsOf = (b: any) => b.cities.map((c: any) => [c.value, c.nights]);

test('3 stays, a train hop: read, asked per hop, searched as 3 flights + 3 hotels; the plan shows every stop and what the total holds', async () => {
  const s = session(euroReading());
  const read = await s.read(EURO);
  assert.equal(read.source, 'claude', read.reason);
  const b = read.brief;
  assert.deepEqual(nightsOf(b), [['lisbon', 4], ['porto', 3], ['barcelona', 3]], 'Barcelona looked up and kept with its nights');
  assert.deepEqual(b.between.map((h: any) => h.mode), [null, null], 'the way between is never guessed');
  assert.match(b.questions.find((q: any) => q.id === 'between').text, /Lisbon to Porto/);
  // The traveler answers each hop: the train to Porto, then a flight to Barcelona.
  let t = setBriefField(b, 'between', 'ground', s.d.places);
  assert.match(t.questions.find((q: any) => q.id === 'between').text, /Porto to Barcelona/);
  t = setBriefField(t, 'between', 'flight', s.d.places);
  const trip: any = toTrip(validateBrief(t, s.d.places, TODAY, { multiCity: true }), s.d.places);
  assert.deepEqual(trip.segments.map((x: any) => (x.kind === 'stay' ? `${x.place}/${x.nights}` : x.mode)), ['flight', 'lisbon/4', 'ground', 'porto/3', 'flight', 'barcelona/3', 'flight']);
  const r = await s.search(t);
  assert.equal(r.error, undefined, JSON.stringify(r.error));
  assert.deepEqual(flightsAsked(r.calls), ['ow SEA>LIS 2027-05-04', 'ow OPO>BCN 2027-05-11', 'ow BCN>SEA 2027-05-14'], 'no fare for the train');
  assert.deepEqual(windows(r.calls), ['2027-05-04>2027-05-08', '2027-05-08>2027-05-11', '2027-05-11>2027-05-14'], 'a hotel window per stop; the nights add up to the dates');
  const p = r.result.plans[0];
  assert.deepEqual([p.flights.length, p.stays.length], [3, 3]);
  assert.deepEqual(planBlocks(p, r.brief, s.d.places)!.map((x: any) => x.kind), ['flight', 'stay', 'ground', 'stay', 'flight', 'stay', 'flight'], 'every stop has its block');
  const brk = multiBreakdown(p, r.brief, s.d.places);
  assert.deepEqual(brk.filter((x: any) => /^Stay in/.test(x.item)).map((x: any) => x.item.replace(/ incl\. taxes$/, '')), ['Stay in Lisbon, 4 nights', 'Stay in Porto, 3 nights', 'Stay in Barcelona, 3 nights']);
  assert.ok(brk.some((x: any) => x.item === 'Lisbon to Porto' && /^Not included/.test(x.amount)), 'the train is said to be outside the total');
  assert.equal(multiPlanHeader(p, r.brief, s.d.places, '2 adults').title, 'Seattle to Lisbon, Porto and Barcelona, May 4 – 14');
});

test('3 stays, chat edits: "4 nights in Barcelona" re-searches only the flight home and Barcelona; "train to Barcelona" names its hop', async () => {
  const { briefOps } = await import('../../lib/ask/tools.ts');
  const s = session(euroReading('by=ground;by=flight'));
  const read = await s.read('Seattle to Lisbon 4 nights, train to Porto for 3, fly to Barcelona for 3, then home, 2 adults, May 4 to 14');
  // One way per hop, read from the text in trip order.
  assert.deepEqual(read.brief.between.map((h: any) => [h.mode, h.mark]), [['ground', 'read'], ['flight', 'read']]);
  const first = await s.search(read.brief);
  assert.equal(first.error, undefined);
  s.advance(10 * MIN);
  // Nights per stop on a 3-stop trip (was 2 cities only: nothing changed, or new dates wiped every stop's nights).
  const e: any = briefOps(first.brief, { city_nights: [4, 3, 4] }, s.d.places, s.d.config);
  assert.equal(e.error, undefined, e.error);
  assert.deepEqual([nightsOf(e.brief), e.brief.dates.end], [[['lisbon', 4], ['porto', 3], ['barcelona', 4]], '2027-05-15']);
  assert.equal(e.chips[e.chips.length - 1], 'Nights in Lisbon, Porto and Barcelona: 4 + 3 + 3 → 4 + 3 + 4');
  const both: any = briefOps(first.brief, { end: '2027-05-15', city_nights: [4, 3, 4] }, s.d.places, s.d.config);
  assert.deepEqual(nightsOf(both.brief), [['lisbon', 4], ['porto', 3], ['barcelona', 4]], 'new dates with the nights keep every stop');
  const bad: any = briefOps(first.brief, { end: '2027-05-15' }, s.d.places, s.d.config);
  assert.match(bad.error, /no longer adds up/, 'new dates alone ask for the nights again (never a silent wipe)');
  const again = await s.search(e.brief);
  assert.equal(again.error, undefined);
  assert.deepEqual(flightsAsked(again.calls), ['ow BCN>SEA 2027-05-15'], 'only the flight home searched again');
  assert.deepEqual(windows(again.calls), ['2027-05-11>2027-05-15'], "only Barcelona's hotels searched again");
  // The way into one named stop, on a trip whose hops are all answered.
  const train: any = briefOps(first.brief, { between_mode: 'ground', stops: [{ op: 'way', city: 'Barcelona', nights: -1, after: '' }] }, s.d.places, s.d.config);
  assert.equal(train.error, undefined, train.error);
  assert.deepEqual([train.brief.between.map((h: any) => h.mode), train.chips], [['ground', 'ground'], ['Porto to Barcelona: by plane → by train, bus or car']]);
  assert.match((briefOps(first.brief, { between_mode: 'ground', stops: [{ op: 'way', city: 'Lisbon', nights: -1, after: '' }] }, s.d.places, s.d.config) as any).error, /isn't a stop after the first/);
  const byTrain = await s.search(train.brief);
  assert.equal(byTrain.error, undefined);
  assert.deepEqual(flightsAsked(byTrain.calls), [], 'no flight searched again (the flight to Barcelona is simply gone)');
});

test('one-way ending at their own place after a hotel stop: the end follows the nights read', async () => {
  const s = session(reading({ dest: 'lisbon', start: '2027-05-04', end: '', nights: -1, multi: { cities: [{ city: 'lisbon', nights: 4 }, { city: 'porto', nights: -1 }], itinerary: 'by=ground;one_way;own=porto' } }));
  const read = await s.read('One way: Seattle to Lisbon May 4 for 4 nights, then the train to Porto where we live now');
  assert.deepEqual([read.brief.dates.start, read.brief.dates.end, nightsOf(read.brief)], ['2027-05-04', '2027-05-08', [['lisbon', 4], ['porto', 0]]]);
  const r = await s.search(read.brief);
  assert.equal(r.error, undefined, JSON.stringify(r.error));
  assert.deepEqual([flightsAsked(r.calls), windows(r.calls)], [['ow SEA>LIS 2027-05-04'], ['2027-05-04>2027-05-08']]);
});
