#!/usr/bin/env node
// DEMO-2 (decision #112): capture the sample trips from made-up input. The providers are real, the store is in memory
// only: this script never connects to a database and reads nobody's data. scripts/build-samples.mjs turns its state
// file into fixtures/demo/samples.json.
//
//   node scripts/capture-samples.mjs read|search|version|cabin|discover <state.json>     (in this order; each runs once)
//
// Paid calls, so it needs Kamal's go-ahead (decision #35). Keys come from the environment and are never printed or kept.
// Hard limits: each step once (1 reading, 2 searches, 1 cabin check on 1 flight, 1 discovery), Anthropic $0.03 in all,
// 20 Ignav calls.

import fs from 'node:fs';
import { readSettings } from '../lib/settings.ts';
import { MemoryStore } from '../lib/store/memory.ts';
import { Budget } from '../lib/cost.ts';
import { chooseSources } from '../lib/providers/index.ts';
import { readTrip } from '../lib/intake/index.ts';
import { runSearch } from '../lib/orchestrator.ts';
import { cabinFlights } from '../lib/cabin.ts';
import { setBriefField } from '../src/intake/parse.js';
import { validateBrief } from '../lib/validate.ts';
import { runTool } from '../lib/ask/tools.ts';
import { mergeLearned } from '../lib/places-learned.ts';

// Made up for the demo: nobody's trip.
export const TEXT = 'Two friends from San Francisco, Lisbon 3 nights then Porto 3 nights, late April 2027, flying between, about $4,500';
const DATES = { start: '2027-04-20', end: '2027-04-26' }; // used when the reading leaves the dates open
const IDEAS = { words: 'Somewhere warm in February, from San Francisco', from_city: 'San Francisco', from_said: true, home_city: '', month: '2027-02', start: '', end: '', nights: 7, adults: 2, children_ages: [], drive_limit_h: -1, drive_said: '', more: false, drop: [], from_only: false };
const DAY = 86_400_000;

const [step, file] = process.argv.slice(2);
if (!file || !['read', 'search', 'version', 'cabin', 'discover'].includes(step)) { console.error('usage: capture-samples.mjs read|search|version|cabin|discover <state.json>'); process.exit(1); }
if (process.env.FIRESTORE_EMULATOR_HOST || process.env.K_SERVICE) { console.error('Memory store only.'); process.exit(1); }

const json = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { done: {}, store: {} };
if (state.done[step]) { console.error(`${step} already ran; it runs once.`); process.exit(1); }

process.env.ITINERA_ONE_PAGE = 'true';
const settings = readSettings({
  ITINERA_SEARCH_ENABLED: 'true', ITINERA_STORE: 'memory', ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_MULTI_CITY: 'true', ITINERA_AI_LAYOUT: 'true',
  ITINERA_LLM_USD_PER_DAY: '0.03', ITINERA_SEARCHES_PER_DAY: '2', ITINERA_IGNAV_CALLS_PER_DAY: '20',
  ...Object.fromEntries(['ANTHROPIC_API_KEY', 'IGNAV_API_KEY', 'LITEAPI_KEY', 'TRAVELPAYOUTS_TOKEN'].map((k) => [k, process.env[k] || ''])),
});
if (settings.store !== 'memory') throw new Error('Memory store only.');
const store = new MemoryStore();
for (const [k, v] of Object.entries(state.store)) if (store[k] instanceof Map) store[k] = new Map(v);
const data = { places: json('fixtures/places.json'), airports: json('fixtures/airports.json'), offers: json('fixtures/sample-offers.json'), config: json('config/good-criteria.json') };
if (state.learned) mergeLearned(data, state.learned);
const deps = { settings, store, budget: new Budget(settings, store), sources: chooseSources(settings), fetch: globalThis.fetch, data };
const today = new Date().toISOString().slice(0, 10);

const search = async (brief, opts) => {
  let out = null;
  let id = null;
  await runSearch(validateBrief(brief, data.places, today, { multiCity: true }), { relaxations: [], user: 'itinera-demo', onRun: (x) => { id = x; }, ...opts }, deps, (e) => { if (['result', 'blocked', 'error'].includes(e.type)) out = e; });
  if (!out || out.type !== 'result') throw new Error(`search: ${out ? `${out.type} ${out.reason || ''} ${out.message || ''}` : 'no answer'}`);
  console.log('plans', out.result?.plans?.length, 'total', out.result?.plans?.[0]?.total);
  return id || out.run_id;
};

state.done[step] = new Date().toISOString(); // counted even when it fails: the budget is never exceeded by a retry
try {
  if (step === 'read') {
    const r = await readTrip(TEXT, today, { settings, budget: deps.budget, fetch: deps.fetch, places: data.places, data, store });
    if (r.learned) { state.learned = r.learned; }
    state.brief = { ...r.brief, text: TEXT };
    console.log('source', r.source, 'usd', r.usd, JSON.stringify({ o: r.brief.origin, cities: r.brief.cities, between: r.brief.between, dates: r.brief.dates, t: r.brief.travelers, b: r.brief.budget, q: r.brief.questions, u: r.brief.unsupported, toggles: r.brief.toggles }));
  }
  if (step === 'search') {
    // The page's own answer to "Which week?", its first choice.
    if (!state.brief.dates.start) state.brief = { ...setBriefField(state.brief, 'dates', DATES, data.places), questions: [] };
    console.log('dates', JSON.stringify(state.brief.dates));
    state.trip = await search(state.brief, {});
  }
  if (step === 'version') {
    const move = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 7 * DAY).toISOString().slice(0, 10);
    const base = (await store.getRun(state.trip)).brief;
    const brief = structuredClone(base);
    brief.dates = { ...brief.dates, start: move(base.dates.start), end: move(base.dates.end) };
    state.version = await search(brief, { version: { trip: state.trip, id: 'v1', user: 'itinera-demo' }, lazy: true });
  }
  if (step === 'cabin') {
    const r = await cabinFlights({ run_id: state.trip, cabin: 'premium_economy', leg: 'out' }, { ...deps, user: 'itinera-demo' });
    console.log(r.status, r.body.reason || '', 'looked', r.body.looked, 'passed', r.body.passed);
    if (r.status === 200) state.cabin = r.body;
  }
  if (step === 'discover') {
    const c = { screen: 'home', runId: null, result: null, brief: null, picked: {}, sample: false, ...deps, now: Date.now, searchesLeft: 5, lastProposalId: '', changes: [], actions: [], proposal: null, log: [], user: 'itinera-demo', env: {}, onePage: true, view: { state: 'empty', trips: [], categories: [] } };
    const r = await runTool('discover', IDEAS, c);
    const a = c.actions.find((x) => x.type === 'discover');
    if (!a) throw new Error(`discover: ${JSON.stringify(r.content)}`);
    state.ideas = { ...a.ideas, checked_at: new Date().toISOString() };
    console.log(a.ideas.cards.map((x) => `${x.name}: ${x.flights}; ${x.why}`).join('\n'));
  }
} finally {
  state.store = Object.fromEntries(['counters', 'runs', 'results', 'briefCache', 'intakes'].map((k) => [k, [...store[k]]]));
  fs.writeFileSync(file, JSON.stringify(state));
  console.log('counters', JSON.stringify(Object.fromEntries(store.counters)));
}
