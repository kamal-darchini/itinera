// CHAT-SPEED (roadmap 9, Kamal 2026-12-08: "try Madrid", his answer to the page's own airport question, took 18 s over
// 3 model rounds). A change, a yes or a pick now takes one round: the reply written beside a tool that only does what
// was asked is kept when every guard holds; an answer that is itself the yes to an offered search starts it (no second
// confirmation), and everything else still waits for the typed yes (G1). The first reaction streams; one [chat] line
// per turn. A stubbed model only: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera, askedBefore, replyReady } from '../../lib/ask/loop.ts';
import { REPLY_TOOL } from '../../lib/ask/schema.ts';
import { checkCity, mergeLearned, placeAirports } from '../../lib/places-learned.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { snapshotResult } from '../../lib/trip.ts';
import { askStream } from '../../src/ui/backend-remote.js';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const ON = { ITINERA_ONE_PAGE: 'true' };
const ID = '11111111-2222-4333-8444-555555555555';
const ZID = '11111111-2222-4333-8444-666666666666';
const DAY = '2026-11-16';

const ZARAGOZA = {
  found: true, ask: '', name: 'Zaragoza', country: 'ES', own_airport: true, airport: 'ZAZ', airport_city: 'Zaragoza', search_code: '', airport_tz: 'Europe/Madrid', airport_lat: 41.6662, airport_lng: -1.0415,
  ground_minutes: 0, ground_mode: 'none',
  other_airports: [
    { airport: 'MAD', city: 'Madrid', country: 'ES', tz: 'Europe/Madrid', lat: 40.4936, lng: -3.5668, minutes: 90, mode: 'train', why: 'closer by high-speed train; many long-haul flights' },
    { airport: 'BCN', city: 'Barcelona', country: 'ES', tz: 'Europe/Madrid', lat: 41.2974, lng: 2.0833, minutes: 120, mode: 'train', why: 'big hub, a longer ride' },
  ],
  center: 'Casco Histórico', center_lat: 41.6561, center_lng: -0.8773, center_aliases: [], areas: [{ name: 'Casco Histórico', lat: 41.6561, lng: -0.8773 }], aliases: ['zaragoza'], region: 'Europe',
};
const withZaragoza = () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(ZARAGOZA, 'Zaragoza');
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { ZAZ: c.airport, ...placeAirports(c.city) } });
  return d;
};

/** A stored run: Lisbon with plans, or Zaragoza where the search found nothing to plan with (the page asks what to search). */
async function storedRun(kind: 'lisbon' | 'zaragoza') {
  const store = new MemoryStore();
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  const d = kind === 'zaragoza' ? withZaragoza() : data;
  const id = kind === 'zaragoza' ? ZID : ID;
  const brief = kind === 'zaragoza' ? parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', d.places, DAY) : await lisbonBrief();
  let n = 0;
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data: d, now: () => NOW + (n++), newId: () => id }, () => {});
  return { store, d, id };
}

const DEFAULTS: Record<string, any> = {
  propose_brief_change: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, flights_to_airport: '', answer_is_yes: false },
};
const reply = (text: string, said = 'none', heard = 'change') => ({ name: REPLY_TOOL, input: { parts: [{ text, source: 'trip' }], cites: [], change_said: said, heard } });

/** A model that answers each round with the given blocks; any other URL fails the test. */
function model(rounds: any[][]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    reqs.push(JSON.parse(init.body));
    const r = rounds[Math.min(i++, rounds.length - 1)];
    const content = r.map((b: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: b.name, input: { ...(DEFAULTS[b.name] || {}), ...b.input } }));
    return { body: { content, stop_reason: 'tool_use', usage: { input_tokens: 900, output_tokens: 80, cache_read_input_tokens: 8000, cache_creation_input_tokens: 0 } } };
  } }]);
  return { fn: f.fn, reqs };
}

async function ask(kind: 'lisbon' | 'zaragoza', message: string, rounds: any[][], extra: any = {}, stored: any = null) {
  const run = stored || await storedRun(kind);
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, run.store);
  const m = model(rounds);
  const progress: string[] = [];
  const lines: string[] = [];
  const was = console.log;
  const warn = console.warn;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  console.warn = () => {};
  let t = NOW;
  try {
    const r = await askItinera({ screen: 'plans', message, run_id: run.id, page: { sections: [], in_view: null }, view: { state: 'results', trips: [], categories: [] }, today: DAY, ...extra },
      { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data: run.d, env: ON, now: () => (t += 5), onProgress: (l) => progress.push(l) });
    return { r, m, lines, progress };
  } finally { console.log = was; console.warn = warn; }
}

const pickMadrid = (yes: boolean) => ({ name: 'propose_brief_change', input: { flights_to_airport: 'Madrid', answer_is_yes: yes } });

test('the stored Zaragoza run found nothing to plan with: the page is asking what to search instead', async () => {
  const { store } = await storedRun('zaragoza');
  const snap: any = await store.getResult(ZID);
  assert.equal(snapshotResult(snap).plans.length, 0);
});

test('"try Madrid" answering the airport question: one round, the search starts, no second yes; timed and streamed', async () => {
  const { r, m, lines, progress } = await ask('zaragoza', 'try Madrid', [[pickMadrid(true), reply('Searching flights into Madrid now.', 'search')]]);
  assert.equal(r.status, 200);
  assert.equal(m.reqs.length, 1, 'one model round');
  assert.equal(r.log.same_round, true);
  assert.equal(r.log.answered_yes, true);
  assert.deepEqual(r.body.actions.map((a: any) => a.type), ['search']);
  assert.ok(r.body.actions[0].ops.some((o: any) => o.field === 'flight_airport' && o.value.airport === 'MAD'), JSON.stringify(r.body.actions[0].ops));
  assert.equal(r.body.proposal, null, 'no Yes button: their pick was the yes');
  assert.deepEqual(r.body.parts.map((p: any) => p.text), ['Searching flights into Madrid now.']);
  assert.deepEqual(progress, ['Preparing the change…']);
  const chat = lines.find((l) => l.startsWith('[chat]'))!;
  assert.match(chat, /^\[chat\] rounds=1 ms=\d+ first_ms=\d+ tools=propose_brief_change same_round answered_yes done$/);
  assert.ok(r.log.first_ms! <= r.log.ms);
});

test('the same pick read as not a yes (answer_is_yes false) is a proposal waiting for the yes, still in one round', async () => {
  const { r, m } = await ask('zaragoza', 'what about Madrid', [[pickMadrid(false), reply('Fly into Madrid instead? It runs a new search.', 'trip')]]);
  assert.equal(m.reqs.length, 1);
  assert.deepEqual(r.body.actions, []);
  assert.ok(r.body.proposal && r.body.proposal.id, 'the Yes button');
  assert.equal(r.log.answered_yes, undefined);
});

test('answer_is_yes with nothing asked on screen (a trip with plans, no question before) stays a proposal: G1 holds', async () => {
  const { r } = await ask('lisbon', 'make it 5 nights', [[{ name: 'propose_brief_change', input: { nights: 5, answer_is_yes: true } }, reply('Search again with 5 nights?', 'trip')]]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions.filter((a: any) => a.type === 'search'), []);
  assert.ok(r.body.proposal && r.body.proposal.id);
  // The previous reply asked something: now their answer can be the yes.
  const asked = await ask('lisbon', 'yes, 5 nights', [[{ name: 'propose_brief_change', input: { nights: 5, answer_is_yes: true } }, reply('Searching 5 nights now.', 'search')]],
    { turns: [{ role: 'traveler', text: 'could we do it shorter?' }, { role: 'itinera', text: 'Would 5 nights work, searched again?' }] });
  assert.deepEqual(asked.r.body.actions.map((a: any) => a.type), ['search']);
  assert.equal(asked.m.reqs.length, 1);
});

test('a new place keeps its confirmation even when read as the yes (its dates line): no search, the page asks', async () => {
  const { r, m } = await ask('lisbon', 'replace it with Paris', [[{ name: 'propose_brief_change', input: { destination_city: 'Paris', answer_is_yes: true } }, reply('Paris instead of Lisbon?', 'trip')], [reply('Paris instead of Lisbon, same dates.', 'trip')]],
    { turns: [{ role: 'itinera', text: 'Compare Paris with your Lisbon trip, or replace it?' }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions.filter((a: any) => a.type === 'search'), []);
  assert.ok(r.body.proposal && r.body.proposal.note, 'the page\'s own replace question with its Yes');
  assert.equal(m.reqs.length, 2, 'the place question is in the result: the reply waits for it');
});

test('run_search with no proposal waiting: the early "searching" reply is not kept, nothing searches', async () => {
  const { r, m } = await ask('lisbon', 'yes', [[{ name: 'run_search', input: { proposal_id: '00000000-0000-4000-8000-000000000009' } }, reply('Searching now.', 'search')], [reply('There is no search waiting for a yes.', 'none')]]);
  assert.equal(m.reqs.length, 2);
  assert.deepEqual(r.body.actions, []);
  assert.deepEqual(r.body.parts.map((p: any) => p.text), ['There is no search waiting for a yes.']);
});

test('a typed yes to the previous reply\'s proposal: run_search and its reply in one round', async () => {
  const run = await storedRun('lisbon');
  const first = await ask('lisbon', 'make it 5 nights', [[{ name: 'propose_brief_change', input: { nights: 5 } }, reply('Search again with 5 nights?', 'trip')]], {}, run);
  const pid = first.r.body.proposal.id;
  const yes = await ask('lisbon', 'yes', [[{ name: 'run_search', input: { proposal_id: pid } }, reply('Searching 5 nights now.', 'search')]], { last_proposal_id: pid }, run);
  assert.equal(yes.m.reqs.length, 1);
  assert.deepEqual(yes.r.body.actions.map((a: any) => a.type), ['search']);
  assert.deepEqual(yes.progress, ['Starting the search…']);
});

test('replyReady: only tools that did what was asked, with nothing in the result the reply must read', () => {
  assert.equal(replyReady('propose_brief_change', { content: { proposal_id: 'x', changes: [], needs_search: true } }), true);
  assert.equal(replyReady('propose_brief_change', { content: { proposal_id: 'x', asks: 'Replace Lisbon with Madrid?' } }), false);
  assert.equal(replyReady('propose_brief_change', { content: { error: 'no' }, is_error: true }), false);
  assert.equal(replyReady('propose_brief_change', { content: { started: true, airport_caveat: 'few flights' } }), false);
  assert.equal(replyReady('get_hotel', { content: { name: 'x' } }), false);
  assert.equal(replyReady('versions', { content: { applied: true, versions: [] } }), false);
  assert.equal(replyReady('act', { content: { confirm_id: 'x', needs_yes: true } }), false);
  assert.equal(replyReady('act', { content: { done: 'Starred' } }), true);
  assert.equal(replyReady('plan_trip', { content: { planning: true } }), true);
});

test('askedBefore: a question in the last reply, or a search with nothing to plan with; shape only', () => {
  assert.equal(askedBefore([{ role: 'itinera', text: 'Which should I search?' }], null), true);
  assert.equal(askedBefore([{ role: 'itinera', text: 'Done.' }], { plans: [{}] }), false);
  assert.equal(askedBefore([{ role: 'itinera', text: 'Which?' }, { role: 'traveler', text: 'hm' }], { plans: [{}] }), false);
  assert.equal(askedBefore([], { plans: [] }), true);
  assert.equal(askedBefore(undefined, null), false);
});

test('askStream: progress lines as they come, the last line is the answer; a stream with no answer is null', async () => {
  const enc = new TextEncoder();
  const chunks = ['{"progress":"Preparing', ' the change…"}\n{"status":200,', '"body":{"parts":[]}}\n'];
  const res = { body: new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close(); } }) };
  const seen: string[] = [];
  const last = await askStream(res, (l: string) => seen.push(l));
  assert.deepEqual(seen, ['Preparing the change…']);
  assert.deepEqual(last, { status: 200, body: { parts: [] } });
  const cut = await askStream({ body: new ReadableStream({ start(c) { c.enqueue(enc.encode('{"progress":"x"}\n')); c.close(); } }) }, () => {});
  assert.equal(cut, null);
});

test('two lookups in one round run together; their answer waits for both results (two rounds)', async () => {
  const { r, m } = await ask('lisbon', 'compare the two flights', [[{ name: 'get_flight', input: { id: 'lis-ua' } }, { name: 'get_flight', input: { id: 'lis-tp' } }], [reply('Both are listed above.', 'none', 'question')]]);
  assert.equal(r.status, 200);
  assert.equal(m.reqs.length, 2);
  assert.deepEqual(r.log.tools, ['get_flight', 'get_flight']);
  assert.deepEqual(m.reqs[1].messages.at(-1).content.map((b: any) => b.type), ['tool_result', 'tool_result']);
});
