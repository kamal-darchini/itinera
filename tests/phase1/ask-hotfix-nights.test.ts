// Hotfix (Kamal, live on rev 00162, 2026-11-22): on a 2-city trip (Lisbon 4 + Porto 3), "move my stay in
// Lisbon one day longer" was offered as a search, the typed yes searched, and POST /api/search refused it
// (400): the nights per city no longer added up, so the split was dropped. Stubbed model turns only:
// the model decides what the traveler meant; code keeps the trip consistent (dates and nights per city
// change together), checks it with the server's own validateBrief before offering or running a search,
// and a reply never says a refused search is running.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../../lib/store/memory.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { askItinera, NOT_CHANGED_TEXT } from '../../lib/ask/loop.ts';
import { validateBrief } from '../../lib/validate.ts';
import { packJson, snapshotResult } from '../../lib/trip.ts';
import { searchFailure } from '../../src/curation/present.js';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const ID = '11111111-2222-4333-8444-555555555555';
const ID2 = '22222222-3333-4444-8555-666666666666';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = new Date(NOW).toISOString().slice(0, 10);
const TODAY = '2026-11-16';
const DEFAULTS = { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, seats: 'unchanged', recheck: false };

/** A stored 2-city run, Lisbon 4 + Porto 3 (Mar 3–10 2027, flying between), from the sample offers: no provider call. */
async function twoCity(store = new MemoryStore()) {
  const { parseTrip, setBriefField, multiCityDates } = await import('../../src/intake/parse.js');
  const { runMultiCuration, multiLegs, cityBrief } = await import('../../src/curation/multi.js');
  const { searchSampleOneWay, sampleCityStays } = await import('../../src/search/sample-adapter.js');
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults, about $6000.', data.places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l: any) => ({ ...l, raws: searchSampleOneWay(b, l, data.offers, data.airports, NOW) }));
  const result: any = runMultiCuration({ brief: b, config: data.config, airports: data.airports, places: data.places, now: NOW, dates, legs, cityStays: (city: string, w: any) => sampleCityStays(cityBrief(b, city, data.places), city, w, data.offers, NOW), maxWindows: 2 });
  await store.createRun({ id: ID2, status: 'done', brief: b, created_at: new Date(NOW).toISOString(), steps: [] } as any);
  await store.saveResult({ run_id: ID2, checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], json: packJson(JSON.stringify(result)) } as any);
  return { store, brief: b };
}

async function oneCity(store = new MemoryStore()) {
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => ID }, () => {});
  return { store, brief };
}

/** A scripted model: tool rounds, then the JSON reply. */
function model(script: any[]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    reqs.push(JSON.parse(init.body));
    const s = script[Math.min(i++, script.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: t.name === 'propose_brief_change' ? { ...DEFAULTS, ...t.input } : t.input })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: s.source || 'our_data' }], cites: [], change_said: s.said || 'none', heard: 'change' }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs };
}

async function ask(store: MemoryStore, runId: string, o: { message: string; script: any[]; last_proposal_id?: string; screen?: string }) {
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, store);
  const m = model(o.script);
  const r = await askItinera({ screen: o.screen || 'plan', message: o.message, run_id: runId, last_proposal_id: o.last_proposal_id, view: { state: 'plan', trips: [], categories: [] }, today: TODAY },
    { settings, budget, store, fetch: m.fn as any, sources: { sample: false }, data, env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  return { r, m };
}

/** The brief the page would search: the run's brief with the ops, applied in order (src/ui/app.js searchWith). */
async function applied(brief: any, ops: any[]) {
  const { setBriefField } = await import('../../src/intake/parse.js');
  return ops.reduce((b: any, o: any) => setBriefField(b, o.field, o.value, data.places), brief);
}
const valid = (b: any) => { try { validateBrief(b, data.places, TODAY, { multiCity: true }); return 'ok'; } catch (e: any) { return e.message; } };

test('Hotfix · 2-city "move my stay in Lisbon one day longer": Lisbon 5 + Porto 3, the trip a night longer, a valid brief; the yes runs one search', async () => {
  const { store, brief } = await twoCity();
  const before = await store.getCounter(`searches_${DAY}`);
  // Step 1: the model reads "one day longer" as Lisbon 5 nights (it may or may not also give the end date).
  for (const input of [{ city_nights: [5, 3] }, { city_nights: [5, 3], end: '2027-03-11' }, { city_nights: [5, 3], nights: 8 }]) {
    const { r } = await ask(store, ID2, { message: 'move my stay in Lisbon one day longer', script: [{ tools: [{ name: 'propose_brief_change', input }] }, { reply: 'Lisbon 4 → 5 nights, the trip ends Mar 11. Search again with Lisbon 5 nights and Porto 3 nights?', said: 'trip' }] });
    assert.equal(r.status, 200);
    assert.ok(r.body.proposal, JSON.stringify(r.log.calls));
    assert.deepEqual(r.body.actions, [], 'nothing is applied or searched before the yes');
    const p = (await store.getResult(`askprop_${r.body.proposal.id}`))!;
    const kept = snapshotResult(p).ops;
    const next = await applied(brief, kept);
    assert.equal(valid(next), 'ok', `the searched brief passes the server's check (${JSON.stringify(input)})`);
    assert.deepEqual(next.cities.map((c: any) => c.nights), [5, 3]);
    assert.deepEqual([next.dates.start, next.dates.end, next.dates.nights], ['2027-03-03', '2027-03-11', 8]);
    assert.equal(next.between[0].mode, 'flight', 'the hop answer is kept');
    assert.match(r.body.proposal.chips.join(' | '), /7 → 8 nights/);
    assert.match(r.body.proposal.chips.join(' | '), /4 \+ 3 → 5 \+ 3/);
    assert.equal(r.body.parts[0].source, 'trip', 'a line about the change carries no "From the offers"');
  }
  // Step 2: the typed yes → one search action (the page runs it); nothing searched on the server.
  const p1 = await ask(store, ID2, { message: 'move my stay in Lisbon one day longer', script: [{ tools: [{ name: 'propose_brief_change', input: { city_nights: [5, 3] } }] }, { reply: 'Search again with Lisbon 5 nights?', said: 'trip' }] });
  const yes = await ask(store, ID2, { message: 'yes', last_proposal_id: p1.r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: p1.r.body.proposal.id } }] }, { reply: 'Searching again with Lisbon 5 nights.', said: 'search' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => a.type), ['search']);
  assert.equal(valid(await applied(brief, yes.r.body.actions[0].ops)), 'ok');
  assert.equal((await store.getCounter(`searches_${DAY}`)) - before, 0, 'the page runs the one search itself');
});

test('Hotfix · 2-city: a split that does not add up to the dates asked, or new dates that break the split, are refused in plain words; no proposal', async () => {
  const { store } = await twoCity();
  const mismatch = await ask(store, ID2, { message: 'Lisbon 5 and Porto 3, same dates', script: [{ tools: [{ name: 'propose_brief_change', input: { city_nights: [5, 3], nights: 7 } }] }, { reply: 'Those nights do not add up to the trip. Should the trip be 8 nights, or Porto 2?' }] });
  assert.equal(mismatch.r.body.proposal, null);
  assert.match(JSON.stringify(mismatch.m.reqs[1].messages.at(-1).content), /don't add up to the trip's 7 nights/);
  const longer = await ask(store, ID2, { message: 'one more night', script: [{ tools: [{ name: 'propose_brief_change', input: { nights: 8 } }] }, { reply: 'Which city gets the extra night, Lisbon or Porto?' }] });
  assert.equal(longer.r.body.proposal, null, 'no search offered with the split open');
  assert.match(JSON.stringify(longer.m.reqs[1].messages.at(-1).content), /no longer adds up\. Ask how many nights in each city/);
  assert.equal(longer.r.body.parts[0].text, 'Which city gets the extra night, Lisbon or Porto?', 'the chat asks only what is missing');
});

test('Hotfix · a proposal that would be refused never searches: run_search re-checks; a reply saying it searched is replaced by the honest line', async () => {
  const { store } = await twoCity();
  // A proposal kept from before the fix: only the split, which drops itself (5 + 3 ≠ 7).
  const id = '99999999-8888-4777-8666-555555555555';
  await store.saveResult({ run_id: `askprop_${id}`, checked_at: new Date(NOW).toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify({ id, chips: ['Nights per city 4 + 3 → 5 + 3'], ops: [{ field: 'city_nights', value: [5, 3] }], run_id: ID2, at: NOW, used: false })) } as any);
  const { r, m } = await ask(store, ID2, { message: 'yes', last_proposal_id: id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: id } }] }, { reply: 'The search is running again with Lisbon for 5 nights.', said: 'search' }] });
  assert.deepEqual(r.body.actions, [], 'no search action');
  assert.match(JSON.stringify(m.reqs[1].messages.at(-1).content), /The search did not start: the nights in each city are not set/);
  assert.equal(r.body.parts[0].text, NOT_CHANGED_TEXT, 'never "the search is running"');
});

test('Hotfix · 1-city "one more night": nights 8, a valid brief; the yes searches once', async () => {
  const { store, brief } = await oneCity();
  const p = await ask(store, ID, { message: 'one more night', script: [{ tools: [{ name: 'propose_brief_change', input: { nights: 8 } }] }, { reply: 'Eight nights instead of seven. Search again?', said: 'trip' }] });
  assert.ok(p.r.body.proposal);
  assert.match(p.r.body.proposal.chips.join(' '), /7 → 8 nights/);
  const yes = await ask(store, ID, { message: 'yes', last_proposal_id: p.r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: p.r.body.proposal.id } }] }, { reply: 'Searching with 8 nights.', said: 'search' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => a.type), ['search']);
  const next = await applied(brief, yes.r.body.actions[0].ops);
  assert.equal(valid(next), 'ok');
  assert.equal(next.dates.nights, 8);
});

test('Hotfix · the page names the real reason of a refused search (not "didn\'t read clearly")', () => {
  for (const [why, title] of [['nights per city missing', "The nights in each city aren't set."], ['nights per city must add up to the trip', "The nights in each city don't add up to the trip."], ['how to get between the cities is not answered', 'How you get between the two cities is still open.']]) {
    const f = searchFailure({ message: `This trip can't be searched: ${why}.` });
    assert.equal(f.title, title);
    assert.doesNotMatch(`${f.title} ${f.message}`, /didn't read clearly/);
  }
});
