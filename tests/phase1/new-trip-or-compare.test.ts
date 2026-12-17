// Rules 16 and 19 (Kamal's review of the chat rules, 2026-12-16). Live: with a Scotland trip open, "search flights for
// Melbourne" became an edit of that trip (its hotels kept). Now the model reads new trip / change / compare from the
// words (rule 19); code only carries out the tool it picked. A scripted model plays both readings; the open trip is the
// sample Seattle → Lisbon run (the code path is the same for any open trip). Also: flights / stays wanted or not, read
// by the model and mapped by code onto the trip model; rule 6 (every reading said). No network but the stubbed model.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { askSystemPrompt, TRIP_LIMITS } from '../../lib/ask/schema.ts';
import { TRIP_LIMITS as LIMITS, toTrip, tripShape } from '../../src/trip/model.js';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { resetLearnedForTests } from '../../lib/places-learned.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const TRIP = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = new Date(NOW).toISOString().slice(0, 10);
beforeEach(() => resetLearnedForTests());

const MELBOURNE = {
  found: true, name: 'Melbourne', country: 'AU', airport: 'MEL', search_code: '', airport_tz: 'Australia/Melbourne',
  airport_lat: -37.6733, airport_lng: 144.8433, center: 'Melbourne CBD', center_lat: -37.8136, center_lng: 144.9631,
  center_aliases: ['cbd'], areas: [], aliases: ['melbourne'], region: 'Oceania',
};
const NOT_FOUND = { found: false, name: '', country: '', airport: '', search_code: '', airport_tz: '', airport_lat: 0, airport_lng: 0, center: '', center_lat: 0, center_lng: 0, center_aliases: [], areas: [], aliases: [], region: '' };

function model(script: any[]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    const first = req.messages[0].content;
    const usage = { input_tokens: 300, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (typeof first === 'string' && (first.startsWith('Place:') || first.startsWith('Country:'))) {
      const hit = first.startsWith('Place: Melbourne') ? MELBOURNE : first.startsWith('Country:') ? { found: false, name: '', url: '', publisher: '' } : NOT_FOUND;
      return { body: { content: [{ type: 'text', text: JSON.stringify(hit) }], usage, stop_reason: 'end_turn' } };
    }
    reqs.push(req);
    const s = script[Math.min(i++, script.length - 1)];
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: t.input })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply, source: 'trip' }], cites: [], change_said: s.said || 'none', heard: 'change', ...(s.place_asked ? { place_asked: s.place_asked } : {}) }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs };
}
const PAGE = { sections: [{ title: 'Your picks', items: [], lines: [] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'plans' }], on_demand: [] } };

async function ask(message: string, script: any[]) {
  const store = new MemoryStore();
  const settings0 = readSettings({});
  let n = 0;
  await runSearch(await lisbonBrief(), { relaxations: [] }, { settings: settings0, budget: budgetFor(settings0, store).budget, store, sources: chooseSources(settings0, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => TRIP }, () => {});
  const before = await store.getCounter(`searches_${DAY}`);
  const settings = liveSettings({});
  const m = model(script);
  const d = { ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) };
  const r = await askItinera({ screen: 'plans', message, run_id: TRIP, page: PAGE, view: { state: 'results', trips: [], categories: [] }, picked: { open_step: 'flights' }, today: '2026-11-16' },
    { settings, budget: budgetFor(settings, store).budget, store, fetch: m.fn as any, sources: { sample: false }, data: d, env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  return { r, m, spent: (await store.getCounter(`searches_${DAY}`)) - before };
}

test('rule 16: the limits the model reads are the ones validateTrip enforces (every shape of the trip model)', () => {
  assert.equal(TRIP_LIMITS, `Itinera plans round-trip, one-way, open-jaw, flight-only or stay-only trips: up to ${LIMITS.stays} stops, ${LIMITS.flights} flights, ${LIMITS.nights} nights, ${LIMITS.travelers} travelers.`);
  const p = askSystemPrompt({ onePage: true });
  assert.ok(p.includes(`16. ${TRIP_LIMITS}`));
  assert.doesNotMatch(p, /1 or 2 cities|round trips to/);
});

test('rule 19 · a trip open + "search flights for Melbourne" → plan_trip: a new trip, nothing of the open one carried over, nothing searched yet', async () => {
  const { r, spent } = await ask('search flights for Melbourne', [
    { tools: [{ name: 'plan_trip', input: { agreed: '', ready_to_search: true, places: ['Melbourne'], new_trip: false, home_city: '' } }] },
    { reply: 'Planning a new trip to Melbourne.', said: 'plan' },
  ]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.tools, ['plan_trip']);
  const a = r.body.actions.find((x: any) => x.type === 'plan');
  assert.ok(a, JSON.stringify(r.body.actions));
  assert.deepEqual([a.places, a.ready, a.agreed], [['melbourne'], true, '']);
  assert.match(a.what, /^Planning a new trip to Melbourne \(the last one stays in Your trips\)/);
  assert.ok(!r.body.actions.some((x: any) => ['brief', 'versions', 'search'].includes(x.type)), 'not an edit of the open trip, not a version');
  assert.doesNotMatch(JSON.stringify(a), /lisbon|hotel/i, 'the open trip\'s place and hotels are not carried over');
  assert.equal(r.body.proposal, null);
  assert.equal(spent, 0, 'the page searches the new trip itself, after its own questions');
});

test('rule 19 · a trip open + "add Melbourne too" → versions: Melbourne beside the open trip (a proposal, searched only after their yes)', async () => {
  const { r, spent } = await ask('add Melbourne too', [
    { tools: [{ name: 'versions', input: { do: 'add', add: [{ start: '2027-10-04', end: '2027-10-11', destination_city: 'Melbourne' }] } }] },
    { reply: 'I can add Melbourne next to this trip.', said: 'version', place_asked: 'Melbourne' },
  ]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.tools, ['versions']);
  assert.deepEqual(r.body.proposal.chips, ['Melbourne']);
  assert.match(r.body.proposal.note, /^Add Melbourne to compare\?/);
  assert.ok(!r.body.actions.some((x: any) => x.type === 'plan'), 'no new trip');
  assert.equal(spent, 0);
});

// ---- Flights / stays in plain words, and rule 6 -------------------------------------------------------------------
const PBC = { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', cities: [], city_nights: [], between_mode: 'unchanged', stops: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, seats: 'unchanged', recheck: false, stay_style: 'unchanged', hotel_nights: -1, dates_asked: false, flights: '', stays: '', flights_to_airport: '', answer_is_yes: false };

test('booking · "just flights to Tokyo" → plan_trip flights yes, stays no; the page puts it on the trip model as flight-only; the reply says its reading', async () => {
  const reading = 'Planning flights only to Tokyo: I took "just flights" as no hotel.';
  const { r, spent } = await ask('just flights to Tokyo', [
    { tools: [{ name: 'plan_trip', input: { agreed: '', ready_to_search: true, places: ['Tokyo'], new_trip: false, home_city: '', flights: 'yes', stays: 'no' } }] },
    { reply: reading, said: 'plan' },
  ]);
  const a = r.body.actions.find((x: any) => x.type === 'plan');
  assert.deepEqual([a.places, a.booking], [['tokyo'], { flights: 'yes', stays: 'no' }]);
  assert.equal(r.body.parts.map((p: any) => p.text).join(' '), reading, 'rule 6: the reading is said, and kept');
  assert.equal(spent, 0);
  // What the page does with it after reading their words (opStartTrip): their own place in Tokyo, flights both ways.
  const b = setBriefField(parseTrip('Seattle to Tokyo, Mar 3 - 10 2027, 2 adults', data.places, '2026-11-16'), 'booking', a.booking, data.places);
  assert.equal(tripShape(toTrip(b, data.places)), 'flight-only');
  assert.match(askSystemPrompt({ onePage: true }), /Always say what you read or assumed from their words/);
});

test('booking · "only hotels in Lisbon" on the open Lisbon trip → propose_brief_change flights no: a stays-only trip, proposed (nothing searched); no flights and no hotels is refused', async () => {
  const { r, m, spent } = await ask('only hotels in Lisbon, we will drive', [
    { tools: [{ name: 'propose_brief_change', input: { ...PBC, flights: 'no' } }] },
    { reply: 'I read that as hotels only, no flights. Search again with hotels only?', said: 'proposal' },
  ]);
  assert.ok(r.body.proposal, JSON.stringify(r.body).slice(0, 400));
  assert.deepEqual(r.body.proposal.chips, ['Lisbon 7 → Lisbon 7, no flights']);
  assert.equal(spent, 0, 'searched only after their yes');
  const b = setBriefField(parseTrip('Seattle to Lisbon, Oct 4 - 11 2027, 2 adults', data.places, '2026-11-16'), 'booking', { flights: 'no', stays: '' }, data.places);
  assert.equal(tripShape(toTrip(b, data.places)), 'stay-only');
  const none = await ask('nothing booked please', [{ tools: [{ name: 'propose_brief_change', input: { ...PBC, flights: 'no', stays: 'no' } }] }, { reply: 'What should I plan?', said: 'none' }]);
  assert.match(JSON.parse(none.m.reqs[1].messages.at(-1).content[0].content).error, /nothing to plan/);
  assert.equal(none.r.body.proposal, null);
  void m;
});
