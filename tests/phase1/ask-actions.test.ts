// Decision #93 (Kamal: "make AI chat actionable"; "the chat box should always be ready to chat"): everything
// the one page does by a click, the chat can do, through a few generic tools the model chooses (go_to,
// plan_trip, choose_option, show, share_link, propose_brief_change / run_search). Stubbed model turns only:
// phrase → the tool the model would call → the code-made action (or is_error) → no search, no provider call.
// The page side (results removed, the first box focused, undo restores) is tests/one-page.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { askReplySchema } from '../../lib/ask/schema.ts';
import { pageNow, cleanView } from '../../lib/ask/snapshot.ts';
import { packJson } from '../../lib/trip.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const ID = '11111111-2222-4333-8444-555555555555';
const ID2 = '22222222-3333-4444-8555-666666666666';
const OTHER = '33333333-4444-4555-8666-777777777777';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = new Date(NOW).toISOString().slice(0, 10);
const ON = { ITINERA_ONE_PAGE: 'true' };

async function oneCity(store = new MemoryStore()) {
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => ID }, () => {});
  return { store, brief };
}

/** A stored 2-city run (Lisbon 4 + Porto 3), from the sample offers: no provider call. */
async function twoCity(store = new MemoryStore()) {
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
  return { store, brief: b, result };
}

const DEFAULTS: Record<string, any> = {
  propose_brief_change: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, seats: 'unchanged', recheck: false },
  go_to: { view: '' },
  plan_trip: { agreed: '', ready_to_search: true },
  share_link: { as: 'link' },
};

/** A scripted model: a tool round (or none), then the JSON reply; every request is kept. */
function model(script: any[]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    reqs.push(req);
    const s = script[Math.min(i++, script.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: { ...(DEFAULTS[t.name] || {}), ...t.input } })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: s.source || 'our_data' }], cites: [], change_said: s.said || 'none', heard: s.heard || 'change' }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs };
}

const RESULTS_PAGE = { sections: [{ title: 'Your picks', items: [], lines: ['Flights · Lisbon hotel · Your plan'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: ['flights-all', 'hotels-all', 'checks'] } };
const PLAN_PAGE = { sections: [{ title: 'Your plan', items: [], lines: ['$2,384 for 2'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }, { id: 'journey' }, { id: 'flight' }, { id: 'stay' }, { id: 'costs' }, { id: 'before-you-go' }], on_demand: ['flights-all', 'hotels-all', 'checks'], book: true } };
const CATS = [{ key: 'rec', label: 'Recommended' }, { key: 'value', label: 'Best value' }, { key: 'toprated', label: 'Top rated' }, { key: 'story', label: 'Historic & unique' }];

async function ask(o: { screen: string; message: string; script: any[]; run?: 'one' | 'two' | 'none'; page?: any; view?: any; changes?: any[]; picked?: any; brief?: any; trip_check?: any; searching?: boolean; last_proposal_id?: string; store?: MemoryStore }) {
  const settings = liveSettings({});
  const kind = o.run || 'one';
  const made = o.store ? { store: o.store, brief: o.brief } : kind === 'none' ? { store: new MemoryStore(), brief: o.brief } : kind === 'two' ? await twoCity() : await oneCity();
  const { budget } = budgetFor(settings, made.store);
  const m = model(o.script);
  const withRun = (o.screen === 'plans' || o.screen === 'plan') && kind !== 'none';
  const r = await askItinera({
    screen: o.screen, message: o.message, run_id: withRun ? (kind === 'two' ? ID2 : ID) : undefined, brief: withRun ? undefined : o.brief, page: o.page, view: o.view, changes: o.changes, picked: o.picked,
    trip_check: o.trip_check, searching: o.searching, last_proposal_id: o.last_proposal_id, today: '2026-11-16',
  }, { settings, budget, store: made.store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  return { r, m, store: made.store, made };
}

const searchesRun = async (store: MemoryStore, base: number) => (await store.getCounter(`searches_${DAY}`)) - base;
const view = (state: string, extra: any = {}) => ({ state, trips: [], categories: [], ...extra });

// ---- The evals: one per action of the audit (docs/specs/ask-itinera.md, "Everything the page does") ----------

type Eval = { row: string; screen: string; message: string; tools: any[]; actions: any[]; run?: 'one' | 'two' | 'none'; page?: any; view?: any; changes?: any[]; picked?: any; trip_check?: any; searching?: boolean; error?: boolean; said?: string; heard?: string; brief?: boolean };
const EVALS: Eval[] = [
  // Moving around (go_to)
  { row: 'First search page', screen: 'plans', message: 'take me to the first search page', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'start' } }], actions: [{ type: 'go', place: 'start', view: '' }], said: 'go' },
  { row: 'Start over', screen: 'plan', message: 'start over', page: PLAN_PAGE, view: view('plan'), tools: [{ name: 'go_to', input: { place: 'start' } }], actions: [{ type: 'go', place: 'start', view: '' }], said: 'go' },
  { row: 'New trip', screen: 'plans', message: 'new trip', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'start' } }], actions: [{ type: 'go', place: 'start', view: '' }], said: 'go' },
  { row: 'Back to my results (after a fresh start)', screen: 'home', run: 'none', message: 'go back to my results', view: view('empty', { back_to: { run_id: ID, title: 'Lisbon trip' } }), tools: [{ name: 'go_to', input: { place: 'results' } }], actions: [{ type: 'go', place: 'results', view: '' }], said: 'go' },
  { row: 'Back to my results with nothing to go back to', screen: 'home', run: 'none', message: 'go back to my results', view: view('empty'), tools: [{ name: 'go_to', input: { place: 'results' } }], actions: [], error: true },
  { row: 'Steps bar / folded rows: a step', screen: 'plans', message: 'show me the flights again', page: RESULTS_PAGE, view: view('results'), picked: { open_step: 'hotel_lisbon' }, tools: [{ name: 'go_to', input: { place: 'flights' } }], actions: [{ type: 'go', place: 'flights', view: '' }], said: 'go' },
  { row: 'Continue / See your plan', screen: 'plans', message: 'show me my plan', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'plan' } }], actions: [{ type: 'go', place: 'plan', view: '' }], said: 'go' },
  { row: 'Hotel map (Grid · Map)', screen: 'plans', run: 'two', message: 'show me the hotel map for Porto', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'hotel_porto', view: 'map' } }], actions: [{ type: 'go', place: 'hotel_porto', view: 'map' }], said: 'go' },
  { row: 'Hotel categories', screen: 'plans', message: 'the top rated hotels', page: RESULTS_PAGE, view: view('results', { categories: CATS }), tools: [{ name: 'go_to', input: { place: 'hotel_lisbon', view: 'toprated' } }], actions: [{ type: 'go', place: 'hotel_lisbon', view: 'toprated' }], said: 'go' },
  { row: 'A category this step does not have', screen: 'plans', message: 'the family hotels', page: RESULTS_PAGE, view: view('results', { categories: CATS }), tools: [{ name: 'go_to', input: { place: 'hotel_lisbon', view: 'family' } }], actions: [], error: true },
  { row: 'A city that is not on this trip', screen: 'plans', message: 'the Rome hotels', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'hotel_rome' } }], actions: [], error: true },
  { row: 'Details (photos and details)', screen: 'plans', message: 'show me photos of Casa Graça', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'hotel:lis-casa-graca', view: 'details' } }], actions: [{ type: 'go', place: 'hotel:lis-casa-graca', view: 'details' }], said: 'go' },
  { row: 'An option that is not in the results', screen: 'plans', message: 'show me the Ritz', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'hotel:nope' } }], actions: [], error: true },
  { row: 'Your trips', screen: 'plans', message: 'show my trips', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'your_trips' } }], actions: [{ type: 'go', place: 'your_trips', view: '' }], said: 'go' },
  { row: 'A saved trip', screen: 'home', run: 'none', message: 'open my Rome trip', view: view('empty', { trips: [{ id: OTHER, title: 'Seattle → Rome' }] }), tools: [{ name: 'go_to', input: { place: `trip_${OTHER}` } }], actions: [{ type: 'go', place: `trip_${OTHER}`, view: '' }], said: 'go' },
  { row: 'A saved trip that is not in the list', screen: 'home', run: 'none', message: 'open my Paris trip', view: view('empty'), tools: [{ name: 'go_to', input: { place: `trip_${OTHER}` } }], actions: [], error: true },
  { row: 'How we pick', screen: 'plans', message: 'how do you pick these?', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'how_we_pick' } }], actions: [{ type: 'go', place: 'how_we_pick', view: '' }], said: 'go' },
  { row: 'About', screen: 'home', run: 'none', message: 'open the about page', view: view('empty'), tools: [{ name: 'go_to', input: { place: 'about' } }], actions: [{ type: 'go', place: 'about', view: '' }], said: 'go' },
  { row: 'Theme picker', screen: 'plans', message: 'change theme', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'theme' } }], actions: [{ type: 'go', place: 'theme', view: '' }], said: 'go' },
  { row: 'A theme by name', screen: 'plans', message: 'make it coastal', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'theme', view: 'coastal' } }], actions: [{ type: 'go', place: 'theme', view: 'coastal' }], said: 'go' },
  { row: 'Stop', screen: 'trip', run: 'none', brief: true, message: 'stop the search', view: view('searching'), searching: true, tools: [{ name: 'go_to', input: { place: 'trip_check' } }], actions: [{ type: 'go', place: 'trip_check', view: '' }], said: 'go' },
  { row: 'Stop with no search running', screen: 'trip', run: 'none', brief: true, message: 'stop', view: view('asking'), tools: [{ name: 'go_to', input: { place: 'trip_check' } }], actions: [], error: true },
  // Kamal (2026-11-22): signing out needs their yes in the chat first (tests/phase1/ask-act.test.ts); never at once.
  { row: 'Sign out (asks first; no Sign out control on this page)', screen: 'plans', message: 'sign me out', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'go_to', input: { place: 'sign_out' } }], actions: [], error: true },
  // Picks (choose_option), on 1 and 2 cities
  { row: 'Choose a plan by words', screen: 'plans', message: 'the cheapest one', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'choose_option', input: { kind: 'plan', id: 'cheapest' } }], actions: [{ type: 'choose', kind: 'plan', id: 'cheapest' }], said: 'choose' },
  { row: 'Swap the hotel (1 city)', screen: 'plan', message: 'use Casa Graça instead', page: PLAN_PAGE, view: view('plan'), tools: [{ name: 'choose_option', input: { kind: 'hotel', id: 'lis-casa-graca' } }], actions: [{ type: 'choose', kind: 'hotel', id: 'lis-casa-graca' }], said: 'choose' },
  // Seats, the recheck and the nights split (propose_brief_change)
  { row: 'Seats (free, at once, also after the search)', screen: 'plans', message: 'any seat is fine', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'propose_brief_change', input: { seats: 'any' } }], actions: [{ type: 'brief', ops: [{ field: 'pref:seats', value: 'any' }] }], said: 'trip' },
  // The page (show), and taking it along (share_link)
  { row: 'Price breakdown', screen: 'plan', message: 'open the price breakdown', page: PLAN_PAGE, view: view('plan'), tools: [{ name: 'show', input: { steps: [{ do: 'expand', section: 'costs', items: [], order: [] }] } }], actions: [{ type: 'show' }], said: 'show' },
  { row: 'Close Book', screen: 'plan', message: 'close that', page: PLAN_PAGE, view: view('plan'), tools: [{ name: 'show', input: { steps: [{ do: 'collapse', section: 'book', items: [], order: [] }] } }], actions: [{ type: 'show' }], said: 'show' },
  { row: 'Book can never be hidden', screen: 'plan', message: 'hide the book button', page: PLAN_PAGE, view: view('plan'), tools: [{ name: 'show', input: { steps: [{ do: 'hide', section: 'book', items: [], order: [] }] } }], actions: [], error: true },
  { row: 'Calendar', screen: 'plan', message: 'add it to my calendar', page: PLAN_PAGE, view: view('plan'), tools: [{ name: 'share_link', input: { as: 'calendar' } }], actions: [{ type: 'share', as: 'calendar' }], said: 'share' },
  { row: 'Print', screen: 'plan', message: 'print this', page: PLAN_PAGE, view: view('plan'), tools: [{ name: 'share_link', input: { as: 'print' } }], actions: [{ type: 'share', as: 'print' }], said: 'share' },
  { row: 'Calendar before a plan is chosen', screen: 'plans', message: 'add it to my calendar', page: RESULTS_PAGE, view: view('results'), tools: [{ name: 'share_link', input: { as: 'calendar' } }], actions: [], error: true },
];

for (const e of EVALS) {
  test(`#93 eval · ${e.row} · "${e.message}"`, async () => {
    const brief = e.brief ? (await oneCity()).brief : undefined;
    const { r, m, store } = await ask({ screen: e.screen, message: e.message, run: e.run, page: e.page, view: e.view, changes: e.changes, picked: e.picked, trip_check: e.trip_check, searching: e.searching, brief, script: [{ tools: e.tools }, { reply: e.error ? 'That is not on this page.' : 'Done as you asked.', said: e.error ? 'none' : e.said || 'none', heard: e.heard || 'change' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const got = r.body.actions.map((a: any) => Object.fromEntries(Object.keys(e.actions[0] || {}).map((k) => [k, a[k]])));
    assert.deepEqual(got, e.actions, JSON.stringify({ actions: r.body.actions, calls: r.log.calls }));
    for (const a of r.body.actions) assert.ok(typeof a.what === 'string' && a.what.length > 2, 'every action says what it did');
    if (e.error) {
      assert.ok(r.log.calls.some((c: any) => !c.ok), 'refused in code');
      assert.match(JSON.stringify(m.reqs[1].messages.at(-1).content), /is_error/);
    } else assert.ok(r.log.calls.every((c: any) => c.ok), JSON.stringify(r.log.calls));
    // Never a search, never a provider call: only the stubbed model.
    assert.equal(r.body.proposal, null);
    for (const c of m.calls) assert.equal(c.url, ANTHROPIC);
    assert.ok((await store.getCounter(`searches_${DAY}`)) <= 1, 'no search from the chat');
  });
}

test('#93: at least one eval per action of the audit (31+)', () => assert.ok(EVALS.length >= 31, String(EVALS.length)));

// ---- 2-city swaps, the nights split, check prices again ----------------------------------------------------

test('#93 · 2-city: "swap the Porto hotel for the second one" is a code-made choose; the Lisbon hotel and a flight leg too', async () => {
  const { result, store } = await twoCity();
  const porto = (result.cities[1].stays as any[]).filter((s) => Number.isFinite(s.total));
  const second = porto.find((s) => s.id !== result.plans[0].stays[1].id);
  const swap = await ask({ screen: 'plan', run: 'two', store, message: 'swap the Porto hotel for the second one', page: PLAN_PAGE, view: view('plan'), script: [{ tools: [{ name: 'choose_option', input: { kind: 'hotel', id: second.id } }] }, { reply: 'Swapped the Porto hotel.', said: 'choose' }] });
  assert.deepEqual(swap.r.body.actions.map((a: any) => [a.type, a.kind, a.id]), [['choose', 'hotel', second.id]]);
  const leg = result.legs[1].flights.find((f: any) => Number.isFinite(f.total) && f.id !== result.plans[0].flights[1].id);
  if (leg) {
    const fl = await ask({ screen: 'plans', run: 'two', store, message: 'take the other flight to Porto', page: RESULTS_PAGE, view: view('results'), script: [{ tools: [{ name: 'choose_option', input: { kind: 'flight', id: leg.id } }] }, { reply: 'Changed the flight to Porto.', said: 'choose' }] });
    assert.deepEqual(fl.r.body.actions.map((a: any) => [a.type, a.kind, a.id]), [['choose', 'flight', leg.id]]);
  }
});

test('#93 · 2-city: "one more night in Porto" is a proposal (a new search, after a yes); nothing runs yet', async () => {
  const { store } = await twoCity();
  const { r } = await ask({ screen: 'plans', run: 'two', store, message: 'one more night in Porto', page: RESULTS_PAGE, view: view('results'), script: [{ tools: [{ name: 'propose_brief_change', input: { city_nights: [3, 4] } }] }, { reply: 'Lisbon 3 nights and Porto 4. Search again with that?', said: 'trip' }] });
  assert.deepEqual(r.body.actions, []);
  assert.ok(r.body.proposal && /3 \+ 4/.test(r.body.proposal.chips.join(' ')), JSON.stringify(r.body.proposal));
});

test('#93 · "check the prices again": a proposal and no search until a typed yes; yes runs the same trip (recheck); no runs nothing', async () => {
  const { store } = await oneCity();
  const base = await store.getCounter(`searches_${DAY}`);
  const p = await ask({ screen: 'plan', store, message: 'check the prices again', page: PLAN_PAGE, view: view('plan'), script: [{ tools: [{ name: 'propose_brief_change', input: { recheck: true } }] }, { reply: 'That uses one of today\'s searches. Check the prices again?', said: 'trip' }] });
  assert.deepEqual(p.r.body.actions, [], 'nothing applied, nothing searched');
  assert.deepEqual(p.r.body.proposal.chips, ['Same trip, prices checked again']);
  assert.equal(await searchesRun(store, base), 0);
  const yes = await ask({ screen: 'plan', store, message: 'yes', page: PLAN_PAGE, view: view('plan'), last_proposal_id: p.r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: p.r.body.proposal.id } }] }, { reply: 'Checking the prices again now.', said: 'search' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => [a.type, a.recheck, a.ops.length]), [['search', true, 0]], 'the page runs its own re-check (POST /api/search, compared with this run)');
  const no = await ask({ screen: 'plan', store, message: 'no, leave it', page: PLAN_PAGE, view: view('plan'), last_proposal_id: '', script: [{ reply: 'Alright, the prices stay as they are.' }] });
  assert.deepEqual(no.r.body.actions, []);
  // Before any search there are no prices to check again.
  const early = await ask({ screen: 'trip', run: 'none', brief: (await oneCity()).brief, message: 'check the prices again', view: view('asking'), script: [{ tools: [{ name: 'propose_brief_change', input: { recheck: true } }] }, { reply: 'Nothing is searched yet.' }] });
  assert.deepEqual(early.r.body.actions, []);
  assert.ok(early.r.log.calls.some((c: any) => c.name === 'propose_brief_change' && !c.ok));
});

// ---- Kamal (2026-11-22): the chat is always ready to chat; planning and search only when asked -------------

test('#93 · "where should I visit in Portugal?" on the first page: an answer, heard question; no tool, no reading, no search', async () => {
  const { r, m, store } = await ask({ screen: 'home', run: 'none', message: 'where should I visit in Portugal?', view: view('empty'), page: { sections: [], in_view: null }, script: [{ reply: 'Lisbon for its old quarters, Porto for the river and port cellars, the Algarve for beaches. Want me to plan a trip around that?', source: 'general', heard: 'question' }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions, []);
  assert.equal(r.body.heard, 'question');
  assert.equal(r.body.parts[0].source, 'general', 'place tips are labelled as general knowledge (AI)');
  assert.equal(m.reqs.length, 1, 'one round');
  assert.equal(await store.getCounter(`searches_${DAY}`), 0);
  for (const c of m.calls) assert.equal(c.url, ANTHROPIC);
  // The model sees where the traveler is and what it can do, with planning on offer, never forced.
  const snap = JSON.parse(m.reqs[0].messages[0].content[0].text.replace(/^[^\n]*\n/, ''));
  assert.match(snap.now.where, /first page: no trip yet/);
  assert.ok(snap.now.you_can.some((x: string) => /^plan_trip/.test(x)));
  assert.match(snap.now.you_can.at(-1), /answer in words/);
  assert.match(m.reqs[0].system[0].text, /never ask for dates or where they fly from unless they asked to plan/);
});

test('#93 · "what\'s the weather like in Porto in March?" is answered; an invented temperature is still dropped (facts check)', async () => {
  const { r } = await ask({ screen: 'home', run: 'none', message: "what's the weather like in Porto in March?", view: view('empty'), script: [{ reply: 'Mild and changeable, with some rain; days are often 17 °C.', source: 'general', heard: 'question' }] });
  assert.deepEqual(r.body.actions, []);
  assert.equal(r.body.heard, 'question');
  assert.doesNotMatch(JSON.stringify(r.body.parts), /17 °C/, 'a temperature we did not have is left out (G3)');
});

test('#93 · "plan a week in Lisbon from Seattle in early March for 2" → plan_trip (ready); exploring then "let\'s do it" → plan_trip with what they agreed', async () => {
  const plan = await ask({ screen: 'home', run: 'none', message: 'plan a week in Lisbon from Seattle in early March for 2', view: view('empty'), script: [{ tools: [{ name: 'plan_trip', input: { agreed: '', ready_to_search: true } }] }, { reply: 'On it.', said: 'plan', heard: 'trip' }] });
  assert.deepEqual(plan.r.body.actions, [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }]);
  const go = await ask({ screen: 'home', run: 'none', message: "let's do it", view: view('empty'), script: [{ tools: [{ name: 'plan_trip', input: { agreed: 'Lisbon and Porto, a week in March', ready_to_search: true } }] }, { reply: 'Planning Lisbon and Porto.', said: 'plan', heard: 'trip' }] });
  assert.deepEqual(go.r.body.actions.map((a: any) => [a.type, a.agreed, a.ready]), [['plan', 'Lisbon and Porto, a week in March', true]]);
  // Only exploring: planning without the search; on a trip being checked, the go-ahead is ready_to_search.
  const look = await ask({ screen: 'home', run: 'none', message: 'help me think about a Lisbon trip', view: view('empty'), script: [{ tools: [{ name: 'plan_trip', input: { ready_to_search: false } }] }, { reply: 'Let me read that.', said: 'plan', heard: 'trip' }] });
  assert.equal(look.r.body.actions[0].ready, false);
  const { brief } = await oneCity();
  const goAhead = await ask({ screen: 'trip', run: 'none', brief, message: 'find plans', view: view('asking'), trip_check: { open: [], answered: ['dates'], ready_to_search: false }, script: [{ tools: [{ name: 'plan_trip', input: { ready_to_search: true } }] }, { reply: 'Searching now.', said: 'plan', heard: 'change' }] });
  assert.deepEqual(goAhead.r.body.actions, [{ type: 'plan', what: 'Finding the plans', agreed: '', ready: true }]);
  const snap = JSON.parse(goAhead.m.reqs[0].messages[0].content[0].text.replace(/^[^\n]*\n/, ''));
  assert.equal(snap.trip_check.ready_to_search, false, 'the model knows they have not asked to search yet');
  assert.ok(snap.now.you_can.some((x: string) => /plan_trip ready_to_search true/.test(x)));
  const notYet = await ask({ screen: 'trip', run: 'none', brief, message: 'hmm', view: view('asking'), trip_check: { open: [], answered: [], ready_to_search: false }, script: [{ tools: [{ name: 'plan_trip', input: { ready_to_search: false } }] }, { reply: 'Take your time.' }] });
  assert.deepEqual(notYet.r.body.actions, [], 'planning a trip that is already being checked, without a go-ahead, changes nothing');
});

test('#93 · a question asked mid-results is answered and changes nothing (no actions, no proposal)', async () => {
  const { r } = await ask({ screen: 'plans', message: 'is the hotel close to the old town?', page: RESULTS_PAGE, view: view('results'), script: [{ reply: 'Yes, it is in Alfama, the old town itself.', heard: 'question' }] });
  assert.deepEqual(r.body.actions, []);
  assert.equal(r.body.proposal, null);
  assert.equal(r.body.heard, 'question');
});

test('#93 · the honest-reply guard holds for the new tools: "I went back to the start" without go_to gets one nudge, then the tool', async () => {
  const { r, m } = await ask({ screen: 'plans', message: 'start over', page: RESULTS_PAGE, view: view('results'), script: [{ reply: 'Back at the start.', said: 'go' }, { tools: [{ name: 'go_to', input: { place: 'start' } }] }, { reply: 'Here is a fresh start.', said: 'go' }] });
  assert.equal(r.log.unbacked, 1);
  assert.deepEqual(r.body.actions.map((a: any) => a.place), ['start']);
  assert.match(JSON.stringify(m.reqs[1].messages.at(-1).content), /never mention this note/);
  const never = await ask({ screen: 'plans', message: 'start over', page: RESULTS_PAGE, view: view('results'), script: [{ reply: 'Back at the start.', said: 'plan' }] });
  assert.match(never.r.body.parts[0].text, /Nothing on the page has changed yet/);
});

// ---- The snapshot says where the traveler is and what can be done now -----------------------------------------

test('#93 · now.where and now.you_can are derived from the page state (code lists, the model chooses)', async () => {
  const places = data.places;
  const two = await twoCity();
  const at = (o: any) => pageNow({ screen: 'plans', view: null, brief: two.brief, result: two.result, picked: {}, arrangement: null, tripCheck: null, searching: false, pendingProposal: '', changes: [], places, ...o });
  const results = at({ view: cleanView({ state: 'results', categories: CATS, trips: [] }), picked: { open_step: 'hotel_porto' } });
  assert.match(results.where, /now on the Porto hotel/);
  assert.ok(results.you_can.some((x) => x.startsWith('go_to flights | hotel_lisbon | hotel_porto | plan')), results.you_can.join('\n'));
  assert.ok(results.you_can.some((x) => /view map \| grid \| rec \(Recommended\)/.test(x)));
  assert.ok(results.you_can.some((x) => /recheck true/.test(x)));
  const plan = at({ screen: 'plan', view: cleanView({ state: 'plan', trips: [] }), picked: { plan_key: 'cheapest' }, changes: [{ when: 'w', what: 'Moved Stay up', kind: 'view', run_id: ID2, from_run: '' }], pendingProposal: OTHER });
  assert.ok(plan.you_can.some((x) => /section book opens Book/.test(x)));
  assert.ok(plan.you_can.some((x) => /share_link: link, calendar or print/.test(x)));
  assert.ok(plan.you_can.some((x) => /undo_last_change: put back "Moved Stay up"/.test(x)));
  assert.ok(plan.you_can.some((x) => /^run_search/.test(x)));
  const empty = pageNow({ screen: 'home', view: cleanView({ state: 'empty', back_to: { run_id: ID, title: 'Lisbon trip' }, trips: [{ id: OTHER, title: 'Rome' }] }), brief: null, result: null, picked: {}, arrangement: null, tripCheck: null, searching: false, pendingProposal: '', changes: [], places });
  assert.match(empty.where, /they left their Lisbon trip/);
  assert.ok(empty.you_can.some((x) => /^go_to results: back to their Lisbon trip/.test(x)));
  assert.ok(empty.you_can.some((x) => x.includes(`trip_<id>: open a saved trip (${OTHER} = Rome)`)));
  // The view from the browser is checked: unknown states, ids and keys are dropped.
  assert.equal(cleanView({ state: 'hacked' }), null);
  assert.deepEqual(cleanView({ state: 'empty', back_to: { run_id: 'x' }, trips: [{ id: 'nope' }], categories: [{ key: '<b>' }] }), { state: 'empty', trips: [], categories: [] });
  // The reply template reads what the model heard (one page only).
  assert.deepEqual(askReplySchema({ onePage: true }).properties.heard.enum, ['question', 'trip', 'change', 'other']);
  assert.equal(askReplySchema().properties.heard, undefined, 'flag off: unchanged');
});

test('#93 · flag off: no now block, no view, and go_to / plan_trip are unknown tools', async () => {
  const settings = liveSettings({});
  const { store } = await oneCity();
  const { budget } = budgetFor(settings, store);
  const m = model([{ tools: [{ name: 'go_to', input: { place: 'start' } }] }, { reply: 'I cannot do that here.' }]);
  const r = await askItinera({ screen: 'plans', message: 'start over', run_id: ID, view: view('results'), today: '2026-11-16' }, { settings, budget, store, fetch: m.fn as any, sources: { sample: false }, data, env: {}, now: () => NOW });
  assert.deepEqual(r.body.actions, []);
  assert.equal(r.body.heard, undefined);
  const snap = JSON.parse(m.reqs[0].messages[0].content[0].text.replace(/^[^\n]*\n/, ''));
  assert.equal(snap.now, undefined);
  assert.ok(r.log.calls.some((c: any) => c.name === 'go_to' && !c.ok));
});
