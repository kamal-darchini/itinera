// BACK-1 (PL, 2026-11-22): on a trip, "go back N steps" / "go back one step" means the journey's own steps (the
// steps bar: Flights → each city's hotel → Your plan), whatever path led there, stopping at the flights. It never
// leaves the trip: only "start over" / Home goes to the first page. Live (READ-1): after the chat jumped straight to
// the Porto hotel, "go back two steps" went to the first page, because the page's own history was counted.
// A stubbed model only: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { packJson } from '../../lib/trip.ts';
import { data, NOW, budgetFor, fakeFetch, liveSettings } from './helpers.ts';

const ID2 = '22222222-3333-4444-8555-666666666666';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';

/** A stored 2-city run (Lisbon 4 + Porto 3), from the sample offers: no provider call. */
async function twoCity() {
  const store = new MemoryStore();
  const { parseTrip, setBriefField, multiCityDates } = await import('../../src/intake/parse.js');
  const { runMultiCuration, multiLegs, cityBrief } = await import('../../src/curation/multi.js');
  const { searchSampleOneWay, sampleCityStays } = await import('../../src/search/sample-adapter.js');
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, '2026-11-16', { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l: any) => ({ ...l, raws: searchSampleOneWay(b, l, data.offers, data.airports, NOW) }));
  const result: any = runMultiCuration({ brief: b, config: data.config, airports: data.airports, places: data.places, now: NOW, dates, legs, cityStays: (city: string, w: any) => sampleCityStays(cityBrief(b, city, data.places), city, w, data.offers, NOW), maxWindows: 2 });
  await store.createRun({ id: ID2, status: 'done', brief: b, created_at: new Date(NOW).toISOString(), steps: [] } as any);
  await store.saveResult({ run_id: ID2, checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], json: packJson(JSON.stringify(result)) } as any);
  return store;
}

/** The model asks for go_to back (view = N), then replies; every request is kept. */
function model(n: string, said = 'go') {
  const reqs: any[] = [];
  let i = 0;
  const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    reqs.push(JSON.parse(init.body));
    if (i++ === 0) return { body: { content: [{ type: 'tool_use', id: 'tu_1', name: 'go_to', input: { place: 'back', view: n } }], stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'tool_use', id: 'tu_2', name: 'reply', input: { parts: [{ text: 'Done.', source: 'trip' }], cites: [], change_said: said, heard: 'change' } }], stop_reason: 'tool_use', usage } };
  } }]);
  return { fn: f.fn, reqs };
}

const PAGE = { sections: [{ title: 'Your picks', items: [], lines: ['Flights · Lisbon hotel · Porto hotel · Your plan'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: ['flights-all', 'hotels-all'] } };
const T = (place: string, label: string) => ({ place, label });
const START = T('start', 'the first page');

async function back(o: { n: string; state: 'results' | 'plan'; step: string; trail: any[]; said?: string }) {
  const store = await twoCity();
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, store);
  const m = model(o.n, o.said);
  const r = await askItinera({ screen: o.state === 'plan' ? 'plan' : 'plans', message: `go back ${o.n} steps`, run_id: ID2, page: PAGE, picked: { open_step: o.step, ...(o.state === 'plan' ? { plan_key: 'cheapest' } : {}) }, view: { state: o.state, trips: [], categories: [], trail: o.trail }, today: '2026-11-16' },
    { settings, budget, store, fetch: m.fn as any, sources: { sample: false }, data, env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  const result = m.reqs[1] ? JSON.parse(m.reqs[1].messages.at(-1).content[0].content) : null;
  return { r, result, snapshot: m.reqs[0].messages[0].content[0].text };
}

test('BACK-1 the chat jumped straight to the Porto hotel: "go back two steps" is the flights, not the first page', async () => {
  const { r, snapshot } = await back({ n: '2', state: 'results', step: 'hotel_porto', trail: [START, T('flights', 'the flights'), T('hotel_porto', 'the Porto hotel')] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions.map((a: any) => [a.type, a.place, a.what]), [['go', 'flights', 'Back to the flights']]);
  assert.ok(!r.body.actions.some((a: any) => a.place === 'start'), 'never off the trip');
  assert.match(snapshot, /back along this trip's steps \(the Lisbon hotel ← the flights\), stopping at the flights/);
});

test('BACK-1 "go back one step" from the Porto hotel is the Lisbon hotel, whatever the page\'s history says', async () => {
  const { r } = await back({ n: '1', state: 'results', step: 'hotel_porto', trail: [START, T('hotel_porto', 'the Porto hotel')] });
  assert.deepEqual(r.body.actions.map((a: any) => [a.place, a.what]), [['hotel_lisbon', 'Back to the Lisbon hotel']]);
});

test('BACK-1 "go back five steps" from the plan stops at the flights', async () => {
  const { r, result } = await back({ n: '5', state: 'plan', step: 'plan', trail: [START, T('plan', 'your plan')] });
  assert.deepEqual(r.body.actions.map((a: any) => a.place), ['flights']);
  assert.match(result.note, /The flights are the first step of this trip, so the page stopped there/);
});

test('BACK-1 "go back one step" on the flights: the page stays, with a calm line (nothing changed)', async () => {
  const { r, result } = await back({ n: '1', state: 'results', step: 'flights', trail: [START, T('flights', 'the flights')], said: 'none' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions, []);
  assert.equal(result.moved, 'none');
  assert.match(result.note, /first step of this trip: there is no step before it, so the page stays as it is \(only "start over" leaves the trip\)/);
});
