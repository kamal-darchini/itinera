// Approved item 6 (the AI owns the page), phase 1: the server half. One short Haiku call of one kind arranges
// the card grids (the Flights step as soon as the flights are judged, each city's hotels after the plans) and
// Your plan's parts; code checks every reply (src/curation/arrange.js). The chat's `arrange` tool changes the
// same arrangement when the traveler asks. Every model reply here is a stub: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { composeArrangement, arrangeInput, arrangeSchema, buildArrangeRequest, arrangeSystemPrompt, checkArrangeReply, arrangeLogLine, ARRANGE_MAX_TOKENS, ARRANGE_TIMEOUT_MS } from '../../lib/layout.ts';
import { askItinera, changeBacked } from '../../lib/ask/loop.ts';
import { askTools, ASK_TOOL_NAMES } from '../../lib/ask/schema.ts';
import { cleanArrangement } from '../../lib/ask/snapshot.ts';
import { stepFromResult } from '../../src/curation/arrange-steps.js';
import { validateBrief } from '../../lib/validate.ts';
import { readTrip } from '../../lib/trip.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, lisbonBrief, never } from './helpers.ts';
import { runSample, MEXICO_TEXT, MEXICO_DATES, LISBON_TEXT, LISBON_DATES, config } from '../helpers.js';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const isArrange = (u: string, init: any) => u === ANTHROPIC && String(init?.body || '').includes('You arrange the cards');
const isLayout = (u: string, init: any) => u === ANTHROPIC && String(init?.body || '').includes('compare_rows');
const USAGE = { input_tokens: 1400, output_tokens: 180, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const reply = (body: any, usage: any = USAGE) => ({ body: { content: [{ type: 'text', text: JSON.stringify(body) }], usage, stop_reason: 'end_turn' } });
const LAYOUT = { plans_page: ['lead', 'compare_table', 'notes', 'how_we_picked'], compare_rows: ['total', 'prices'], plan_page: ['why', 'journey', 'flight_timeline', 'stays', 'breakdown', 'book'], emphasis: [], alternatives: [], why_lines: [], area_notes: [] };

function quiet<T>(fn: () => Promise<T>): Promise<{ out: T; logs: string[] }> {
  const log = console.log;
  const logs: string[] = [];
  console.log = (...a: any[]) => { logs.push(a.join(' ')); };
  return fn().then((out) => ({ out, logs })).finally(() => { console.log = log; });
}

// ---- The call ----------------------------------------------------------------------------------

test('The request: thinking off, the instructions cached, the reply capped; the grids\' cards by short id with their facts, labels and the bases they fit', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const step = stepFromResult(result, brief, config, 'flights');
  const { input, ids } = arrangeInput([step], brief, ['journey', 'guides', 'flight', 'stay', 'costs', 'before-you-go']);
  const req: any = buildArrangeRequest(input, arrangeSchema('flight', true), liveSettings());
  assert.deepEqual(req.thinking, { type: 'disabled' });
  assert.deepEqual(req.system, [{ type: 'text', text: arrangeSystemPrompt(), cache_control: { type: 'ephemeral' } }]);
  assert.equal(req.max_tokens, ARRANGE_MAX_TOKENS);
  assert.equal(ARRANGE_TIMEOUT_MS, 10000);
  for (const k of ['temperature', 'top_p', 'top_k']) assert.equal(k in req, false);
  assert.deepEqual(Object.keys(input), ['trip', 'grids', 'plan_parts']);
  assert.deepEqual(Object.keys(input.trip), ['words', 'travelers', 'switched_on', 'prefs', 'wishes', 'near']);
  const g = input.grids[0];
  assert.equal(g.scope, 'flights');
  g.cards.forEach((c: any, i: number) => {
    assert.equal(c.id, `f${i + 1}`);
    assert.match(c.facts, /\$[\d,]+/);
    assert.ok(Array.isArray(c.fits));
  });
  assert.ok(g.cards.some((c: any) => (c.labels || []).includes('Cheapest')), 'the labels code gave the cards');
  assert.ok(g.cards[0].fits.includes('max_one_stop'), 'the bases a 1-stop flight fits');
  assert.doesNotMatch(JSON.stringify(input), /https?:|booking|hotel_id|retrieved_at/);
  // The schema: the same bytes for every search of a kind (the grids and ids are in the input, checked in code),
  // so the instructions and the template are read from the prompt cache; no unions.
  const sch = req.output_config.format.schema;
  assert.equal(JSON.stringify(sch), JSON.stringify(arrangeSchema('flight', true)));
  assert.doesNotMatch(JSON.stringify(sch), /"f1"|"flights"\]|enum":\["journey/);
  assert.deepEqual(sch.properties.steps.items.properties.groups.items.properties.basis.enum.slice(0, 3), ['any', 'pick', 'nonstop']);
  assert.doesNotMatch(JSON.stringify(sch), /anyOf|oneOf|"type":\[/);
  assert.ok(JSON.stringify(sch).length < 4500, `${JSON.stringify(sch).length} chars`);
});

test('The reply is checked: short ids mapped back, another grid\'s or unknown ids dropped, a basis checked on every card; the plan only with its own parts', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const steps: any[] = ['flights', 'hotels-lisbon'].map((s) => stepFromResult(result, brief, config, s));
  const { ids } = arrangeInput(steps, brief, ['journey', 'flight', 'stay', 'costs']);
  const sid = (scope: string, i: number) => [...ids.entries()].filter(([, v]) => v.scope === scope)[i][0];
  const raw = {
    steps: [
      { scope: 'flights', group_by: 'none', groups: [{ title: 'Morning departures, as you like', basis: 'depart_morning', cards: [sid('flights', 0), sid('flights', 1), sid('hotels-lisbon', 0), 'f99'], fold: false, size: 'big' }], featured: [{ card: sid('flights', 1), reason: 'Departs 7:05 am' }], rest: 'fold' },
      { scope: 'hotels-lisbon', group_by: 'none', groups: [{ title: 'Over $9,999', basis: 'freecancel', cards: [], fold: false, size: 'regular' }], featured: [], rest: 'show' },
      { scope: 'hotels-rome', group_by: 'stars', groups: [], featured: [], rest: 'show' },
    ],
    plan: { order: ['stay', 'journey', 'guides'], folded: ['costs', 'nowhere'] },
  };
  const { arrange, dropped } = checkArrangeReply(raw, steps, ids, ['journey', 'flight', 'stay', 'costs']);
  const f = arrange!.steps.flights;
  assert.equal(f.by, 'ai');
  const fl: any = steps[0];
  assert.ok(fl.cards[0].dep_min < 720 && fl.cards[1].dep_min < 720, 'the sample\'s first two flights leave in the morning');
  assert.deepEqual(f.groups[0].ids, [fl.cards[0].id, fl.cards[1].id], 'only this grid\'s real cards, mapped back');
  assert.ok(dropped.includes('card:f99'), dropped.join());
  assert.ok(dropped.some((x) => x.startsWith('card:h')), 'a hotel id in the flights grid is dropped');
  assert.ok(dropped.includes('scope:hotels-rome'));
  assert.ok(arrange!.steps['hotels-lisbon'], 'kept: the free-cancellation group draws');
  assert.deepEqual(arrange!.plan, { order: ['stay', 'journey'], folded: ['costs'] }, 'parts this trip has');
  assert.deepEqual(checkArrangeReply({ steps: [{ scope: 'flights', groups: [{ basis: 'nonstop', cards: [] }] }] }, steps, ids, null), { arrange: null, dropped: ['flights:group:nonstop', 'flights:empty'] }, 'no nonstop here: nothing to keep');
  assert.match(arrangeLogLine('r1', { source: 'ai', kind: 'flight', ms: 1800, usd: 0.0002, tokens: { in: 1400, out: 180, cache_read: 0, cache_write: 0 } }), /^\[run r1\] arrange flight ai 1800 ms in=1400 cache_read=0 cache_write=0 out=180 usd=0.0002 ok$/);
});

test('A failure is the default: paid calls off, a timeout (not billed), a reply cut off, nothing that draws', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const step = stepFromResult(result, brief, config, 'flights');
  const run = async (respond: any, extra: Record<string, string> = {}, timeoutMs?: number) => {
    const settings = liveSettings(extra);
    const { budget } = budgetFor(settings);
    const f = fakeFetch([{ match: isArrange, respond }]);
    const out = await composeArrangement([step], brief, null, { settings, budget, fetch: f.fn as any, now: () => NOW, timeoutMs });
    return { out, calls: f.calls.length, usage: await budget.usage() };
  };
  assert.equal((await run(() => reply({}), { ITINERA_SEARCH_ENABLED: 'false' })).out.log.reason, 'paid_calls_off');
  const slow = await run(() => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  assert.equal(slow.out.log.reason, 'timeout');
  assert.equal(slow.usage.llm_usd_today, 0, 'a request that never answered is not billed');
  assert.equal((await run(() => ({ body: { content: [{ type: 'text', text: '{"steps":' }], usage: USAGE, stop_reason: 'max_tokens' } }))).out.log.reason, 'incomplete_output');
  const none = await run(() => reply({ steps: [{ scope: 'flights', group_by: 'none', groups: [], featured: [], rest: 'show' }] }));
  assert.equal(none.out.arrange, null);
  assert.equal(none.out.log.reason, 'nothing_arranged');
  const ok = await run(() => reply({ steps: [{ scope: 'flights', group_by: 'stops', groups: [], featured: [], rest: 'show' }] }));
  assert.ok(ok.out.arrange!.steps.flights);
  assert.ok(ok.out.log.usd > 0 && ok.out.log.usd < 0.0005, `$${ok.out.log.usd}`);
  assert.ok(ok.usage.llm_usd_today > 0, 'counted by the cost guard');
});

// ---- In a search ---------------------------------------------------------------------------------

/** A 1-city search on the sample offers treated as live (no provider calls), the layout and the arrangement stubbed. */
async function search(o: { env?: Record<string, string>; arrange?: (input: any) => any; text?: string; dates?: any; slowStays?: boolean } = {}) {
  const settings = liveSettings({ ITINERA_AI_LAYOUT: 'true' });
  const { budget, store } = budgetFor(settings);
  const base: any = chooseSources(readSettings({}), {});
  const sources: any = { ...base, sample: false };
  if (o.slowStays) { const s = base.stays; sources.stays = { ...s, search: async (...a: any[]) => { await new Promise((r) => setTimeout(r, 40)); return s.search(...a); } }; }
  const inputs: any[] = [];
  const f = fakeFetch([
    { match: isLayout, respond: () => reply(LAYOUT) },
    { match: isArrange, respond: (_u: string, init: any) => { const input = JSON.parse(JSON.parse(init.body).messages[0].content); inputs.push(input); return reply(o.arrange ? o.arrange(input) : { steps: [] }); } },
  ]);
  const brief = o.text ? setBriefField(parseTrip(o.text, data.places, TODAY), 'dates', o.dates, data.places) : await lisbonBrief();
  const events: SearchEvent[] = [];
  let n = 0;
  const { logs } = await quiet(() => runSearch(brief, {}, { settings, budget, store, sources, fetch: f.fn as any, data, now: () => NOW + (n++), newId: () => 'run-a6', env: o.env ?? { ITINERA_ONE_PAGE: 'true' } }, (e) => events.push(e)));
  return { events, calls: f.calls, inputs, logs, run: await store.getRun('run-a6'), store };
}
/** Every grid of the input arranged one way: the first grid's first group a basis, the hotels by area, the plan stay-led. */
function arrangeAll(input: any) {
  return {
    steps: input.grids.map((g: any) => (g.scope.startsWith('flights')
      ? { scope: g.scope, group_by: 'none', groups: [{ title: 'Nonstop, as you asked', basis: 'nonstop', cards: [], fold: false, size: 'big' }], featured: [], rest: 'fold' }
      : { scope: g.scope, group_by: 'stars', groups: [], featured: [], rest: 'show' })),
    ...(input.plan_parts ? { plan: { order: ['stay', 'journey'], folded: ['before-you-go'] } } : {}),
  };
}

test('In a search (one page): the Flights step is arranged while the hotels are searched and goes out with the plans; each city\'s hotels follow with the layout', async () => {
  const { events, calls, inputs, logs, run } = await search({ text: MEXICO_TEXT, dates: MEXICO_DATES, arrange: arrangeAll, slowStays: true });
  assert.equal(calls.filter((c) => isArrange(c.url, c.init)).length, 2, 'two short calls: the flights (early) and the hotels');
  assert.equal(calls.filter((c) => isLayout(c.url, c.init)).length, 1, 'the layout call as before');
  assert.deepEqual(inputs[0].grids.map((g: any) => g.scope), ['flights']);
  assert.ok(inputs[0].plan_parts.includes('stay'), 'the plan\'s parts go with the early call');
  assert.deepEqual(inputs[1].grids.map((g: any) => g.scope), ['hotels-mexico_city']);
  const res: any = events.find((e) => e.type === 'result');
  assert.ok(res.result.arrange && res.result.arrange.steps.flights, 'the Flights step\'s arrangement went out with the plans');
  assert.deepEqual(res.result.arrange.plan, { order: ['stay', 'journey'], folded: ['before-you-go'] });
  const lay: any = events.find((e) => e.type === 'layout');
  assert.ok(lay.result.arrange.steps['hotels-mexico_city'], 'the hotels came with the layout');
  assert.ok(lay.result.arrange.steps.flights, 'and the flights are still there');
  // One timing line per call, and the run log keeps both.
  assert.equal(logs.filter((l) => /\] arrange (flight|hotel) ai \d+ ms .* ok/.test(l)).length, 2, logs.join('\n'));
  assert.deepEqual((run as any).layout.arrange.map((a: any) => a.kind), ['flight', 'hotel']);
});

test('In a search: an early arrangement that lands after the plans comes with the layout; off the one page (or on sample data) no arrangement call', async () => {
  const late = await search({ arrange: arrangeAll });
  const lay: any = late.events.find((e) => e.type === 'layout');
  assert.ok(lay && lay.result.arrange, 'the arrangement reached the page');
  const off = await search({ env: {}, arrange: arrangeAll });
  assert.equal(off.calls.filter((c) => isArrange(c.url, c.init)).length, 0, 'the old page: no arrangement call');
  assert.equal(off.calls.filter((c) => isLayout(c.url, c.init)).length, 1);
  assert.ok(!(off.events.find((e) => e.type === 'result') as any).result.arrange);
});

test('2 cities: each leg\'s flights are arranged early (flights-1, -2, -3) with the plan\'s per-city stays; each city\'s hotels after the plans', async () => {
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true', ITINERA_AI_LAYOUT: 'true' });
  const { budget, store } = budgetFor(settings);
  const sources: any = { ...chooseSources(readSettings({}), {}), sample: false };
  const inputs: any[] = [];
  const f = fakeFetch([
    { match: isLayout, respond: () => reply(LAYOUT) },
    { match: isArrange, respond: (_u: string, init: any) => { const input = JSON.parse(JSON.parse(init.body).messages[0].content); inputs.push(input); return reply(arrangeAll(input)); } },
  ]);
  const text = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(text, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  await quiet(() => runSearch(brief, {}, { settings, budget, store, sources, fetch: f.fn as any, data, now: () => NOW, newId: () => 'mc-a6', env: { ITINERA_ONE_PAGE: 'true' } }, (e) => events.push(e)));
  assert.deepEqual(inputs[0].grids.map((g: any) => g.scope), ['flights-1', 'flights-2', 'flights-3']);
  assert.deepEqual(inputs[0].plan_parts, ['journey', 'guides', 'flight', 'stay-lisbon', 'stay-porto', 'costs', 'before-you-go']);
  assert.deepEqual(inputs[1].grids.map((g: any) => g.scope), ['hotels-lisbon', 'hotels-porto']);
  const last = [...events].reverse().find((e) => e.type === 'layout' || e.type === 'result');
  assert.ok(last.result.arrange.steps['hotels-porto']);
});

// ---- The chat: arrange ----------------------------------------------------------------------------

const ID = '11111111-2222-4333-8444-555555555555';
async function storedRun(text?: string, dates?: any) {
  const store = new MemoryStore();
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = text ? setBriefField(parseTrip(text, data.places, TODAY), 'dates', dates, data.places) : await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => ID }, () => {});
  return { store, brief };
}
function model(script: any[]) {
  let i = 0;
  let k = 0;
  const results: any[] = [];
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    for (const m of req.messages) for (const c of Array.isArray(m.content) ? m.content : []) if (c.type === 'tool_result') results.push(c);
    const s = script[Math.min(i++, script.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: t.input })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: 'trip' }], cites: [], change_said: s.said || 'none', heard: 'change' }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, results };
}
const GRIDS = (city: string, shown = 'flights') => [{ id: 'flights', ...(shown === 'flights' ? { shown: true } : {}), arranged: 'default', groups: [] }, { id: `hotels-${city}`, ...(shown !== 'flights' ? { shown: true } : {}), arranged: 'ai', groups: [{ title: 'Baixa', cards: 1 }] }];
const STEPS_PAGE = (city: string, shown?: string) => ({ sections: [{ title: 'Choose your flight', items: [], lines: ['x'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: ['flights-all', 'hotels-all', 'checks'], grids: GRIDS(city, shown) } });
const PLAN_2 = { sections: [{ title: 'Your plan', items: [], lines: ['x'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }, { id: 'journey' }, { id: 'flight' }, { id: 'stay-lisbon' }, { id: 'stay-porto' }, { id: 'costs' }], on_demand: ['checks'], book: true, grids: [] } };

async function ask(message: string, script: any[], o: { page?: any; run?: { store: MemoryStore }; screen?: string } = {}) {
  const settings = liveSettings({});
  const run = o.run || await storedRun();
  const { budget } = budgetFor(settings, run.store);
  const m = model(script);
  const r = await askItinera({ screen: o.screen || 'plans', message, run_id: ID, page: o.page || STEPS_PAGE('lisbon'), today: '2026-11-16' },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data, env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  // What the tools said back to the model (an error's own words).
  const errors = m.results.filter((x: any) => x.is_error).map((x: any) => JSON.parse(x.content).error);
  return { r, results: m.results, errors };
}

test('The chat: arrange is a one-page tool (not strict, checked in code); off the one page there is none; arrange backs a "show" claim', () => {
  const on = askTools({ onePage: true });
  const t: any = on.find((x) => x.name === 'arrange');
  assert.ok(t && t.strict === false);
  assert.ok(!ASK_TOOL_NAMES.includes('arrange'));
  assert.deepEqual(t.input_schema.required, ['scope']);
  assert.equal(changeBacked('show', [{ type: 'arrange' }], false), true);
  assert.equal(changeBacked('show', [], false), false);
  // The page's grids reach the model checked: ids, flags, titles; anything else dropped.
  const a = cleanArrangement({ sections: [], on_demand: [], grids: [{ id: 'flights', shown: true, arranged: 'ai', groups: [{ title: 'Nonstop<script>', cards: 2, folded: true }] }, { id: '../x', arranged: 'x' }] });
  assert.deepEqual(a!.grids, [{ id: 'flights', shown: true, arranged: 'ai', groups: [{ title: 'Nonstop script ', cards: 2, folded: true }] }]);
});

test('Eval · "put the nonstops first" (Mexico City: all nonstop): an arrangement the page draws; on a trip with no nonstop it says so and changes nothing', async () => {
  const run = await storedRun(MEXICO_TEXT, MEXICO_DATES);
  const good = await ask('put the nonstops first', [{ tools: [{ name: 'arrange', input: { scope: 'flights', groups: [{ title: 'Nonstop', basis: 'nonstop', cards: [] }], rest: 'fold' } }] }, { reply: 'The nonstop flights are first.', said: 'show' }], { run, page: STEPS_PAGE('mexico_city') });
  const act = good.r.body.actions.find((x: any) => x.type === 'arrange');
  assert.ok(act, JSON.stringify(good.r.body.actions));
  assert.equal(act.scope, 'flights');
  assert.equal(act.arrange.groups[0].basis, 'nonstop');
  assert.equal(act.arrange.rest, 'fold');
  assert.match(act.what, /^Arranged the flights: Nonstop first/);
  assert.match(good.r.body.parts[0].text, /nonstop flights are first/, 'the reply stands: a tool backed it');
  const none = await ask('put the nonstops first', [{ tools: [{ name: 'arrange', input: { scope: 'flights', groups: [{ title: 'Nonstop', basis: 'nonstop', cards: [] }], rest: 'fold' } }] }, { reply: 'There is no nonstop flight here.', said: 'none' }]);
  assert.equal(none.r.body.actions.length, 0);
  assert.match(none.errors[0], /^None of these flights fits "nonstop", so nothing changed/);
});

test('Eval · "show me only the 5★ hotels big": no 5★ in Lisbon (said so, nothing changes); "the top rated ones big" draws them first in standard cards (#99: no card size), the rest folded', async () => {
  const run = await storedRun();
  const five = await ask('show me only the 5★ hotels big', [{ tools: [{ name: 'arrange', input: { scope: 'hotels-lisbon', groups: [{ title: '5★ hotels', basis: 'five', cards: [], size: 'big' }], rest: 'fold' } }] }, { reply: 'None of these hotels is 5★.', said: 'none' }], { run });
  assert.equal(five.r.body.actions.length, 0);
  assert.match(five.errors[0], /^None of these hotels fits "five"/);
  const top = await ask('the top rated ones big', [{ tools: [{ name: 'arrange', input: { scope: 'hotels-lisbon', groups: [{ title: 'Top rated', basis: 'toprated', cards: [], size: 'big' }], rest: 'fold' } }] }, { reply: 'The top rated hotels are big at the top.', said: 'show' }], { run });
  const act = top.r.body.actions[0];
  assert.equal(act.type, 'arrange');
  assert.equal(act.arrange.groups[0].size, 'regular', 'a size the model still sends is read as the standard card (#99)');
  const said = JSON.parse(top.results[0].content);
  assert.deepEqual(said.groups, [{ title: 'Top rated', cards: 3 }, { title: 'More hotels', cards: 1, folded: true }], 'the model hears what the page will draw');
});

test('Eval · "group the hotels by neighbourhood": the model\'s own groups by neighbourhood; a grid this trip doesn\'t have is refused', async () => {
  const run = await storedRun();
  // The model names the neighbourhoods (the source's area is mostly a street): its own groups, by ref.
  const trip: any = (await readTrip(run.store, ID)).body;
  const hs: any = stepFromResult(trip.result, trip.brief, config, 'hotels-lisbon');
  const byArea = new Map<string, string[]>();
  for (const c of hs.cards) byArea.set(c.area || 'Other', [...(byArea.get(c.area || 'Other') || []), `hotel:${c.id}`]);
  const asked = [...byArea.entries()].slice(0, 3).map(([title, cards]) => ({ title, basis: 'any', cards }));
  const g = await ask('group the hotels by neighbourhood', [{ tools: [{ name: 'arrange', input: { scope: 'hotels-lisbon', groups: asked } }] }, { reply: 'The hotels are grouped by neighbourhood.', said: 'show' }], { run });
  assert.deepEqual(g.r.body.actions[0].arrange.groups.map((x: any) => x.title), asked.map((x) => x.title));
  assert.equal(g.r.body.actions[0].arrange.group_by, 'none');
  const area = await ask('group the hotels by area', [{ tools: [{ name: 'arrange', input: { scope: 'hotels-lisbon', group_by: 'area' } }] }, { reply: 'Say how.', said: 'none' }], { run });
  assert.match(area.errors[0], /^Say how to arrange it: groups \(each with a basis; a neighbourhood is a group with basis any/, 'no code grouping by area (a street is not a neighbourhood)');
  const wrong = await ask('group them', [{ tools: [{ name: 'arrange', input: { scope: 'hotels-lisbon', groups: [{ title: 'Ribeira', basis: 'any', cards: ['hotel:a-porto-hotel'] }] } }] }, { reply: 'Not in Lisbon.', said: 'none' }], { run });
  assert.equal(wrong.errors[0], 'a-porto-hotel is not in the Lisbon hotels: name its cards by their refs from the page (hotel:<id>).');
  assert.match(g.r.body.actions[0].what, /Lisbon hotels/);
  const bad = await ask('group the Rome hotels', [{ tools: [{ name: 'arrange', input: { scope: 'hotels-rome', group_by: 'area' } }] }, { reply: 'There is no Rome on this trip.', said: 'none' }], { run });
  assert.equal(bad.r.body.actions.length, 0);
  assert.equal(bad.errors[0], 'There is no card grid "hotels-rome" on this trip; its grids are flights, hotels-lisbon.');
});

test('Eval · "move the Porto hotel above the flights on my plan": a move of the plan\'s own parts; not before the plan is open; never an unknown part', async () => {
  const run = await storedRun();
  const mv = await ask('move the Porto hotel above the flights on my plan', [{ tools: [{ name: 'arrange', input: { scope: 'plan', move: 'stay-porto', before: 'flight' } }] }, { reply: 'The Porto hotel is above the flights now.', said: 'show' }], { run, page: PLAN_2, screen: 'plan' });
  assert.deepEqual(mv.r.body.actions, [{ type: 'arrange', what: 'Moved Stay in Porto above Flight', scope: 'plan', plan: { move: 'stay-porto', before: 'flight', fold: [], unfold: [] } }]);
  const early = await ask('move the hotel up on my plan', [{ tools: [{ name: 'arrange', input: { scope: 'plan', move: 'stay', before: 'flight' } }] }, { reply: 'Open the plan first.', said: 'none' }], { run });
  assert.equal(early.r.body.actions.length, 0);
  assert.match(early.errors[0], /not on the page yet: open it first \(go_to plan\)/);
  const odd = await ask('move the spa above the flights', [{ tools: [{ name: 'arrange', input: { scope: 'plan', move: 'spa', before: 'flight' } }] }, { reply: 'There is no spa part.', said: 'none' }], { run, page: PLAN_2, screen: 'plan' });
  assert.equal(odd.r.body.actions.length, 0);
  assert.equal(odd.errors[0], 'There is no "spa" on this plan; its parts are journey, flight, stay-lisbon, stay-porto, costs.');
});

test('HOTEL-2 · "show breakfast and the distance to Alfama on the cards": arrange sets the card facts (a known area: free); a place it can\'t name is said, nothing changes', async () => {
  const run = await storedRun();
  const ok = await ask('show breakfast and the distance to Alfama on the cards', [{ tools: [{ name: 'arrange', input: { scope: 'hotels-lisbon', card_facts: ['board', 'place', 'board', 'nope'], card_place: 'Alfama' } }] }, { reply: 'Hotel cards now show meals and the walk to Alfama.', said: 'show' }], { run });
  const act = ok.r.body.actions[0];
  assert.equal(act.type, 'arrange');
  assert.deepEqual(act.card_facts.keys, ['board', 'place']);
  assert.deepEqual(act.card_facts.place, { name: 'Alfama', lat: 38.7116, lng: -9.13, city: 'lisbon' });
  assert.match(act.what, /^Hotel cards now show meals, distance to Alfama$/);
  const bad = await ask('show the distance on cards', [{ tools: [{ name: 'arrange', input: { scope: 'flights', card_facts: ['place'] } }] }, { reply: 'Card facts are for hotels.', said: 'none' }], { run });
  assert.equal(bad.r.body.actions.length, 0);
  assert.match(bad.errors[0], /hotel step/);
});
