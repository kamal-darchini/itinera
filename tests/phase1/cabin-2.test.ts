// CABIN-2 (Kamal: "can we get premium economy or business flight fares? why is this feature not on yet? I asked
// 3 times"): 2-city trips choose the cabin per flight. POST /api/cabin { run_id, cabin, leg } = ONE Ignav one-way
// call for that leg, cached 3 h, judged as the search judged the leg; a leg with none says so. The chat's cabin is
// a fare check per flight (cabin_fares → a proposal stating the count → the typed yes), never a new search.
// Recorded fixtures and stubs only: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { cabinFlights, cabinPriced } from '../../lib/cabin.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, budgetFor, fakeFetch, liveSettings, recorded, lisbonBrief, providerRoutes } from './helpers.ts';

const RUN = '00000000-0000-4000-8000-000000000001';
const ONE_RUN = '00000000-0000-4000-8000-000000000002';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = `searches_${new Date(NOW).toISOString().slice(0, 10)}`;
const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
const ENV = { ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_ONE_PAGE: 'true' };

/** The Ignav one-way stub, by route; in another cabin the same schedules at ×3.2 (none for `noneOn` routes). */
function oneWay(noneOn: string[] = []) {
  return { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    const route = `${b.origin}>${b.destination}`;
    const its = (STUB[route] || { itineraries: [] }).itineraries;
    const economy = b.cabin_class === 'economy';
    const itineraries = economy ? its : noneOn.includes(route) ? [] : its.map((it: any) => ({ ...it, cabin_class: b.cabin_class, ignav_id: `${it.ignav_id}-${b.cabin_class}`, price: { ...it.price, amount: Math.round(it.price.amount * 3.2) } }));
    return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, itineraries } };
  } };
}
const multiRoutes = (noneOn: string[] = []) => [
  oneWay(noneOn),
  { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
];
const oneWays = (calls: any[]) => calls.filter((c) => c.url === 'https://ignav.com/api/fares/one-way').map((c) => { const b = JSON.parse(c.init.body); return `${b.origin}>${b.destination} ${b.cabin_class}`; });
const providerCalls = (calls: any[]) => calls.filter((c) => /ignav|liteapi|travelpayouts/.test(c.url));

/** A finished live 2-city search (Seattle → Lisbon → Porto → Seattle, economy), then the same deps for /api/cabin. */
async function twoCity(noneOn: string[] = []) {
  const settings = liveSettings(ENV);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([...multiRoutes(noneOn), modelRoute()]);
  let t = NOW;
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => t, newId: () => RUN };
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  await runSearch(brief, {}, deps, (e) => events.push(e));
  const result = events.find((e) => e.type === 'result').result;
  assert.equal(result.multi, true);
  return { deps, calls: f.calls, budget, store, result, brief, settings, advance: (ms: number) => { t += ms; } };
}

// ---- The stubbed model for the chat (one scripted step per round) ---------------------------------------
let script: any[] = [];
let k = 0;
function modelRoute() {
  return { match: (u: string) => u === ANTHROPIC, respond: () => {
    const s = script.shift() || { reply: 'Done.' };
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((x: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: x.name, input: x.input })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: 'our_data' }], cites: [], change_said: s.said || 'none', heard: 'change' }) }], stop_reason: 'end_turn', usage } };
  } };
}
const PROPOSE_DEFAULTS = { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], between_mode: 'unchanged', cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, seats: 'unchanged', recheck: false };
async function chat(h: Awaited<ReturnType<typeof twoCity>>, runId: string, message: string, steps: any[], extra: any = {}) {
  script = [...steps];
  const before = h.calls.length;
  const r = await askItinera({ screen: 'plans', run_id: runId, message, today: '2026-11-16', page: { sections: [], in_view: null }, ...extra },
    { settings: h.settings, budget: h.budget, store: h.store, fetch: h.deps.fetch, sources: h.deps.sources, data, env: ENV, now: h.deps.now } as any);
  return { r, calls: h.calls.slice(before) };
}

// ---- POST /api/cabin per leg -------------------------------------------------------------------------------

test('CABIN-2: Business on the long flight out is exactly 1 Ignav one-way call for that leg; flights tagged, judged, with no hotel call', async () => {
  const h = await twoCity();
  const mark = h.calls.length;
  const searches = await h.store.getCounter(DAY);
  const ig = (await h.budget.usage()).calls_today.ignav;
  const r = await cabinFlights({ run_id: RUN, cabin: 'business', leg: 'out' }, h.deps);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(oneWays(h.calls.slice(mark)), ['SEA>LIS business'], 'one call, that leg, in Business');
  assert.equal(providerCalls(h.calls.slice(mark)).length, 1, 'no hotel call');
  assert.equal((await h.budget.usage()).calls_today.ignav, ig + 1);
  assert.equal(await h.store.getCounter(DAY), searches, 'not a search against the daily cap');
  assert.equal(r.body.leg, 'out');
  assert.ok(r.body.flights.length >= 1);
  for (const f of r.body.flights) {
    assert.equal(f.cabin, 'business');
    assert.match(f.id, /^business:/, 'never the id of an economy flight');
    assert.ok(Array.isArray(f.failures));
  }
  const eco = h.result.legs[0].flights[0];
  assert.ok(r.body.flights[0].total > eco.total, 'business costs more (fixture ×3.2)');
  const step: any = (await h.store.getRun(RUN))!.steps.find((s: any) => s.step === 'cabin_flights');
  assert.deepEqual([step.status, step.calls, step.details], ['done', 1, { cabin: 'business', leg: 'out' }]);
});

test('CABIN-2: cached per leg for 3 h (0 calls again); another leg is its own call; two taps at once share one; "everywhere" is one call per leg', async () => {
  const h = await twoCity();
  await cabinFlights({ run_id: RUN, cabin: 'business', leg: 'out' }, h.deps);
  let mark = h.calls.length;
  const again = await cabinFlights({ run_id: RUN, cabin: 'business', leg: 'out' }, h.deps);
  assert.equal(again.status, 200);
  assert.ok(again.body.cached, 'from the cache');
  assert.equal(h.calls.length, mark, '0 calls');
  assert.equal(await cabinPriced(h.deps, RUN, 'business', 'out'), true);
  assert.equal(await cabinPriced(h.deps, RUN, 'business', 'home'), false);
  const [a, b] = await Promise.all([cabinFlights({ run_id: RUN, cabin: 'business', leg: 'home' }, h.deps), cabinFlights({ run_id: RUN, cabin: 'business', leg: 'home' }, h.deps)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.deepEqual(oneWays(h.calls.slice(mark)), ['OPO>SEA business'], 'one call for both taps');
  mark = h.calls.length;
  await Promise.all(['out', 'between', 'home'].map((leg) => cabinFlights({ run_id: RUN, cabin: 'premium_economy', leg }, h.deps)));
  assert.deepEqual(oneWays(h.calls.slice(mark)).sort(), ['LIS>OPO premium_economy', 'OPO>SEA premium_economy', 'SEA>LIS premium_economy']);
  h.advance(3 * 3600_000 + 1);
  assert.equal(await cabinPriced(h.deps, RUN, 'business', 'out'), false, 'after 3 h it is priced again on the next tap');
});

test('CABIN-2: a leg with no fares in that cabin answers with none (the page says so on that leg); no other call', async () => {
  const h = await twoCity(['LIS>OPO']);
  const mark = h.calls.length;
  const r = await cabinFlights({ run_id: RUN, cabin: 'business', leg: 'between' }, h.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.looked, r.body.flights.length], [0, 0]);
  assert.deepEqual(oneWays(h.calls.slice(mark)), ['LIS>OPO business']);
});

// ---- By chat: cabin_fares, a proposal with the count, then the typed yes ------------------------------------

test('CABIN-2 chat: "business on the long flights" is a proposal for 2 fare checks (code-made line), no call; the yes is the cabin action (legs only), still no call, no search', async () => {
  const h = await twoCity();
  const searches = await h.store.getCounter(DAY);
  const one = await chat(h, RUN, 'business class on the long flights', [{ tools: [{ name: 'cabin_fares', input: { cabin: 'business', flights: ['out', 'home'] } }] }, { reply: 'This checks business fares on your 2 long flights. Go ahead?' }]);
  assert.equal(one.r.status, 200, JSON.stringify(one.r.body));
  assert.deepEqual(one.r.body.actions, [], 'nothing done before the yes');
  assert.equal(one.r.body.proposal.kind, 'cabin');
  assert.equal(one.r.body.proposal.note, 'This checks business fares on 2 flights (2 searches).');
  assert.deepEqual(one.r.body.proposal.chips, ['Business on Seattle → Lisbon, Porto → Seattle']);
  assert.equal(providerCalls(one.calls).length, 0, 'no fare call from the chat itself');
  const two = await chat(h, RUN, 'yes please', [{ tools: [{ name: 'run_search', input: { proposal_id: one.r.body.proposal.id } }] }, { reply: 'Checking those fares now.', said: 'search' }],
    { last_proposal_id: one.r.body.proposal.id, turns: [{ role: 'traveler', text: 'business class on the long flights' }, { role: 'itinera', text: 'This checks business fares on your 2 long flights. Go ahead?' }] });
  assert.equal(two.r.status, 200, JSON.stringify(two.r.body));
  assert.deepEqual(two.r.body.actions.map((a: any) => [a.type, a.cabin, a.legs]), [['cabin', 'business', ['out', 'home']]]);
  assert.equal(providerCalls(two.calls).length, 0, 'the page makes the fare calls (POST /api/cabin), one per leg');
  assert.equal(await h.store.getCounter(DAY), searches, 'no new search');
  // The page then loads them (one call each); asked again, they are free and switch at once.
  await cabinFlights({ run_id: RUN, cabin: 'business', leg: 'out' }, h.deps);
  await cabinFlights({ run_id: RUN, cabin: 'business', leg: 'home' }, h.deps);
  const back = await chat(h, RUN, 'show business again', [{ tools: [{ name: 'cabin_fares', input: { cabin: 'business', flights: ['out', 'home'] } }] }, { reply: 'Business is back on both.', said: 'choose' }]);
  assert.equal(back.r.body.proposal, null, 'priced already: no proposal');
  assert.deepEqual(back.r.body.actions.map((a: any) => [a.type, a.legs]), [['cabin', ['out', 'home']]]);
  assert.equal(providerCalls(back.calls).length, 0);
  // Back to economy (the search's own) is free on every flight.
  const eco = await chat(h, RUN, 'economy again', [{ tools: [{ name: 'cabin_fares', input: { cabin: 'economy', flights: [] } }] }, { reply: 'Economy on every flight again.', said: 'choose' }]);
  assert.deepEqual(eco.r.body.actions.map((a: any) => [a.type, a.cabin, a.legs]), [['cabin', 'economy', ['out', 'between', 'home']]]);
});

test('CABIN-2 chat: a cabin through propose_brief_change on searched results is the same fare check, never a new search proposal', async () => {
  const h = await twoCity();
  const r = await chat(h, RUN, 'premium economy please', [{ tools: [{ name: 'propose_brief_change', input: { ...PROPOSE_DEFAULTS, cabin: 'premium_economy' } }] }, { reply: 'This checks premium economy on all 3 flights. Go ahead?' }]);
  assert.equal(r.r.status, 200, JSON.stringify(r.r.body));
  assert.equal(r.r.body.proposal.kind, 'cabin');
  assert.equal(r.r.body.proposal.note, 'This checks premium economy fares on 3 flights (3 searches).');
  assert.equal(providerCalls(r.calls).length, 0);
});

test('CABIN-2 chat: a 1-city trip is one fare check on its flight', async () => {
  const settings = liveSettings(ENV);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([...providerRoutes().filter((x) => !x.match(ANTHROPIC, {})), modelRoute()]);
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW, newId: () => ONE_RUN };
  await runSearch(await lisbonBrief(), {}, deps, () => {});
  const h: any = { deps, calls: f.calls, budget, store, settings };
  const r = await chat(h, ONE_RUN, 'can I see business fares?', [{ tools: [{ name: 'cabin_fares', input: { cabin: 'business', flights: [] } }] }, { reply: 'This checks business fares on your flight. Go ahead?' }]);
  assert.equal(r.r.body.proposal.note, 'This checks business fares on your flight (1 search).');
  assert.deepEqual(r.r.body.proposal.chips, ['Business on your flight']);
});

// ---- Kamal: "AI chat said cannot compare economy and premium economy. It said it only can do a different search." ----

test('CABIN-2 eval: "compare economy and premium economy" → a proposal for 3 fare checks → yes → the compare action (per-leg calls only, on the page), never a new search', async () => {
  const h = await twoCity();
  const searches = await h.store.getCounter(DAY);
  const one = await chat(h, RUN, 'compare economy and premium economy', [{ tools: [{ name: 'cabin_fares', input: { cabin: 'premium_economy', flights: [], mode: 'compare' } }] }, { reply: 'This checks premium economy on your 3 flights, next to economy. Go ahead?' }]);
  assert.equal(one.r.status, 200, JSON.stringify(one.r.body));
  assert.equal(one.r.body.proposal.note, 'This checks premium economy fares on 3 flights (3 searches).');
  assert.deepEqual(one.r.body.proposal.chips, ['Premium economy prices next to Economy on Seattle → Lisbon, Lisbon → Porto, Porto → Seattle']);
  assert.doesNotMatch(JSON.stringify(one.r.body.parts), /only (can )?do a (different|new) search/i);
  const two = await chat(h, RUN, 'yes', [{ tools: [{ name: 'run_search', input: { proposal_id: one.r.body.proposal.id } }] }, { reply: 'Pricing premium economy next to economy now.', said: 'search' }], { last_proposal_id: one.r.body.proposal.id });
  assert.deepEqual(two.r.body.actions.map((a: any) => [a.type, a.cabin, a.mode, a.legs.length]), [['cabin', 'premium_economy', 'compare', 3]]);
  assert.equal(providerCalls([...one.calls, ...two.calls]).length, 0, 'the page makes the 3 fare calls itself (POST /api/cabin)');
  assert.equal(await h.store.getCounter(DAY), searches, 'no new search');
  // The trip's own cabin can't be "compared" with itself: the tool says so.
  const same = await chat(h, RUN, 'compare economy', [{ tools: [{ name: 'cabin_fares', input: { cabin: 'economy', flights: [], mode: 'compare' } }] }, { reply: 'Which cabin should I compare with economy?' }]);
  assert.deepEqual(same.r.body.actions, []);
  assert.equal(same.r.body.proposal, null);
});

test('CABIN-2 eval: "my trip in economy vs premium economy" → a version proposal (same hotels) → yes → the version action; no hotel or search call', async () => {
  const h = await twoCity();
  const one = await chat(h, RUN, 'compare my trip in economy vs premium economy', [{ tools: [{ name: 'cabin_fares', input: { cabin: 'premium_economy', flights: [], mode: 'version' } }] }, { reply: 'This checks premium economy on your 3 flights and puts it beside your trip. Go ahead?' }]);
  assert.deepEqual(one.r.body.proposal.chips, ['Premium economy beside your trip (same dates and hotels)']);
  const two = await chat(h, RUN, 'yes', [{ tools: [{ name: 'run_search', input: { proposal_id: one.r.body.proposal.id } }] }, { reply: 'Adding premium economy beside your trip.', said: 'version' }], { last_proposal_id: one.r.body.proposal.id });
  assert.deepEqual(two.r.body.actions.map((a: any) => [a.type, a.mode]), [['cabin', 'version']]);
  assert.equal(providerCalls([...one.calls, ...two.calls]).length, 0);
});

test('CABIN-2: a cabin version reopened reads the 3 h copy only (cached_only: no call on a miss); the record keeps its cabin', async () => {
  const h = await twoCity();
  const mark = h.calls.length;
  const miss = await cabinFlights({ run_id: RUN, cabin: 'premium_economy', leg: 'out', cached_only: true }, h.deps);
  assert.deepEqual([miss.status, miss.body.reason], [404, 'not_cached']);
  assert.equal(h.calls.length, mark, 'no call');
  await cabinFlights({ run_id: RUN, cabin: 'premium_economy', leg: 'out' }, h.deps);
  const hit = await cabinFlights({ run_id: RUN, cabin: 'premium_economy', leg: 'out', cached_only: true }, h.deps);
  assert.equal(hit.status, 200);
  assert.ok(hit.body.cached);
  const { cleanVersion } = await import('../../lib/versions.ts');
  assert.equal(cleanVersion({ id: 'v2', run: RUN, label: 'Premium economy', sub: 'Same dates and hotels', state: 'landed', cabin: 'premium_economy' })!.cabin, 'premium_economy');
  assert.equal(cleanVersion({ id: 'v2', run: RUN, label: 'x', sub: '', state: 'landed', cabin: 'luxury' })!.cabin, undefined);
});
