// Loop 7, server side (spec R46–R52; AC93d, AC94, AC95f, AC96, AC100): the
// Claude reader fills the 2-city template (decision #58), the switch, the
// search per leg and per city with its calls counted, and the run record.
// No network: the Ignav one-way stub is hand-made (tests/recorded/ignav-one-way-stub.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { validateBrief, BadBrief } from '../../lib/validate.ts';
import { readSettings } from '../../lib/settings.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { ignavOneWayRequest } from '../../lib/providers/ignav.ts';
import { parseTrip, setBriefField, isMultiCity } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';

async function claude(text: string, multi: any, extra: Record<string, string> = {}) {
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true', ...extra });
  const { budget } = budgetFor(settings);
  const route = { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = [];
    r.destination.city = 'lisbon';
    r.dates = { start: '2027-03-03', end: '2027-03-10', nights: 7, window_start: '', window_end: '', window_quote: '' };
    r.multi_city = multi;
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } };
  return readTrip(text, TODAY, { settings, budget, fetch: fakeFetch([route]).fn as any, places: data.places });
}
const cities = (a: number, b: number) => [{ city: 'lisbon', nights: a }, { city: 'porto', nights: b }];

test('trip model P5 (Claude): the itinerary tokens give the way between, own places, one-way, stay-only and open-jaw; up to 4 stops', async () => {
  const three = await claude('Seattle to Lisbon, Porto and Paris, Mar 3 – 10, 2 adults, train between', { cities: [{ city: 'lisbon', nights: 3 }, { city: 'Porto', nights: 2 }, { city: 'paris', nights: 2 }], itinerary: 'by=ground' });
  assert.deepEqual([three.brief.cities.map((c: any) => c.value), three.brief.between.map((h: any) => h.mode), three.brief.unsupported], [['lisbon', 'porto', 'paris'], ['ground', 'ground'], null]);
  const own = await claude(TEXT, { cities: cities(4, 3), itinerary: 'by=flight; own=Porto' });
  assert.deepEqual([own.brief.own_stays, own.brief.between[0].mode], [['porto'], 'flight']);
  const flightOnly = await claude('Seattle to Lisbon, Mar 3 – 10, staying with my sister', { cities: [], itinerary: 'own=lisbon' });
  assert.deepEqual([flightOnly.brief.own_stays, flightOnly.brief.cities], [['lisbon'], undefined]);
  const oneWay = await claude(TEXT, { cities: cities(4, 3), itinerary: 'by=flight;one_way' });
  assert.equal(oneWay.brief.trip_end, 'none');
  const stayOnly = await claude(TEXT, { cities: cities(4, 3), itinerary: 'by=ground;no_flights' });
  assert.equal(stayOnly.brief.trip_start, 'none');
  const jaw = await claude(TEXT, { cities: cities(4, 3), itinerary: 'by=flight;end=Paris' });
  assert.equal(jaw.brief.trip_end, 'paris');
  // Shape only: an unknown token or a place not on the map is dropped; nothing said → the way between is asked.
  const odd = await claude(TEXT, { cities: cities(4, 3), itinerary: 'own=Atlantis;fly=maybe' });
  assert.deepEqual([odd.brief.own_stays, odd.brief.between[0].mode], [undefined, null]);
  const five = await claude(TEXT, { cities: [...cities(2, 1), { city: 'paris', nights: 1 }, { city: 'boston', nights: 1 }, { city: 'denver', nights: 2 }], itinerary: '' });
  assert.equal(five.brief.unsupported, 'cities');
});

test('AC93d / AC94 (Claude): the template carries the meaning; nights per city and the way between come from the reading', async () => {
  const mc = buildRequest('x', TODAY, data.places, liveSettings()).output_config.format.schema.properties.multi_city;
  assert.equal(mc.properties.itinerary.type, 'string'); // trip model P5: the way between and the shape, as tokens
  assert.match(JSON.stringify(buildRequest('x', TODAY, data.places, liveSettings())), /only if said, never guessed/);
  assert.match(mc.properties.cities.items.properties.nights.description, /-1 if not said/);
  const a = await claude(TEXT, { cities: cities(4, 3), between_mode: 'flight', between_said: 'fly between' });
  assert.equal(a.source, 'claude');
  assert.deepEqual(a.brief.cities.map((c: any) => [c.value, c.nights, c.mark]), [['lisbon', 4, 'read'], ['porto', 3, 'read']]);
  assert.deepEqual([a.brief.between[0].mode, a.brief.between[0].mark, a.brief.questions.filter((q: any) => q.ai !== 'stops').length], ['flight', 'read', 0]);
  for (const [mode, said] of [['ground', 'take the train between'], ['ground', "we'll drive"], ['self', "we'll make our own way to Porto"]]) {
    const r = await claude(TEXT, { cities: cities(4, 3), between_mode: mode, between_said: said });
    assert.deepEqual([r.brief.between[0].mode, r.brief.between[0].said], [mode, said]);
  }
  // Not said → the question, never a mode; "-1" nights → the nights question.
  const ask = await claude('Seattle to Lisbon then Porto, Mar 3 – 10, 2 adults', { cities: cities(-1, -1), between_mode: 'none', between_said: '' });
  assert.deepEqual(ask.brief.questions.map((q: any) => q.id), ['city_nights', 'between', 'ai:stops']);
  assert.equal(ask.brief.between[0].mode, null);
});

test('AC95f: switch off → the Claude multi_city block is ignored (AC4 as today) and validateBrief refuses a 2-city brief', async () => {
  const off = await claude(TEXT, { cities: cities(4, 3), between_mode: 'flight', between_said: '' }, { ITINERA_MULTI_CITY: 'false' });
  assert.equal(isMultiCity(off.brief), false);
  assert.equal(readSettings({}).multiCity, false);
  const ready = setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  assert.throws(() => validateBrief(ready, data.places, TODAY), /not supported: 2 cities/);
  assert.ok(isMultiCity(validateBrief(ready, data.places, TODAY, { multiCity: true })));
  // AC94d: unanswered → refused even with the switch on.
  const unanswered = setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places);
  assert.throws(() => validateBrief(unanswered, data.places, TODAY, { multiCity: true }), BadBrief);
});

// ---- AC96, AC100: the search per leg and per city ------------------------------------------

const STUB = recorded('ignav-one-way-stub.json');
function routes() {
  return [
    { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      const key = `${b.origin}>${b.destination}`;
      return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[key] || { itineraries: [] }) } };
    } },
    { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ];
}

async function search(mode: 'flight' | 'ground', extra: Record<string, string> = {}, more: any[] = []) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ...extra });
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([...more, ...routes()]);
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', mode, data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data, now: () => NOW, newId: () => 'mc1' }, (e) => events.push(e));
  return { events, calls: f.calls, budget, store, result: events.find((e) => e.type === 'result')?.result };
}

test('AC96: 3 one-way Ignav searches (Seattle → Lisbon Mar 3, Lisbon → Porto Mar 7, Porto → Seattle Mar 10); 2 with ground; stays per city window; every call counted', async () => {
  const r = await search('flight');
  const ignav = r.calls.filter((c) => c.url.includes('ignav.com')).map((c) => JSON.parse(c.init.body));
  assert.deepEqual(ignav.map((b) => [b.origin, b.destination, b.departure_date, b.return_date]), [['SEA', 'LIS', '2027-03-03', undefined], ['LIS', 'OPO', '2027-03-07', undefined], ['OPO', 'SEA', '2027-03-10', undefined]]);
  const rates = r.calls.filter((c) => c.url.endsWith('/hotels/rates')).map((c) => JSON.parse(c.init.body));
  assert.deepEqual(rates.map((b) => [b.checkin, b.checkout]), [['2027-03-04', '2027-03-07'], ['2027-03-07', '2027-03-10']]);
  const usage = (await r.budget.usage()).calls_today;
  assert.deepEqual([usage.ignav, usage.liteapi], [3, 5]); // LiteAPI: hotel list + rates per window, + one hotel-types lookup (cold cache)
  assert.equal(r.result.multi, true);
  // Per-part Searching events (agreed with Engineer B): one running and one done per leg and per city.
  const parts = r.events.filter((e) => e.step === 'part');
  assert.deepEqual([...new Set(parts.map((e) => e.part))], ['leg:out', 'leg:between', 'leg:home', 'city:lisbon', 'city:porto']);
  // Polish 3: a part may say done early (looked only) when its search answers; its last done event has both counts.
  const lastDone = [...new Set(parts.map((e) => e.part))].map((k) => parts.filter((e) => e.part === k && e.status === 'done').pop());
  assert.ok(lastDone.every((e) => e && typeof e.looked === 'number' && typeof e.passed === 'number'));
  assert.ok(parts.filter((e) => e.status === 'done').every((e) => typeof e.looked === 'number'));

  const g = await search('ground');
  const gi = g.calls.filter((c) => c.url.includes('ignav.com')).map((c) => JSON.parse(c.init.body));
  assert.deepEqual(gi.map((b) => [b.origin, b.destination]), [['SEA', 'LIS'], ['OPO', 'SEA']]);
  const gr = g.calls.filter((c) => c.url.endsWith('/hotels/rates')).map((c) => JSON.parse(c.init.body));
  // Porto from the change day; SPEED-1: so its hotels needn't wait for any flight and are searched first.
  assert.deepEqual(gr.map((b) => [b.checkin, b.checkout]), [['2027-03-07', '2027-03-10'], ['2027-03-04', '2027-03-07']]);
  assert.equal((await g.budget.usage()).calls_today.ignav, 2);
  assert.equal((await g.budget.usage()).calls_today.liteapi, 5);
});

test('AC96: with only 2 Ignav calls left today, a flight-between trip stops before any call and says so', async () => {
  const r = await search('flight', { ITINERA_IGNAV_CALLS_PER_DAY: '2' });
  assert.equal(r.calls.length, 0);
  const blocked = r.events.find((e) => e.type === 'blocked');
  assert.match(blocked.message, /needs 3 flight searches/);
});

test('AC100: the run record keeps each flight leg (route, date, calls, looked, passed) and each city\'s stay windows', async () => {
  const r = await search('flight');
  const run = await r.store.getRun('mc1');
  const legs = run!.steps.filter((s) => s.step === 'flight_leg');
  assert.deepEqual(legs.map((s: any) => [s.details.from, s.details.to, s.details.date, s.calls, typeof s.looked, typeof s.passed]), [
    ['seattle', 'lisbon', '2027-03-03', 1, 'number', 'number'], ['lisbon', 'porto', '2027-03-07', 1, 'number', 'number'], ['porto', 'seattle', '2027-03-10', 1, 'number', 'number'],
  ]);
  const cities = run!.steps.filter((s) => s.step === 'stays_city');
  assert.deepEqual(cities.map((s: any) => [s.details.city, s.details.windows]), [['lisbon', ['2027-03-04>2027-03-07']], ['porto', ['2027-03-07>2027-03-10']]]);
});

test('Ignav one-way request: the leg\'s codes and date, metro codes and seats as for a round trip, no return date', () => {
  const brief = parseTrip('Boston to Osaka, Apr 10 – 20, 2 adults and a 9 year old', data.places, TODAY);
  const req = ignavOneWayRequest(brief, { key: 'out', from: 'boston', to: 'osaka', date: '2027-04-10' }, data.places);
  assert.deepEqual([req.origin, req.destination, req.departure_date, req.return_date, req.adults], ['BOS', 'OSA', '2027-04-10', undefined, 3]);
});

// ---- Polish 3: a 2-city trip gets the AI layout too (one Haiku call, #59) ----------------
test('P3: 2-city + AI layout → the plans first, then one Haiku call with flights per leg and stays per city; 2-city rows ordered', async () => {
  const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
  let sent: any = null;
  const reply = {
    plans_page: ['compare_table', 'notes', 'how_we_picked'],
    compare_rows: ['stay', 'total', 'flight', 'between', 'prices'],
    plan_page: ['why', 'stays', 'journey', 'flight_timeline', 'breakdown', 'book'],
    emphasis: ['walk'], alternatives: [], why_lines: [{ plan: 'cheapest', line: 'The lowest total', caveat: '' }],
  };
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true', ITINERA_AI_LAYOUT: 'true' });
  const { budget, store } = budgetFor(settings);
  // The sample flights and stays, treated as live so the layout runs (no network but the stubbed Haiku call).
  const fx = chooseSources(readSettings({}), {});
  const sources: any = { ...fx, sample: false };
  const f = fakeFetch([{ match: (u: string) => u === ANTHROPIC, respond: (_u: string, init: any) => {
    sent = JSON.parse(JSON.parse(init.body).messages[0].content);
    return { body: { content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 900, output_tokens: 120 }, stop_reason: 'end_turn' } };
  } }]);
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  await runSearch(brief, {}, { settings, budget, store, sources, fetch: f.fn as any, data, now: () => NOW, newId: () => 'mc3' }, (e) => events.push(e));
  const first = events.find((e) => e.type === 'result').result;
  assert.ok(first.plans.length >= 1);
  // North-star #6, part 2: each leg's first flights go out as it lands, before the plans.
  assert.deepEqual(events.map((e) => e.type).filter((t) => t !== 'step' && t !== 'flights'), ['result', 'layout']);
  assert.ok(events.findIndex((e) => e.type === 'flights') < events.findIndex((e) => e.type === 'result'));
  assert.equal('layout' in first, false);
  assert.equal(f.calls.length, 1);
  assert.equal(sent.multi, true);
  assert.equal(sent.plans[0].flights.length, 3);
  assert.equal(sent.plans[0].stays.length, 2);
  const lay = events.find((e) => e.type === 'layout');
  assert.deepEqual(lay.layout.compare_rows, ['stay', 'total', 'flight', 'between', 'prices']);
  assert.equal(lay.result.multi, true);
  assert.equal(lay.result.layout.why_lines.cheapest, 'The lowest total');
  const run = await store.getRun('mc3');
  assert.equal(run!.layout!.source, 'ai');
  assert.equal(typeof run!.result_ms, 'number');
});
