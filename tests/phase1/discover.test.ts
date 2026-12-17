// DISCOVER-1 (docs/specs/discover.md, decision #109): "where should I go?". The acceptance criteria with a
// stubbed model (the chat's loop, the suggestion template and the city lookups) and stubbed Travelpayouts
// fares. Any other URL fails the test, so no paid search can run.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { discover, noMoney, noFigures, notPast, pickFare, driveHours, discoverSystemPrompt, discoverSchema, type DiscoverQuery } from '../../lib/discover.ts';
import { resetLearnedForTests } from '../../lib/places-learned.ts';
import { travelpayoutsMonthFares } from '../../lib/providers/travelpayouts.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, NOW, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

beforeEach(() => resetLearnedForTests());
const fresh = () => ({ ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) });
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const TP = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';

// The places the stubbed lookup knows (checkCity-shaped replies).
const CITY: Record<string, any> = {
  funchal: { name: 'Funchal', country: 'PT', airport: 'FNC', airport_tz: 'Atlantic/Madeira', airport_lat: 32.6979, airport_lng: -16.7745, center: 'Zona Velha', center_lat: 32.6497, center_lng: -16.9086 },
  hilo: { name: 'Hilo', country: 'US', airport: 'ITO', airport_tz: 'Pacific/Honolulu', airport_lat: 19.7214, airport_lng: -155.0485, center: 'Downtown Hilo', center_lat: 19.7241, center_lng: -155.0868 },
  'la fortuna': { name: 'La Fortuna', country: 'CR', airport: 'SJO', airport_tz: 'America/Costa_Rica', airport_lat: 9.9939, airport_lng: -84.2088, center: 'La Fortuna centro', center_lat: 10.4678, center_lng: -84.6427 },
  'ponta delgada': { name: 'Ponta Delgada', country: 'PT', airport: 'PDL', airport_tz: 'Atlantic/Azores', airport_lat: 37.7412, airport_lng: -25.6979, center: 'Centro', center_lat: 37.7397, center_lng: -25.6686 },
  kaikoura: { name: 'Kaikoura', country: 'NZ', airport: 'CHC', airport_tz: 'Pacific/Auckland', airport_lat: -43.4894, airport_lng: 172.5322, center: 'Kaikoura town', center_lat: -42.4008, center_lng: 173.6814 }, // ~150 km+: fails
};
const lookup = (asked: string) => {
  const k = asked.split(',')[0].trim().toLowerCase();
  const c = CITY[k];
  if (!c) return { found: false, name: '', country: '', airport: '', search_code: '', airport_tz: '', airport_lat: 0, airport_lng: 0, center: '', center_lat: 0, center_lng: 0, center_aliases: [], areas: [], aliases: [], region: '' };
  return { found: true, search_code: '', center_aliases: [], areas: [], aliases: [k], region: 'Europe', ...c };
};
const idea = (name: string, country: string, kind = 'town', why = 'Warm, green and quiet, with forest walks.') => ({ name, area: '', country, kind, why, best_time: 'Mar–May, mild, about 22 °C', month: '2027-03' });
const WARM = [idea('Funchal', 'PT', 'island', 'Laurel forests and mild March days, quiet levada walks.'), idea('Hilo', 'US', 'island'), idea('La Fortuna', 'CR', 'park')];
const body = (o: any) => ({ content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 600, output_tokens: 400 }, stop_reason: 'end_turn' });
const fare = (dest: string, price: number) => ({ origin: 'SEA', destination: dest, price, airline: 'TP', departure_at: '2027-03-10T10:00:00-08:00', return_at: '2027-03-15T12:00:00+00:00', transfers: 1, return_transfers: 1, duration_to: 840, duration_back: 840 });

/** The stubbed network: discovery rounds (in order), city lookups, entry pages, fares; the ask loop's model when given. */
function net(o: { rounds: any[][]; fares?: Record<string, any[]>; model?: (req: any) => any }) {
  let round = 0;
  const discoverReqs: any[] = [];
  const f = fakeFetch([
    { match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
      const req = JSON.parse(init.body);
      const first = typeof req.messages[0].content === 'string' ? req.messages[0].content : '';
      if (first.startsWith('Discover:')) { discoverReqs.push(req); return { body: body({ places: o.rounds[Math.min(round++, o.rounds.length - 1)] }) }; }
      if (first.startsWith('Place:')) return { body: body(lookup(first.slice(6).trim())) };
      if (first.startsWith('Country:')) return { body: body({ found: false, name: '', url: '', publisher: '' }) };
      if (o.model) return { body: o.model(req) };
      throw new Error('unexpected model call');
    } },
    { match: (u) => u.startsWith(TP), respond: (u) => ({ body: { success: true, currency: 'usd', data: (o.fares || {})[new URL(u).searchParams.get('destination')!] || [] } }) },
  ]);
  return { fn: f.fn as any, calls: f.calls, discoverReqs, haikuCalls: () => discoverReqs.length };
}

const Q = (o: Partial<DiscoverQuery> = {}): DiscoverQuery => ({ words: 'somewhere warm with forests, 5 nights in March, 2 adults', from: 'Seattle', fromSaid: false, month: '2027-03', start: '', end: '', nights: 5, adults: 2, children: [], driveLimitH: 3, driveSaid: 'up to 3 hours is fine', n: 3, exclude: [], today: '2026-11-16', ...o });
function deps(n: ReturnType<typeof net>, extra: any = {}) {
  const settings = liveSettings({});
  const { budget, store } = budgetFor(settings);
  return { settings, budget, store, fetch: n.fn, data: fresh(), nearby: travelpayoutsMonthFares('test-tp'), now: NOW, ...extra };
}
const BIG = ['lisbon', 'paris', 'london', 'rome', 'tokyo', 'new york', 'barcelona', 'madrid', 'berlin', 'bangkok', 'dubai', 'istanbul', 'singapore', 'hong kong', 'los angeles', 'amsterdam', 'prague', 'vienna', 'seoul', 'san jose', 'washington', 'lima'];

test('AC1 + AC2: warm with forests → 3 cards, each with a why, a best time, an airport and a door-to-door line; one is a small place; 0 paid searches', async () => {
  const n = net({ rounds: [WARM], fares: { FNC: [fare('FNC', 590)], ITO: [fare('ITO', 410)], SJO: [fare('SJO', 380)] } });
  const d = deps(n);
  const out: any = await discover(Q(), d);
  assert.equal(out.cards.length, 3);
  for (const c of out.cards) {
    assert.ok(c.why && c.best_time.endsWith("Itinera's read") && /^[A-Z]{3}$/.test(c.airport) && c.door.startsWith('about '), c.name);
    assert.match(c.getting_there, new RegExp(`^Fly to ${c.airport}, about .+ by road$`));
  }
  assert.ok(out.cards.some((c: any) => !BIG.includes(c.name.toLowerCase())), 'at least one is not a capital or a top-20 city');
  assert.match(discoverSystemPrompt(), /not only big cities/);
  assert.equal(n.haikuCalls(), 1);
  // Nothing but the model and the free cached fares was called; the day's searches are untouched.
  assert.ok(n.calls.every((c) => c.url === ANTHROPIC || c.url.startsWith(TP)));
  assert.equal(await d.store.getCounter(`searches_${new Date(NOW).toISOString().slice(0, 10)}`).catch(() => 0), 0);
  // The template carries the meaning (#58): the AI writes words, code writes numbers.
  assert.match(JSON.stringify(discoverSchema()), /No prices, flight times, durations or distances/);
});

test('AC3: a place that fails the check (unknown, airport past the drive) is dropped; one replacement round keeps 3', async () => {
  const n = net({ rounds: [[idea('Atlantis', 'GR'), WARM[0], WARM[2]], [WARM[1]]], fares: {} });
  const out: any = await discover(Q(), deps(n));
  assert.deepEqual(out.cards.map((c: any) => c.name), ['Funchal', 'La Fortuna', 'Hilo']);
  assert.equal(out.dropped, 1);
  assert.equal(n.haikuCalls(), 2, 'asked once for replacements');
  assert.deepEqual(JSON.parse(n.discoverReqs[1].messages[0].content.slice(9)).exclude.includes('atlantis'), true);
  // Their limit is the AI's reading of their words: 1 h drops La Fortuna (about 1.5 h by road from SJO).
  const tight: any = await discover(Q({ driveLimitH: 1 }), deps(net({ rounds: [WARM, []] })));
  assert.ok(!tight.cards.some((c: any) => c.name === 'La Fortuna'));
  assert.ok(driveHours({ anchor_lat: 10.4678, anchor_lng: -84.6427 }, { lat: 9.9939, lng: -84.2088 }) > 1);
});

test('AC4: every $ is a cached fare, "about … cached"; no fare → "Fare on search"; no $ in the AI\'s words', async () => {
  const words = [{ ...WARM[0], why: 'Laurel forests, flights from $450 and quiet walks.', best_time: 'Mar–May, about €80 a night, 22 °C' }, WARM[1], WARM[2]];
  const out: any = await discover(Q(), deps(net({ rounds: [words], fares: { FNC: [fare('FNC', 590), fare('FNC', 700)] } })));
  const [f, h] = out.cards;
  assert.equal(f.flights, 'about $1,180 for 2, cached');
  assert.equal(f.fare_party, 1180);
  assert.match(f.door, /^about 14 h 30 min, 1 stop$/); // 840 min + the 25-min transfer, to ½ h
  assert.equal(h.flights, 'Fare on search');
  assert.match(h.door, /a distance estimate$/);
  for (const c of out.cards) assert.doesNotMatch(`${c.why} ${c.best_time}`, /[$€£]/);
  assert.equal(noMoney('Cheap: $1,200 for two, or 900 USD.'), 'Cheap: for two, or.');
  // Live: a duration in the AI's why is cut (the card's travel lines are code's); a past month is the next one.
  assert.equal(noFigures('Warm beaches framed by dry forest, with a quieter feel, and about 2 hours from Liberia airport.'), 'Warm beaches framed by dry forest, with a quieter feel.');
  assert.equal(notPast('2026-03', '2026-11-23'), '2027-03');
  assert.deepEqual(pickFare([fare('FNC', 590)], { nights: 10, start: '', month: '2027-03' }), null, 'a fare for another length is not this trip');
});

test('AC5: a party with a child → "Fare on search" on every card, with no Travelpayouts call', async () => {
  const n = net({ rounds: [WARM], fares: { FNC: [fare('FNC', 590)] } });
  const out: any = await discover(Q({ children: [7] }), deps(n));
  assert.ok(out.cards.length === 3 && out.cards.every((c: any) => c.flights === 'Fare on search'));
  assert.equal(n.calls.filter((c) => c.url.startsWith(TP)).length, 0);
});

test('AC6: the $ cap hit → 0 Haiku calls, one plain line for the chat; Home still works (the tool says it, the page is unchanged)', async () => {
  const n = net({ rounds: [WARM] });
  const capped = { reserveLlm: async () => ({ ok: false, reason: 'llm_cap' }), settleLlm: async () => {}, allowCall: async () => ({ ok: true }) };
  const out: any = await discover(Q(), deps(n, { budget: capped }));
  assert.deepEqual(out, { error: 'llm_cap' });
  assert.equal(n.calls.length, 0);
});

// ---- Through the chat (the ask loop with a stubbed model) --------------------------------------------
function chatModel(steps: any[]) {
  let i = 0;
  return (req: any) => {
    const s = steps[Math.min(i++, steps.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tool) return { content: [{ type: 'tool_use', id: `tu_${i}`, name: s.tool, input: s.input }], stop_reason: 'tool_use', usage };
    return { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply, source: 'general' }], cites: [], change_said: s.said || 'none' }) }], stop_reason: 'end_turn', usage, _req: req };
  };
}
const INPUT = { words: 'somewhere warm with forests, quiet, 5 nights in March', from_city: 'Seattle', from_said: false, month: '2027-03', start: '', end: '', nights: 5, adults: 2, children_ages: [], drive_limit_h: 2, drive_said: 'a couple of hours is fine', more: false, drop: [] };
async function chat(model: any, view: any, rounds: any[][] = [WARM, [idea('Kaikoura', 'NZ'), idea('Hilo', 'US')]], store = new MemoryStore(), message = 'somewhere warm with forests, quiet, 5 nights in March, 2 of us, a couple of hours driving is fine', brief: any = null, withData: any = null) {
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, store);
  const n = net({ rounds, fares: { FNC: [fare('FNC', 590)] }, model });
  const r = await askItinera({ screen: brief ? 'trip' : 'home', message, view, today: '2026-11-16', ...(brief ? { brief } : {}) },
    { settings, budget, store, fetch: n.fn, sources: { sample: false, nearby: travelpayoutsMonthFares('test-tp') }, data: withData || fresh(), env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  return { r, n, store };
}
const HOME_VIEW = { state: 'empty', trips: [], categories: [], home: { city: 'seattle', name: 'Seattle' } };

test('the chat: discover draws the ideas (an action, no proposal, no search); home assumed and asked; 0 paid searches', async () => {
  const { r, n, store } = await chat(chatModel([{ tool: 'discover', input: INPUT }, { reply: 'Funchal is greener, Hilo warmer. From Seattle?', said: 'show' }]), HOME_VIEW);
  assert.equal(r.status, 200);
  const a = r.body.actions.find((x: any) => x.type === 'discover');
  assert.ok(a, 'the ideas go to the page');
  assert.equal(a.ideas.cards.length, 3);
  assert.deepEqual(a.ideas.from, { key: 'seattle', name: 'Seattle', airport: 'SEA', said: false });
  assert.equal(r.body.proposal, null);
  assert.ok(!r.body.actions.some((x: any) => x.type === 'search' || x.type === 'plan'));
  assert.ok(n.calls.every((c) => c.url === ANTHROPIC || c.url.startsWith(TP)));
  assert.equal(await store.getCounter(`searches_${new Date(NOW).toISOString().slice(0, 10)}`).catch(() => 0), 0);
  assert.match(JSON.stringify(n.calls.find((c) => JSON.parse(c.init.body).tools)!.init.body), /home_from_last_trip: Seattle/);
  // The tool's words to the model: no number of ours to repeat, and the home to check.
  assert.equal(r.body.parts[0].text, 'Funchal is greener, Hilo warmer. From Seattle?');
});

test('GUARD-1: with no word on driving the model may suggest at once (no code gate); the drive defaults to about 2 h', async () => {
  const { r, n } = await chat(chatModel([{ tool: 'discover', input: { ...INPUT, drive_limit_h: -1, drive_said: '' } }, { reply: 'Funchal is greener, Hilo warmer. From Seattle?', said: 'show' }]), HOME_VIEW);
  const a = r.body.actions.find((x: any) => x.type === 'discover');
  assert.ok(a && a.ideas.cards.length >= 1, 'ideas drawn');
  assert.equal(a.ideas.drive_limit_h, null);
  assert.equal(n.haikuCalls(), 1);
});

test('"others?" brings up to 2 fresh ones beside those kept; a full board asks which to drop first', async () => {
  const view = { ...HOME_VIEW, ideas: { id: '11111111-2222-4333-8444-555555555555', names: ['Funchal', 'La Fortuna', 'Hilo', 'Porto'] } };
  const full = await chat(chatModel([{ tool: 'discover', input: { ...INPUT, more: true } }, { reply: 'Which one should go?' }]), view);
  assert.ok(!full.r.body.actions.length);
  const two = await chat(chatModel([{ tool: 'discover', input: { ...INPUT, more: true, drop: ['Porto', 'Hilo'] } }, { reply: 'Two more.', said: 'show' }]), { ...view }, [[idea('Ponta Delgada', 'PT', 'island'), idea('Kaikoura', 'NZ')], [idea('Hilo', 'US')]]);
  const a = two.r.body.actions.find((x: any) => x.type === 'discover');
  assert.equal(a.ideas.id, view.ideas.id);
  assert.deepEqual(a.ideas.drop, ['Hilo', 'Porto']);
  assert.deepEqual(a.ideas.cards.map((c: any) => c.name), ['Ponta Delgada'], 'Kaikoura fails the check, Hilo is already shown');
  const sent = JSON.parse(two.n.discoverReqs[0].messages[0].content.slice(9));
  assert.equal(sent.n, 3, '2 wanted + 1 spare (only 2 can be shown)');
  assert.ok(sent.exclude.includes('Funchal'));
});

// ---- Live fixes (Kamal, rev 00218, the Discover session) ---------------------------------------------------------
const SHOWN_VIEW = { ...HOME_VIEW, ideas: { id: '33333333-4444-4555-8666-777777777777', names: ['Lisbon', 'Porto'], keys: ['lisbon', 'porto'], from: 'seattle' } };

test('00218 / GUARD-1: "yes, from seattle" read by the model as a home confirm: discover from_only updates the ideas (0 Haiku calls, no plan)', async () => {
  const { r, n } = await chat(chatModel([
    { tool: 'discover', input: { ...INPUT, words: '', from_said: true, from_only: true } },
    { reply: 'Seattle it is.', said: 'none' },
  ]), SHOWN_VIEW);
  assert.ok(!r.body.actions.some((a: any) => a.type === 'plan'), 'no reading starts');
  const a = r.body.actions.find((x: any) => x.type === 'discover');
  assert.deepEqual(a.ideas, { id: SHOWN_VIEW.ideas.id, from_only: true, from: { key: 'seattle', name: 'Seattle', airport: 'SEA', said: true }, cards: [] });
  assert.equal(n.haikuCalls(), 0);
  assert.ok(n.calls.every((c) => c.url === ANTHROPIC));
});

test('00218: another home updates the same ideas with code\'s travel lines (cached fares, no Haiku); a named idea is the pick', async () => {
  const moved = await chat(chatModel([{ tool: 'discover', input: { ...INPUT, from_city: 'Denver', from_said: true, from_only: true } }, { reply: 'From Denver now.' }]), SHOWN_VIEW);
  const a = moved.r.body.actions.find((x: any) => x.type === 'discover');
  assert.equal(a.ideas.from.key, 'denver');
  assert.deepEqual(a.ideas.cards.map((c: any) => c.key), ['lisbon', 'porto']);
  assert.ok(a.ideas.cards.every((c: any) => c.flights === 'Fare on search' && c.door));
  assert.equal(moved.n.haikuCalls(), 0);
  const pick = await chat(chatModel([{ tool: 'plan_trip', input: { agreed: '', ready_to_search: false } }, { reply: 'Planning Porto.', said: 'plan' }]), SHOWN_VIEW, undefined, undefined, 'Porto, let\'s do it');
  assert.deepEqual(pick.r.body.actions.map((x: any) => [x.type, x.idea]), [['plan', 'Porto']]);
});

test('00218: "ok, search for me" on a trip we can\'t plan yet is refused with its real reason (never "searching now")', async () => {
  const brief = { destination: { value: 'lisbon' }, origin: { value: 'seattle' }, extra_destinations: ['Funchal'], unsupported: 'destinations', travelers: { adults: 2, children: [] }, dates: { nights: 7 } };
  const { r, n } = await chat(chatModel([{ tool: 'plan_trip', input: { agreed: '', ready_to_search: true } }, { reply: 'Searching now for Seattle to Lisbon.', said: 'plan' }]), { state: 'asking', trips: [], categories: [] }, undefined, undefined, 'ok, search for me', brief);
  assert.ok(!r.body.actions.some((a: any) => a.type === 'plan'));
  assert.doesNotMatch(r.body.parts.map((p: any) => p.text).join(' '), /Searching now/);
  const sent = JSON.stringify(JSON.parse(n.calls.filter((c) => JSON.parse(c.init.body).tools).at(1)!.init.body).messages);
  assert.match(sent, /Itinera plans round-trip, one-way, open-jaw, flight-only or stay-only trips: up to 4 stops, 5 flights, 21 nights, 6 travelers\. This trip has more than one place read and none picked/);
  assert.match(sent, /cant_plan_yet[^a-z]+destinations/, 'the model sees the limit as a fact');
});

// ---- GUARD-1 (Kamal: "don't try to control AI a lot"): the live Funchal conversation, chat only (ideas named in words) ----
const CHAT_VIEW = { state: 'empty', trips: [], categories: [], home: { city: 'seattle', name: 'Seattle' } };
// Funchal as the reading learned it (places-learned), so the brief is the page's own.
const withFunchal = () => { const d = fresh(); d.places.cities.funchal = { name: 'Funchal', airport: 'FNC', country: 'PT', aliases: ['funchal'], anchor: 'Zona Velha', anchor_lat: 32.6497, anchor_lng: -16.9086, areas: {} }; d.airports.FNC = { city: 'Funchal', country: 'PT', tz: 'Atlantic/Madeira', lat: 32.6979, lng: -16.7745 }; return d; };
const FUNCHAL_DATA = withFunchal();
const FUNCHAL_BRIEF = parseTrip('Going to Funchal, Portugal. Flying from Seattle. A week in February, 2 adults.', FUNCHAL_DATA.places, '2026-11-16');

test('GUARD-1: "let\'s do funchal" after ideas named in the chat → one place, Funchal (no "up to 2 cities")', async () => {
  const { r } = await chat(chatModel([
    { tool: 'plan_trip', input: { agreed: 'a week in February, 2 adults, from Seattle', ready_to_search: false, places: ['Funchal, Portugal'], new_trip: false } },
    { reply: 'Planning Funchal.', said: 'plan' },
  ]), CHAT_VIEW, undefined, undefined, 'let\'s do funchal');
  const a = r.body.actions.find((x: any) => x.type === 'plan');
  assert.deepEqual(a.places, ['funchal']);
  assert.equal(a.ready, false);
  assert.doesNotMatch(r.body.parts.map((p: any) => p.text).join(' '), /up to 2 cities/);
});

test('GUARD-1: "do a new trip for funchal" while a trip is checked starts it over with that place (never "already being set up")', async () => {
  const stuck = parseTrip('Funchal, Puerto de la Cruz or Playa del Carmen, from Seattle, a week in February, 2 adults', FUNCHAL_DATA.places, '2026-11-16');
  const { r, n } = await chat(chatModel([
    { tool: 'plan_trip', input: { agreed: '', ready_to_search: false, places: ['Funchal'], new_trip: true } },
    { reply: 'Starting a new Funchal trip.', said: 'plan' },
  ]), { state: 'asking', trips: [], categories: [] }, undefined, undefined, 'do a new trip for funchal', stuck, withFunchal());
  const a = r.body.actions.find((x: any) => x.type === 'plan');
  assert.deepEqual([a.places, a.fresh, a.ready], [['funchal'], true, false]);
  assert.equal(n.calls.filter((c) => c.url !== ANTHROPIC).length, 0, 'no paid call');
});

test('GUARD-1: "Feb 14 - 21" on the Funchal trip sets the dates at once; a search waits for the go-ahead; 5 places is a fact for the model', async () => {
  const { r } = await chat(chatModel([
    { tool: 'propose_brief_change', input: { start: '2027-02-14', end: '2027-02-21' } },
    { reply: 'Feb 14 to 21 is set. Any stops limit, and a budget?', said: 'trip' },
  ]), { state: 'asking', trips: [], categories: [] }, undefined, undefined, 'Feb 14 - 21', FUNCHAL_BRIEF, withFunchal());
  assert.equal(FUNCHAL_BRIEF.destination.value, 'funchal');
  const a = r.body.actions.find((x: any) => x.type === 'brief');
  assert.ok(a, JSON.stringify(r.body).slice(0, 600));
  assert.ok(a.ops.some((o: any) => o.field === 'dates' && o.value.start === '2027-02-14' && o.value.end === '2027-02-21'), JSON.stringify(a.ops));
  assert.ok(!r.body.proposal, 'no search proposed');
  const three = await chat(chatModel([
    { tool: 'plan_trip', input: { agreed: '', ready_to_search: false, places: ['Funchal', 'Lisbon', 'Porto', 'Paris', 'Rome'], new_trip: false } },
    { reply: 'I can plan up to 4 of those.', said: 'none' },
  ]), CHAT_VIEW, undefined, undefined, 'all five please');
  assert.ok(!three.r.body.actions.length);
  const sent = JSON.stringify(JSON.parse(three.n.calls.filter((c) => JSON.parse(c.init.body).tools).at(1)!.init.body).messages);
  assert.match(sent, /up to 4 stops, 5 flights.*They named 5 places: explain that in your words and ask which 4 or fewer/);
});
