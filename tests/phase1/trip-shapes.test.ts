// Trip model P5 (decision 122, docs/specs/trip-model.md): the new shapes on the one search path, on stubs (no network):
// one-way, flight-only (their own place), stay-only (no flight), open-jaw and 3 stops. Each searches exactly its parts
// and gives plans the page can draw (planBlocks), with the parts it doesn't book said once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBrief } from '../../lib/validate.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { toTrip, views, editTrip, validateTrip } from '../../src/trip/model.js';
import { planBlocks } from '../../src/trip/blocks.js';
import { multiBookPanel, multiPlanHeader, multiParts } from '../../src/trip/present.js';
import { recordPicks } from '../../lib/sticky.ts';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
const routes = () => [
  { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[`${b.origin}>${b.destination}`] || { itineraries: [] }) } };
  } },
  { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
];

function brief(mode: 'flight' | 'ground', extra: any = {}) {
  const b = setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', mode, data.places);
  return validateBrief({ ...b, ...extra }, data.places, TODAY, { multiCity: true });
}

async function search(b: any, d: any = data, rs: any[] = routes()) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true' });
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(rs);
  const events: any[] = [];
  await runSearch(b, {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data: d, now: () => NOW, newId: () => 'p5' }, (e) => events.push(e));
  const ignav = f.calls.filter((c) => c.url.includes('ignav.com')).map((c) => JSON.parse(c.init.body)).map((x) => `${x.origin}>${x.destination} ${x.departure_date}`);
  const rates = f.calls.filter((c) => c.url.endsWith('/hotels/rates')).map((c) => JSON.parse(c.init.body)).map((x) => `${x.checkin}>${x.checkout}`);
  return { events, ignav, rates, result: events.find((e) => e.type === 'result')?.result, error: events.find((e) => e.type === 'error') };
}

// The recorded LiteAPI hotels are in Lisbon: a Porto stay never passes the walk check there, so the shapes that need a
// plan keep their hotel in Lisbon (the calls are checked for every shape).
const ONE = 'Seattle to Lisbon, Mar 3 – 10, 2 adults';
const one = (extra: any) => validateBrief({ ...parseTrip(ONE, data.places, TODAY), ...extra }, data.places, TODAY, { multiCity: true });

test('P5 one-way: the flight out and no flight home (1 stop and 2); the page draws it', async () => {
  const b = one({ trip_end: 'none' });
  const r = await search(b);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.ignav, ['SEA>LIS 2027-03-03']);
  assert.equal(r.rates.length, 1);
  const p = r.result.plans[0];
  assert.deepEqual([r.result.multi, p.flights.length, p.stays.length], [true, 1, 1]);
  assert.deepEqual(planBlocks(p, b, data.places)!.map((x: any) => x.id), ['pLeg-out', 'pStay-0']);
  assert.match(multiBookPanel(p, b, data.places, { airports: data.airports, now: NOW, config: data.config }).lead, /^You book two parts on their own sites: the flight first, then the stay\./);
  const two = await search(brief('flight', { trip_end: 'none' }));
  assert.deepEqual(two.ignav, ['SEA>LIS 2027-03-03', 'LIS>OPO 2027-03-07']);
  assert.equal(two.rates.length, 2);
});

test('P5 flight-only stop: their own place in Porto is not searched; the plan books 3 flights and 1 stay and says Porto is theirs', async () => {
  const b = brief('flight', { own_stays: ['porto'] });
  const r = await search(b);
  assert.deepEqual(r.ignav, ['SEA>LIS 2027-03-03', 'LIS>OPO 2027-03-07', 'OPO>SEA 2027-03-10']);
  assert.equal(r.rates.length, 1, 'hotels in Lisbon only');
  const p = r.result.plans[0];
  assert.deepEqual([p.flights.length, p.stays.length], [3, 1]);
  assert.ok(r.result.notes.some((n: any) => n.code === 'own_stay' && n.city === 'Porto' && n.nights === 3));
  const blocks = planBlocks(p, b, data.places)!;
  assert.deepEqual(blocks.map((x: any) => x.kind), ['flight', 'stay', 'flight', 'own', 'flight']);
  const book = multiBookPanel(p, b, data.places, { airports: data.airports, now: NOW, config: data.config });
  assert.equal(book.rows.length, 4);
  assert.match(book.not_booked, /your own place in Porto/);
  assert.match(multiPlanHeader(p, b, data.places, '2 adults').meta.join(' · '), /3 nights in Porto \(your own place\)/);
});

test('P5 stay-only: no flight there or back, 0 flight searches; each stay from its own dates', async () => {
  const b = one({ trip_start: 'none' });
  const r = await search(b);
  assert.equal(r.error, undefined);
  assert.deepEqual([r.ignav, r.rates], [[], ['2027-03-03>2027-03-10']]);
  const p = r.result.plans[0];
  assert.deepEqual([p.flights.length, p.stays.length], [0, 1]);
  assert.deepEqual(planBlocks(p, b, data.places)!.map((x: any) => x.kind), ['stay']);
  assert.equal(multiPlanHeader(p, b, data.places, '2 adults').title, 'Lisbon, Mar 3 – 10');
  assert.match(multiBookPanel(p, b, data.places, { airports: data.airports, now: NOW, config: data.config }).lead, /^You book the stay on its own site\./);
  const two = await search(brief('ground', { trip_start: 'none' }));
  assert.deepEqual([two.ignav, two.rates.sort()], [[], ['2027-03-03>2027-03-07', '2027-03-07>2027-03-10']]);
  // Roadmap 11: the picks record is built from the plan's own stay (no flight to read the window from), so a
  // repeat search keeps the same Recommended hotel; it used to fail ("picks record not built") and keep nothing.
  const rec: any = recordPicks(r.result, b, data.config, null);
  assert.deepEqual([Object.keys(rec.flights), Object.keys(rec.hotels)], [[], ['0']]);
  assert.equal(rec.hotels['0'].rec.length > 0, true);
});

test('Roadmap 11: their own place on a stop: a picks record for each flight and the one hotel searched', async () => {
  const own = await search(brief('flight', { own_stays: ['porto'] }));
  const rec: any = recordPicks(own.result, brief('flight', { own_stays: ['porto'] }), data.config, null);
  assert.deepEqual([Object.keys(rec.flights).sort(), Object.keys(rec.hotels)], [['between', 'home', 'out'], ['0']]);
});

test('P5 open-jaw: home from another city is its own one-way search; 3 stops: one search per flown hop', async () => {
  const jaw = await search(brief('ground', { trip_end: 'paris' }));
  assert.deepEqual(jaw.ignav, ['SEA>LIS 2027-03-03', 'OPO>PAR 2027-03-10'].map((x) => x.replace('PAR', jaw.ignav[1].slice(4, 7))));
  assert.notEqual(jaw.ignav[1].slice(4, 7), 'SEA', 'the last flight goes to Paris, not home');
  // 3 stops: Lisbon 3, Porto 2, Paris 2; fly to Porto, train on to Paris (no stub fares there: the search runs and says so).
  const b3 = setBriefField(setBriefField(setBriefField(parseTrip('Seattle to Lisbon, Porto and Paris, Mar 3 – 10, 2 adults', data.places, TODAY, { multiCity: true }), 'city_nights', [3, 2, 2], data.places), 'between', 'flight', data.places), 'between', 'ground', data.places);
  assert.deepEqual(b3.between.map((h: any) => h.mode), ['flight', 'ground']);
  const v = validateBrief(b3, data.places, TODAY, { multiCity: true });
  const r = await search(v);
  assert.deepEqual(r.ignav.map((x) => x.slice(0, 7)), ['SEA>LIS', 'LIS>OPO', `${r.ignav[2].slice(0, 3)}>SEA`]);
  assert.equal(r.ignav[2].slice(-10), '2027-03-10');
  assert.equal(r.rates.length, 3, 'a stay search per stop');
  assert.deepEqual(multiParts(null, v, data.places).legs.map((l: any) => l.key), ['out', 'between', 'between2', 'home']);
});

test('P5 limits: 4 stops / 5 flights / 21 nights stay hard; a 5th stop is refused with its reason', () => {
  const four = parseTrip('Seattle to Lisbon, Porto, Paris and Boston, Mar 1 – 12, 2 adults', data.places, TODAY, { multiCity: true });
  assert.deepEqual([four.unsupported, four.cities.length], [null, 4]);
  const five = parseTrip('Seattle to Lisbon, Porto, Paris, Boston and Denver, Mar 1 – 12, 2 adults', data.places, TODAY, { multiCity: true });
  assert.equal(five.unsupported, 'cities');
  assert.throws(() => validateBrief({ ...brief('flight'), cities: [...brief('flight').cities, { value: 'paris', nights: 1, mark: 'set' }, { value: 'boston', nights: 1, mark: 'set' }, { value: 'denver', nights: 1, mark: 'set' }] }, data.places, TODAY, { multiCity: true }), /bad cities/);
});

test('P5 chat edits by block: add a stop, drop one, go home from elsewhere, their own place; each through editTrip and back to the brief', () => {
  const b = brief('flight');
  const t = toTrip(b, data.places);
  // "add 2 nights in Paris after Porto, flying"
  const added = editTrip(t, { op: 'stop:add', after: 's2', place: 'paris', nights: 2 }, data.places);
  assert.ok(added.trip, added.error);
  const b2 = setBriefField(b, 'trip', { ...views(added.trip), dates: added.trip.dates }, data.places);
  assert.deepEqual([b2.cities.map((c: any) => c.value), b2.dates.nights, b2.between.map((h: any) => h.mode)], [['lisbon', 'porto', 'paris'], 9, ['flight', null]]);
  assert.match(b2.questions.map((q: any) => q.text).join(' | '), /How will you get from Porto to Paris\?/);
  // "drop Porto" (keep the dates: Lisbon takes its nights)
  const dropped = editTrip(t, { op: 'stop:remove', id: 's2', keep_dates: true }, data.places);
  const b3 = setBriefField(b, 'trip', { ...views(dropped.trip), dates: dropped.trip.dates }, data.places);
  assert.deepEqual([b3.cities, b3.destination.value, b3.dates.nights], [undefined, 'lisbon', 7]);
  // "go home from Porto by way of Paris" → open-jaw; "one way"; "I already have a place in Lisbon"
  const jaw = editTrip(t, { op: 'trip:set', end: 'paris' }, data.places);
  assert.equal(setBriefField(b, 'trip', views(jaw.trip), data.places).trip_end, 'paris');
  const ow = editTrip(t, { op: 'trip:set', end: '' }, data.places);
  assert.equal(setBriefField(b, 'trip', views(ow.trip), data.places).trip_end, 'none');
  const own = editTrip(t, { op: 'stop:set', id: 's1', book: 'own' }, data.places);
  const b4 = setBriefField(b, 'trip', views(own.trip), data.places);
  assert.deepEqual(b4.own_stays, ['lisbon']);
  assert.deepEqual(validateTrip(toTrip(b4, data.places), data.places), []);
  assert.deepEqual(validateBrief(b4, data.places, TODAY, { multiCity: true }).own_stays, ['lisbon']);
});

test('P5 chat (propose_brief_change stops): "add 2 nights in Paris", "drop Porto", "one way", "I already have a place in Lisbon"', async () => {
  const { briefOps } = await import('../../lib/ask/tools.ts');
  const b = brief('flight');
  const add: any = briefOps(b, { stops: [{ op: 'add', city: 'Paris', nights: 2, after: '' }], between_mode: 'ground' }, data.places, data.config);
  assert.deepEqual([add.brief.cities.map((c: any) => c.value), add.brief.between.map((h: any) => h.mode), add.brief.dates.end], [['lisbon', 'porto', 'paris'], ['flight', 'ground'], '2027-03-12']);
  assert.deepEqual(add.chips, ['Lisbon 4 · Porto 3 → Lisbon 4 · Porto 3 · Paris 2', 'Porto to Paris: not said → by train, bus or car']);
  const drop: any = briefOps(b, { stops: [{ op: 'drop', city: 'porto', nights: -1, after: '' }] }, data.places, data.config);
  assert.deepEqual([drop.brief.cities, drop.brief.destination.value, drop.brief.dates.nights], [undefined, 'lisbon', 7]);
  const ow: any = briefOps(b, { stops: [{ op: 'end', city: 'one_way', nights: -1, after: '' }] }, data.places, data.config);
  assert.equal(ow.brief.trip_end, 'none');
  const own: any = briefOps(b, { stops: [{ op: 'own', city: 'Lisbon', nights: -1, after: '' }] }, data.places, data.config);
  assert.deepEqual([own.brief.own_stays, own.chips], [['lisbon'], ['Lisbon 4 · Porto 3 → Lisbon 4 (own place) · Porto 3']]);
  const five: any = briefOps(add.brief, { stops: [{ op: 'add', city: 'Boston', nights: 2, after: '' }, { op: 'add', city: 'Denver', nights: 2, after: '' }] }, data.places, data.config);
  assert.match(five.error, /more than 4 stops|nights out of range/);
  const unknown: any = briefOps(b, { stops: [{ op: 'drop', city: 'Paris', nights: -1, after: '' }] }, data.places, data.config);
  assert.match(unknown.error, /isn't a stop of this trip/);
});

test('P5 airport per stop (NOAIR-3/4): no flight to the 2nd stop → the question names that stop; Yes searches its other airport, in and out', async () => {
  const d: any = { ...data, places: structuredClone(data.places) };
  d.places.cities.paris.alt_airports = [{ airport: 'BVA', city: 'Beauvais', country: 'FR', tz: 'Europe/Paris', lat: 49.45, lng: 2.11, minutes: 75, mode: 'bus' }];
  const b0 = setBriefField(setBriefField(parseTrip('Seattle to Lisbon and Paris, Mar 3 – 10, 2 adults', d.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], d.places), 'between', 'flight', d.places);
  const r = await search(validateBrief(b0, d.places, TODAY, { multiCity: true }), d);
  assert.equal(r.result.plans.length, 0);
  assert.equal(r.result.no_flights.for, 'paris');
  assert.deepEqual(r.result.no_flights.options.map((o: any) => o.airport), ['BVA']);
  // The page: the stop asked about, the airports tried, then the question (as opNoFlightsAsk does).
  let b = setBriefField(b0, 'airport_for', 'paris', d.places);
  b = setBriefField(b, 'no_flights', r.result.no_flights.tried.map((t: any) => t.airport), d.places);
  b = setBriefField(b, 'airport_options', r.result.no_flights.options, d.places);
  const q = b.questions.find((x: any) => String(x.ai || '').startsWith('airport_nf'));
  assert.match(q.text, /found none\. The nearest big airport is Beauvais \(BVA\)/);
  const [field, value] = q.options[0].value.set[0];
  b = setBriefField(b, field, value, d.places);
  assert.deepEqual([b.gateway.airport, b.gateway.for], ['BVA', 'paris']);
  const again = await search(validateBrief(b, d.places, TODAY, { multiCity: true }), d);
  assert.deepEqual(again.ignav.map((x) => x.slice(0, 7)), ['SEA>LIS', 'LIS>BVA', 'BVA>SEA'], 'the stop flown in and out at its other airport');
});

test('Roadmap 11: two stops with no flights are settled one after another; the first answer is kept, hotels stay put', async () => {
  const d: any = { ...data, places: structuredClone(data.places) };
  d.places.cities.paris.alt_airports = [{ airport: 'BVA', city: 'Beauvais', country: 'FR', tz: 'Europe/Paris', lat: 49.45, lng: 2.11, minutes: 75, mode: 'bus' }];
  d.places.cities.porto.alt_airports = [{ airport: 'VGO', city: 'Vigo', country: 'ES', tz: 'Europe/Madrid', lat: 42.23, lng: -8.63, minutes: 90, mode: 'bus' }];
  // Fares exist only to the airports the traveler ends up choosing (one generic offer per route, from the recorded one).
  const OK = new Set(['SEA>LIS', 'LIS>BVA', 'BVA>VGO', 'VGO>SEA']);
  const fare = (from: string, to: string, day: string) => {
    const it = structuredClone(STUB['LIS>OPO'].itineraries[0]);
    it.ignav_id = `ow-${from}-${to}`.toLowerCase();
    Object.assign(it.outbound.segments[0], { departure_airport: from, arrival_airport: to, departure_time_utc: `${day}T09:00:00Z`, arrival_time_utc: `${day}T11:00:00Z` });
    return it;
  };
  const rs = [{ match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, itineraries: OK.has(`${b.origin}>${b.destination}`) ? [fare(b.origin, b.destination, b.departure_date)] : [] } };
  } }, ...routes().slice(1)];
  const answer = (b: any, r: any) => {
    // The page, as opNoFlightsAsk does: the stop asked about, the airports tried, the options, then the first option.
    b = setBriefField(b, 'airport_for', r.result.no_flights.for, d.places);
    b = setBriefField(b, 'no_flights', r.result.no_flights.tried.map((t: any) => t.airport), d.places);
    b = setBriefField(b, 'airport_options', r.result.no_flights.options, d.places);
    const q = b.questions.find((x: any) => String(x.ai || '').startsWith('airport_nf'));
    assert.ok(q, `a question for ${r.result.no_flights.for}`);
    const [field, value] = q.options[0].value.set[0];
    return setBriefField(b, field, value, d.places);
  };
  let b = setBriefField(setBriefField(parseTrip('Seattle to Lisbon, Paris and Porto, Mar 3 – 10, 2 adults', d.places, TODAY, { multiCity: true }), 'city_nights', [3, 2, 2], d.places), 'between', 'flight', d.places);
  b = validateBrief(setBriefField(b, 'between', 'flight', d.places), d.places, TODAY, { multiCity: true });
  b = validateBrief(b, d.places, TODAY, { multiCity: true });
  const r1 = await search(b, d, rs);
  assert.equal(r1.result.no_flights.for, 'paris');
  b = validateBrief(answer(b, r1), d.places, TODAY, { multiCity: true });
  const r2 = await search(b, d, rs);
  assert.deepEqual(r2.ignav.map((x) => x.slice(0, 7)), ['SEA>LIS', 'LIS>BVA', 'BVA>OPO', 'OPO>SEA']);
  assert.equal(r2.result.no_flights.for, 'porto', 'the next stop with no flights is asked about');
  b = answer(b, r2);
  // Paris's answer is kept while Porto is settled; each stop flies in and out at its own pick.
  assert.deepEqual([b.gateway.airport, b.gateway.for, b.stop_airports.map((g: any) => `${g.for}:${g.airport}`)], ['VGO', 'porto', ['paris:BVA']]);
  b = validateBrief(b, d.places, TODAY, { multiCity: true });
  assert.deepEqual(b.stop_airports.map((g: any) => `${g.for}:${g.airport}`), ['paris:BVA']);
  assert.deepEqual(toTrip(b, d.places).segments.filter((s: any) => s.kind === 'stay').map((s: any) => (s.gateway ? s.gateway.airport : s.place)), ['lisbon', 'BVA', 'VGO']);
  const r3 = await search(b, d, rs);
  assert.deepEqual(r3.ignav.map((x) => x.slice(0, 7)), ['SEA>LIS', 'LIS>BVA', 'BVA>VGO', 'VGO>SEA']);
  assert.equal(r3.result.no_flights, undefined);
  // Hotels are still searched in the places themselves (Paris and Porto), never at the airports.
  assert.deepEqual(r3.result.cities.map((c: any) => c.city || c.key), ['lisbon', 'paris', 'porto']);
  // Asking Paris again (its pick found nothing later) brings its own answer back as the current one; Porto's is kept.
  const again = setBriefField(b, 'airport_for', 'paris', d.places);
  assert.deepEqual([again.gateway.airport, again.stop_airports.map((g: any) => `${g.for}:${g.airport}`)], ['BVA', ['porto:VGO']]);
  // A stop dropped takes its airport with it.
  const dropped = setBriefField(b, 'trip', views(editTrip(toTrip(b, d.places), { op: 'stop:remove', id: 's2' }, d.places).trip), d.places);
  assert.equal(dropped.stop_airports, undefined);
});
