// SWAP-1 (Kamal, live 2026-11-23: on a Lisbon 4 + Porto 3 trip he asked for Porto first; destination_city Porto made a
// Porto-only search, and asked to fix it the reply insisted the page showed the plan he asked for). Stubbed model turns.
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

import { tripClaimGap } from '../../lib/ask/guard.ts';
import { tripShape } from '../../lib/ask/snapshot.ts';

test('SWAP-1 · "Porto first, then Lisbon": one change keeping both cities with their nights and the dates; valid before the yes; the yes searches both', async () => {
  const { store, brief } = await twoCity();
  const { r, m } = await ask(store, ID2, { message: 'actually do Porto first, then Lisbon', script: [{ tools: [{ name: 'propose_brief_change', input: { cities: ['Porto', 'Lisbon'] } }] }, { reply: 'Porto (3 nights) then Lisbon (4 nights), same dates. Search again?', said: 'trip' }] });
  assert.ok(r.body.proposal, JSON.stringify(r.body));
  assert.deepEqual(r.body.actions, [], 'nothing applied or searched before the yes');
  assert.match(r.body.proposal.chips.join(' | '), /Lisbon \(4\) then Porto \(3\) → Porto \(3\) then Lisbon \(4\)/);
  const next = await applied(brief, snapshotResult((await store.getResult(`askprop_${r.body.proposal.id}`))!).ops);
  assert.equal(valid(next), 'ok');
  assert.deepEqual(next.cities.map((c: any) => [c.value, c.nights]), [['porto', 3], ['lisbon', 4]]);
  assert.deepEqual([next.destination.value, next.dates.start, next.dates.end, next.between[0].mode], ['porto', brief.dates.start, brief.dates.end, 'flight']);
  // The model saw the trip on the page in plain words.
  assert.ok(JSON.stringify(m.reqs[0]).includes('Lisbon (4 nights) then Porto (3 nights)'));
  const yes = await ask(store, ID2, { message: 'yes', last_proposal_id: r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: r.body.proposal.id } }] }, { reply: 'Searching Porto then Lisbon.', said: 'search' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => a.type), ['search']);
  const searched = await applied(brief, yes.r.body.actions[0].ops);
  assert.deepEqual(searched.cities.map((c: any) => c.value), ['porto', 'lisbon'], 'the restarted search covers both cities');
});

test('SWAP-1 · the guard: a reply claiming a trip the page does not have is retried once, then code says what is there and offers the fix', async () => {
  const one = await oneCity();
  const wrong = { reply: 'The page shows both cities: Porto then Lisbon, as you asked.' };
  const fixed = await ask(one.store, ID, { message: 'the plan only has Porto, fix it', script: [wrong, { reply: 'The page shows Lisbon only, 7 nights. Want me to make it Porto then Lisbon?' }] });
  assert.match(fixed.r.body.parts.map((p: any) => p.text).join(' '), /Lisbon only/);
  assert.ok(JSON.stringify(fixed.m.reqs[1]).includes("describes a trip the page doesn't have"), 'the retry carries the note');
  const stuck = await ask(one.store, ID, { message: 'fix it', script: [wrong, wrong, wrong] });
  assert.match(stuck.r.body.parts[0].text, /^The trip on the page is Lisbon only/);
  assert.match(stuck.r.body.parts[0].text, /order you want/);
  // A 2-city run and a reply with the other order is caught too.
  const two = await twoCity();
  const said = { reply: 'Yes, Porto first, then Lisbon.' };
  const ord = await ask(two.store, ID2, { message: 'is it Porto first now?', script: [said, said, said] });
  assert.match(ord.r.body.parts[0].text, /Lisbon \(4 nights\) then Porto \(3 nights\)/);
});

test('SWAP-1 · tripClaimGap: only claims against the brief (the right order and one city pass)', async () => {
  const { brief } = await twoCity();
  const p = data.places;
  assert.equal(tripShape(brief, p), 'Lisbon (4 nights) then Porto (3 nights)');
  assert.equal(tripClaimGap('Your plan: Lisbon then Porto, 4 and 3 nights.', brief, p), '');
  assert.equal(tripClaimGap('Porto → Lisbon is on the page.', brief, p), 'Lisbon (4 nights) then Porto (3 nights)');
  const lis = await lisbonBrief();
  assert.equal(tripClaimGap('Your Lisbon trip, 7 nights.', lis, p), '');
  assert.match(tripClaimGap('Both cities are on the page.', lis, p), /^Lisbon only/);
});
