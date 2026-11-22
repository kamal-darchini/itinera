// Ask Itinera (docs/specs/ask-itinera.md, roadmap #29): the loop, its tools and its guardrails,
// with a stubbed model only. No paid call, no real key: every Anthropic reply is scripted here,
// and any other URL fails the test (no search, no provider call).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { packJson, snapshotResult } from '../../lib/trip.ts';
import { askItinera, askRoundUsd, buildAskRequest, readReply, changeBacked, NOT_CHANGED_TEXT, ASK_MAX_TOKENS } from '../../lib/ask/loop.ts';
import { askTools, askReplySchema, askSystemPrompt } from '../../lib/ask/schema.ts';
import { askSnapshot, estTokens, cleanPage, SNAP_CAP_TOKENS } from '../../lib/ask/snapshot.ts';
import { briefOps, runTool } from '../../lib/ask/tools.ts';
import { buildEvidence, checkParts, unvouched, LEFT_OUT_TEXT } from '../../lib/ask/guard.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings, json, recorded } from './helpers.ts';

const ID = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = new Date(NOW).toISOString().slice(0, 10);
const EVALS = json('tests/fixtures/ask-evals.json').cases;

/** A finished Seattle → Lisbon search (sample data, 0 calls) kept in a memory store under ID. */
async function storedRun(o: { live?: boolean; liteapiStay?: string } = {}) {
  const store = new MemoryStore();
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const events: any[] = [];
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => ID }, (e) => events.push(e));
  if (o.live || o.liteapiStay) store.runs.get(ID)!.sample = false;
  if (o.liteapiStay) {
    // One stay as a live LiteAPI hotel, so get_hotel reaches the listing (lib/hotel-details.ts).
    const snap = (await store.getResult(ID))!;
    const r = snapshotResult(snap);
    for (const list of Object.values<any>(r.stays_by_window)) for (const s of list) if (s.id === o.liteapiStay) { s.source = 'LiteAPI'; s.hotel_id = 'lp1'; }
    await store.saveResult({ ...snap, json: packJson(JSON.stringify(r)) });
  }
  const result = events.find((e) => e.type === 'result').result;
  return { store, brief, result };
}

const schemaDefaults: Record<string, any> = {
  filter_current_results: { flight_filters: [], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 },
  propose_brief_change: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [] },
};
const usage = (req: any) => {
  // As the API would bill it: the system prompt + tools are the cached prefix, the rest is new.
  const prefix = estTokens({ system: req.system, tools: req.tools });
  return { input_tokens: Math.max(0, estTokens(req) - prefix), cache_read_input_tokens: prefix, cache_creation_input_tokens: 0, output_tokens: 250 };
};
const textReply = (reply: any, req: any) => ({ body: { content: [{ type: 'text', text: typeof reply === 'string' ? reply : JSON.stringify(reply) }], stop_reason: 'end_turn', usage: usage(req) } });
/** The snapshot the model was sent (the first user message's first block). */
const sentSnapshot = (req: any) => JSON.parse(req.messages[0].content[0].text.replace(/^[^\n]*\n/, ''));

/** A model that plays a script, one entry per round. Records every request it gets. */
function scriptedModel(script: any[], extra: any[] = []) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([
    ...extra,
    { match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
      const req = JSON.parse(init.body);
      reqs.push(req);
      const step = script[Math.min(i++, script.length - 1)];
      if (step.status) return { status: step.status, body: { error: { type: 'x', message: 'stub' } } };
      if (step.wait) {
        await new Promise((res, rej) => {
          const t = setTimeout(res, step.wait);
          init.signal?.addEventListener('abort', () => { clearTimeout(t); const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
        });
      }
      if (step.raw) return textReply(step.raw, req);
      if (step.tools) {
        const pending = sentSnapshot(req).pending_proposal || '';
        return { body: { content: step.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: JSON.parse(JSON.stringify({ ...(schemaDefaults[t.name] || {}), ...t.input }).replace(/"\$pending"/g, JSON.stringify(pending))) })), stop_reason: 'tool_use', usage: usage(req) } };
      }
      return textReply(step.reply, req);
    } },
  ]);
  return { fn: f.fn, calls: f.calls, reqs };
}

type AskOpts = { screen: string; message: string; script: any[]; env?: Record<string, string>; store?: MemoryStore; brief?: any; picked?: any; changes?: any[]; extra?: any[]; roundMs?: number; withRun?: boolean; page?: any; turns?: any[]; last_proposal_id?: string; now?: number };
async function ask(o: AskOpts) {
  const settings = liveSettings(o.env || {});
  const store = o.store || (await storedRun()).store;
  const { budget } = budgetFor(settings, store);
  const m = scriptedModel(o.script, o.extra);
  const withRun = o.withRun ?? (o.screen === 'plans' || o.screen === 'plan');
  const r = await askItinera({ screen: o.screen, message: o.message, run_id: withRun ? ID : undefined, brief: o.brief, picked: o.picked, changes: o.changes, page: o.page, turns: o.turns, last_proposal_id: o.last_proposal_id, today: '2026-11-16' },
    { settings, budget, store, fetch: m.fn as any, sources: { sample: false }, data, env: o.env || {}, now: () => o.now ?? NOW, roundMs: o.roundMs });
  return { r, m, store, budget };
}

/** A reply that proposed a search, then the traveler's answer to it (the tab sends the proposal id). */
async function proposeThen(store: MemoryStore, first: { message: string; script: any[] }, then: AskOpts) {
  const one = await ask({ screen: then.screen, message: first.message, script: first.script, store });
  const id = one.r.body.proposal?.id || '';
  const turns = [{ role: 'traveler', text: first.message }, { role: 'itinera', text: one.r.body.parts.map((p: any) => p.text).join(' ') }];
  return { one, two: await ask({ ...then, store, turns, last_proposal_id: then.last_proposal_id ?? id }) };
}

// ---- The evals (AC-C14) --------------------------------------------------------------------------

const PAGES = json('tests/fixtures/ask-evals.json').pages;
for (const c of EVALS) {
  test(`eval ${c.id} · ${c.screen} · "${c.message}"`, async () => {
    const { store, brief } = await storedRun({ live: c.id === 12 });
    const before = await store.getCounter(`searches_${DAY}`);
    const opts: AskOpts = { screen: c.screen, message: c.message, script: c.script, store, brief: c.screen === 'trip' || c.screen === 'home' ? brief : undefined, picked: { ...(c.picked || {}), ...(c.plan_key ? { plan_key: c.plan_key } : {}) }, changes: c.changes, page: c.page ? PAGES[c.page] : undefined, withRun: c.screen === 'plans' || c.screen === 'plan' };
    const { r, m } = c.before ? (await proposeThen(store, c.before, opts)).two : await ask(opts);
    const e = c.expect;
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.log.tools, e.tools, 'tools executed');
    assert.deepEqual(r.body.actions.map((a: any) => a.type), e.actions, 'actions');
    assert.equal(r.log.proposal, e.proposal, 'proposal');
    assert.deepEqual([...new Set(r.body.parts.map((p: any) => p.source))].sort(), [...e.sources].sort(), 'sources');
    assert.equal(r.log.dropped_parts, e.dropped, 'facts check');
    if (e.chips !== undefined) assert.equal(r.body.proposal.chips.length, e.chips, JSON.stringify(r.body.proposal));
    if (e.cites) assert.deepEqual(r.body.cites.map((x: any) => x.id), e.cites);
    if (e.no_figures) for (const p of r.body.parts) assert.doesNotMatch(p.text.replace(LEFT_OUT_TEXT, ''), /\$\s?\d|\d:\d\d/);
    if (e.tool_error) assert.ok(r.log.calls.some((x: any) => !x.ok), 'a tool answered with an error the model could relay');
    if (e.final_round_no_tools) assert.deepEqual(m.reqs.at(-1).tool_choice, { type: 'tool', name: 'reply' }); // READ-1: at the bound only the reply tool
    for (const s of e.snapshot_has || []) assert.ok(m.reqs[0].messages[0].content[0].text.includes(s), `snapshot has ${s}`);
    // The chat itself never searches: a search is an action the page runs, and only after a yes.
    assert.equal(await store.getCounter(`searches_${DAY}`), before, 'no search from the server');
    for (const call of m.calls) assert.equal(call.url, ANTHROPIC);
    if (!e.actions.includes('search')) assert.ok(!r.body.actions.some((a: any) => a.type === 'search'));
    // Replies are plain text: no chips, no follow-ups, no buttons.
    assert.deepEqual(Object.keys(r.body).sort(), ['actions', 'cites', 'parts', 'proposal', 'tools']);
  });
}


// ---- Guardrails -------------------------------------------------------------------------------

test('AC-C2: the facts check drops a part with a figure we never had and keeps the same figures when we had them', () => {
  const ev = buildEvidence({ price: 420, dep: '2027-10-04T14:05', layover_min: 70, rating10: 9.1, url: 'https://faresite.example/x' }, { weather: 'around 18 °C by day' });
  for (const t of ['$420 in all', 'It leaves at 14:05', 'It leaves at 2:05 pm', 'a 1 h 10 m connection', 'rated 9.1/10', 'about 18 °C', 'see faresite.example/x']) assert.deepEqual(unvouched(t, ev), [], t);
  for (const t of ['$421 in all', 'It leaves at 14:10', 'a 1 h 20 m connection', 'rated 9.3/10', 'about 21 °C', 'see www.tap.pt', 'call +351 21 000 0000']) assert.notDeepEqual(unvouched(t, ev), [], t);
  const out = checkParts([{ text: 'Plain words.', source: 'general' }, { text: 'It is $999.', source: 'our_data' }], ev);
  assert.deepEqual(out.parts.map((p) => p.text), ['Plain words.', LEFT_OUT_TEXT]);
  assert.equal(out.dropped, 1);
});

test('AC-C1: a question changes nothing: no search, no provider call, the run and its result unchanged', async () => {
  const { store } = await storedRun();
  const runBefore = JSON.stringify((await store.getRun(ID))!.brief);
  const searches = await store.getCounter(`searches_${DAY}`);
  const resBefore = (await store.getResult(ID))!.json;
  const { r, m } = await ask({ screen: 'plans', message: 'Is the JFK connection tight?', script: EVALS[0].script, store });
  assert.equal(r.status, 200);
  assert.equal(JSON.stringify((await store.getRun(ID))!.brief), runBefore);
  assert.equal((await store.getResult(ID))!.json, resBefore);
  assert.equal(await store.getCounter(`searches_${DAY}`), searches);
  assert.equal(m.calls.length, 2); // two model rounds, nothing else
});


test('G1: run_search starts only the previous reply\'s proposal, once, within 30 min and the searches left; a new request proposes again', async () => {
  const { store } = await storedRun();
  const propose = { message: 'Make it 5 nights', script: EVALS[21].before.script };
  const yes = [{ tools: [{ name: 'run_search', input: { proposal_id: '$pending' } }] }, { reply: { parts: [{ text: 'Searching again now.', source: 'our_data' }], cites: [] } }];
  // The yes: one search action, with the preview's own ops (code-made, G2).
  const ok = await proposeThen(store, propose, { screen: 'plans', message: 'yes', script: yes });
  assert.deepEqual(ok.one.r.body.proposal.chips, ['7 → 5 nights']);
  assert.deepEqual(ok.one.r.body.actions, []);
  const action = ok.two.r.body.actions[0];
  assert.equal(action.type, 'search');
  assert.deepEqual(action.ops, [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-09' } }]);
  // The same yes again: already used.
  const again = await ask({ screen: 'plans', message: 'yes', script: yes, store, last_proposal_id: ok.one.r.body.proposal.id });
  assert.deepEqual(again.r.body.actions, []);
  assert.match(JSON.stringify(again.m.reqs[1].messages.at(-1).content), /already ran/);
  // A proposal from an older reply (the tab sends only the previous reply's id).
  const older = await proposeThen(store, propose, { screen: 'plans', message: 'yes', script: yes, last_proposal_id: '' });
  assert.deepEqual(older.two.r.body.actions, []);
  // Too old.
  const late = await proposeThen(store, propose, { screen: 'plans', message: 'yes', script: yes, now: NOW + 31 * 60 * 1000 });
  assert.deepEqual(late.two.r.body.actions, []);
  // No searches left today.
  const s2 = (await storedRun()).store;
  await s2.increment(`searches_${DAY}`, 200);
  const none = await proposeThen(s2, propose, { screen: 'plans', message: 'yes', script: yes });
  assert.deepEqual(none.two.r.body.actions, []);
  assert.match(JSON.stringify(none.two.m.reqs[1].messages.at(-1).content), /search limit/);
});

test('free actions are code-made and apply at once: a filter, a swap, an undo; none on a miss', async () => {
  const f = await ask({ screen: 'plans', message: 'Cheaper hotel please', script: EVALS[3].script });
  assert.deepEqual(f.r.body.actions, [{ type: 'filter', what: 'Showing hotels by price', view: { flight_filters: [], hotel_filters: [], hotel_sort: 'price', max_total_usd: -1 } }]);
  const sw = await ask({ screen: 'plans', message: 'Use the second hotel instead', script: EVALS[20].script, picked: { flight_id: 'lis-ua', hotel_id: 'lis-miradouro' } });
  assert.deepEqual(sw.r.body.actions, [{ type: 'choose', what: 'Hotel: Casa Graça', kind: 'hotel', id: 'lis-casa-graca' }]);
  const bad = await ask({ screen: 'plans', message: 'Use that one', script: [{ tools: [{ name: 'choose_option', input: { kind: 'hotel', id: 'lis-nope' } }] }, { reply: { parts: [{ text: 'That one is not in these results.', source: 'missing' }], cites: [] } }] });
  assert.deepEqual(bad.r.body.actions, []);
  const none = await ask({ screen: 'plans', message: 'Undo', script: EVALS[15].script, changes: [] });
  assert.deepEqual(none.r.body.actions, []);
  assert.match(JSON.stringify(none.m.reqs[1].messages.at(-1).content), /nothing to undo/);
});

test('propose_brief_change covers every brief field: dates, nights, people and ages, cities, nights per city, budget, cabin, wishes, walk, area, class, thresholds', async () => {
  const { brief } = await storedRun();
  const places = data.places;
  const r: any = briefOps(brief, {
    nights: -1, start: '2027-10-05', end: '', adults: 3, children_ages: [9], children_mode: 'add', origin_city: 'Boston', destination_city: '', city_nights: [], cabin: 'premium_economy', budget_usd: 5000, area: 'Alfama',
    toggles: [{ name: 'nonstop_only', state: 'if_possible', time: '', walk_min: -1 }, { name: 'depart_after', state: 'on', time: '10:00', walk_min: -1 }, { name: 'walkable', state: 'on', time: '', walk_min: 10 }, { name: 'free_cancellation_only', state: 'on', time: '', walk_min: -1 }],
    hotel_min_stars: 4, prefs: [{ key: 'max_layover_min', value: 240 }, { key: 'min_review', value: 8.5 }],
  }, places, data.config);
  assert.ok(!r.error, r.error);
  const b = r.brief;
  assert.deepEqual([b.dates.start, b.dates.end, b.dates.nights], ['2027-10-05', '2027-10-12', 7]);
  assert.deepEqual([b.travelers.adults, b.travelers.children], [3, [9]]);
  assert.equal(b.origin.value, 'boston');
  assert.equal(b.cabin.value, 'premium_economy');
  assert.equal(b.budget.amount, 5000);
  assert.equal(b.prefs.area.name, 'Alfama');
  assert.deepEqual([b.toggles.nonstop_only.on, b.toggles.nonstop_only.strength], [true, 'soft']);
  assert.deepEqual([b.toggles.depart_after.on, b.toggles.depart_after.value], [true, '10:00']);
  assert.deepEqual([b.toggles.walkable.on, b.toggles.walkable.max_walk_min], [true, 10]);
  assert.equal(b.toggles.free_cancellation_only.on, true);
  assert.deepEqual([b.toggles.hotel_class.on, b.toggles.hotel_class.min_stars], [true, 4]);
  assert.deepEqual([b.prefs.max_layover_min.value, b.prefs.min_review.value], [240, 8.5]);
  assert.equal(r.chips.length, 13, r.chips.join(' | '));
  // The ops replay to the same brief (the page applies them with the same setBriefField).
  const { setBriefField } = await import('../../src/intake/parse.js');
  const replay = r.ops.reduce((x: any, o: any) => setBriefField(x, o.field, o.value, places), brief);
  assert.deepEqual(replay, b);
  // A 2-city trip's nights per city, and back to one city.
  const { parseTrip } = await import('../../src/intake/parse.js');
  let two = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, '2026-11-16', { multiCity: true });
  two = setBriefField(two, 'city_nights', [4, 3], places);
  const split: any = briefOps(two, { city_nights: [3, 4] }, places, data.config);
  assert.deepEqual(split.brief.cities.map((c: any) => c.nights), [3, 4]);
  assert.deepEqual(split.chips, ['Nights in Lisbon and Porto: 4 + 3 → 3 + 4']);
  const one: any = briefOps(two, { destination_city: 'Porto' }, places, data.config);
  assert.equal(one.brief.cities, undefined);
  // Off, and errors in plain words.
  assert.equal((briefOps(brief, { area: 'Atlantis' }, places, data.config) as any).error.includes('Atlantis'), true);
  assert.match((briefOps(brief, { adults: 7 }, places, data.config) as any).error, /Up to 6/);
});

test('AC-C1: on Check your trip a change applies at once (free), with no proposal and no search', async () => {
  const { store, brief } = await storedRun();
  const { r } = await ask({ screen: 'trip', message: 'Actually 3 adults', script: [{ tools: [{ name: 'propose_brief_change', input: { adults: 3 } }] }, { reply: { parts: [{ text: 'The trip is now for 3 adults.', source: 'our_data' }], cites: [] } }], store, brief, withRun: false });
  assert.equal(r.body.proposal, null);
  assert.deepEqual(r.body.actions, [{ type: 'brief', what: '2 adults → 3 adults', ops: [{ field: 'travelers', value: { adults: 3, children: [] } }] }]);
});

test('AC-C7: get_hotel reaches the listing with 1 LiteAPI call on a miss and none on a hit; a made-up time is dropped', async () => {
  const { store } = await storedRun({ liteapiStay: 'lis-miradouro' });
  const lite = { match: (u: string) => u.startsWith('https://api.liteapi.travel/v3.0/data/hotel?'), respond: () => ({ body: recorded('liteapi-data-hotel-lp1.json') }) };
  const script = [
    { tools: [{ name: 'get_hotel', input: { id: 'lis-miradouro' } }] },
    { reply: { parts: [{ text: 'Check-in starts at 9:45 pm.', source: 'listing' }], cites: [], proposal_id: '', follow_ups: [] } },
  ];
  const first = await ask({ screen: 'plan', message: 'What time is check-in?', script, store, extra: [lite] });
  assert.equal(first.m.calls.filter((c) => c.url.startsWith('https://api.liteapi.travel')).length, 1);
  assert.equal(first.r.log.dropped_parts, 1);
  assert.equal(first.r.body.parts[0].text, LEFT_OUT_TEXT);
  const second = await ask({ screen: 'plan', message: 'And check-out?', script, store, extra: [lite] });
  assert.equal(second.m.calls.filter((c) => c.url.startsWith('https://api.liteapi.travel')).length, 0, 'cache hit');
});

test('AC-C8: the kill switch, 40 messages a day and the $ caps refuse with no Anthropic call', async () => {
  const paused = await ask({ screen: 'home', message: 'hi', script: EVALS[14].script, env: { ITINERA_SEARCH_ENABLED: 'false' } });
  assert.deepEqual([paused.r.status, paused.r.body.reason, paused.m.calls.length], [503, 'paused', 0]);

  const { store } = await storedRun();
  const one = await ask({ screen: 'home', message: 'hi', script: EVALS[14].script, env: { ITINERA_ASK_PER_DAY: '1' }, store });
  assert.equal(one.r.status, 200);
  const two = await ask({ screen: 'home', message: 'hi again', script: EVALS[14].script, env: { ITINERA_ASK_PER_DAY: '1' }, store });
  assert.deepEqual([two.r.status, two.r.body.reason, two.m.calls.length], [429, 'ask_limit', 0]);

  const capped = await ask({ screen: 'home', message: 'hi', script: EVALS[14].script, env: { ITINERA_LLM_USD_PER_DAY: '0.0001' } });
  assert.deepEqual([capped.r.status, capped.r.body.reason, capped.m.calls.length], [429, 'llm_cap', 0]);
  assert.equal(await capped.store.getCounter(`ask_${DAY}`), 0, 'a refused message is not counted');
  assert.equal(await capped.budget.usage().then((u) => u.llm_usd_today), 0);
});

test('AC-C8: the default limit is 40 messages a day', async () => {
  const { store } = await storedRun();
  await store.increment(`ask_${DAY}`, 39);
  assert.equal((await ask({ screen: 'home', message: 'hi', script: EVALS[14].script, store })).r.status, 200);
  assert.equal((await ask({ screen: 'home', message: 'hi', script: EVALS[14].script, store })).r.body.reason, 'ask_limit');
});

test('AC-C9: the loop stops at 4 rounds and still answers (the last round may not call tools)', async () => {
  const loop = { tools: [{ name: 'explain_plan', input: { key: 'cheapest' } }] };
  const final = { reply: { parts: [{ text: 'It passes every check.', source: 'our_data' }], cites: [], proposal_id: '', follow_ups: [] } };
  const { r, m } = await ask({ screen: 'plans', message: 'Why?', script: [loop, loop, loop, final] });
  assert.equal(r.status, 200);
  assert.equal(m.reqs.length, 4);
  assert.deepEqual(m.reqs.map((q) => q.tool_choice.type), ['any', 'any', 'any', 'tool']); // READ-1: a tool every round; at the bound only reply
  assert.equal(m.reqs[3].tool_choice.name, 'reply');
  assert.equal(r.log.tools.length, 3);
  // A model that still calls a tool when it may not: the error copy, no 5th round.
  const stuck = await ask({ screen: 'plans', message: 'Why?', script: [loop] });
  assert.deepEqual([stuck.r.status, stuck.r.body.reason, stuck.m.reqs.length], [502, 'llm', 4]);
});

test('AC-C9: a 5xx is retried once, a 429 never; invalid output and a timeout show the error copy', async () => {
  const fivexx = await ask({ screen: 'home', message: 'hi', script: [{ status: 503 }, { status: 503 }] });
  assert.deepEqual([fivexx.r.status, fivexx.r.body.reason, fivexx.m.calls.length], [502, 'llm', 2]);
  const retried = await ask({ screen: 'home', message: 'hi', script: [{ status: 500 }, EVALS[14].script[0]] });
  assert.deepEqual([retried.r.status, retried.m.calls.length], [200, 2]);
  const limited = await ask({ screen: 'home', message: 'hi', script: [{ status: 429 }, EVALS[14].script[0]] });
  assert.deepEqual([limited.r.status, limited.m.calls.length], [502, 1]);
  const bad = await ask({ screen: 'home', message: 'hi', script: [{ raw: 'not json' }] });
  assert.deepEqual([bad.r.status, bad.r.log.reason], [502, 'invalid_output']);
  const slow = await ask({ screen: 'home', message: 'hi', script: [{ wait: 1300, ...EVALS[14].script[0] }], roundMs: 1000 });
  assert.equal(slow.r.status, 502);
  assert.equal(slow.r.log.reason, 'timeout');
  assert.equal(await slow.budget.usage().then((u) => u.llm_usd_today), 0, 'failed rounds are not billed');
});

test('G1: an unknown tool ("book_flight") is refused with a reason; no search, booking or provider call can happen', async () => {
  const { store } = await storedRun();
  const searches = await store.getCounter(`searches_${DAY}`);
  const { r, m } = await ask({ screen: 'plans', message: 'Book the TAP flight', script: EVALS[16].script, store });
  assert.equal(r.status, 200);
  assert.ok(r.log.calls.some((c) => c.name === 'book_flight' && !c.ok));
  assert.match(JSON.stringify(m.reqs[1].messages.at(-1).content), /can.t book or hold/);
  assert.equal(await store.getCounter(`searches_${DAY}`), searches);
});

// ---- Cost, snapshot size, run log, schemas (AC-C10, AC-C13) -----------------------------------

test('AC-C10: each round reserves through the cost guard and settles to usage; the run log has rounds, tools and usd', async () => {
  const { r, budget, store } = await ask({ screen: 'plans', message: 'Is the JFK connection tight?', script: EVALS[0].script });
  const spent = (await budget.usage()).llm_usd_today;
  assert.ok(spent > 0 && Math.abs(spent - r.log.usd) < 2e-6, `${spent} vs ${r.log.usd}`);
  const step = (await store.getRun(ID))!.steps.find((s) => s.step === 'ask')!;
  assert.equal(step.calls, 2);
  assert.deepEqual((step.details as any).tools, ['get_flight']);
  assert.equal((step.details as any).proposal, 'none');
  assert.ok(step.usd! > 0);
  // Cost per message on Haiku 5.5 ($0.10 / $0.50 per M) from these stubbed usages: well under the spec's $0.004 worst case.
  assert.ok(r.log.usd < 0.0025, `typical message $${r.log.usd}`);
});


test('AC-C10: the whole page goes in: every plan, every listed id with our facts once, the lines, what is in view; same inputs, same text', async () => {
  const { brief, result } = await storedRun();
  const page = cleanPage(PAGES.plans_hotels)!;
  const make = () => askSnapshot({ screen: 'plans', today: '2026-11-16', searchesLeft: 99, brief, result, places: data.places, picked: { flight_id: 'lis-ua', hotel_id: 'lis-miradouro' }, subject: null, changes: [], turns: [], runId: ID, page });
  const snap: any = make();
  assert.equal(JSON.stringify(make()), JSON.stringify(snap));
  assert.deepEqual(snap.plans.map((p: any) => p.key), ['cheapest', 'fastest', 'best_located']);
  for (const id of ['lis-ua', 'lis-ac', 'lis-dl']) assert.ok(snap.facts.flights[id], id);
  for (const id of ['lis-miradouro', 'lis-casa-graca', 'lis-ribeira-flats', 'lis-pensao-rossio', 'lis-rua-nova']) assert.ok(snap.facts.hotels[id], id);
  assert.deepEqual(snap.in_view, { section: 'All hotels', ids: ['lis-pensao-rossio'] });
  assert.ok(snap.page.find((s: any) => s.title === 'Compare flights').lines.includes('Delta: $312 more than United'));
  assert.equal(JSON.stringify(snap).split('"lis-casa-graca":{').length, 2, 'facts once per id');
  assert.doesNotMatch(JSON.stringify(snap), /search_url|item_url|retrieved_at|"raw"|<[a-z]/); // no provider payloads, no HTML
  // Without a page digest (an older tab), the plans' items and the best of the rest.
  const bare: any = askSnapshot({ screen: 'plans', today: '2026-11-16', searchesLeft: 99, brief, result, places: data.places, picked: {}, subject: null, changes: [], turns: [], runId: ID });
  assert.ok(Object.keys(bare.facts.flights).length <= 4 && Object.keys(bare.facts.hotels).length <= 8);
});

test('AC-C10: a huge page is trimmed to the cap, least relevant first: what is in view stays whole', async () => {
  const { brief, result } = await storedRun();
  const hotels = [...Object.values<any>(result.stays_by_window)[0]];
  const big = { sections: [
    ...Array.from({ length: 30 }, (_, i) => ({ title: `Section ${i}`, items: hotels.map((s) => ({ kind: 'hotel', id: s.id, text: `${s.name} `.repeat(8) })), lines: Array.from({ length: 50 }, (__, j) => `Line ${i}.${j} ${'words '.repeat(20)}`) })),
    { title: 'Your hotel', in_view: true, items: hotels.map((s) => ({ kind: 'hotel', id: s.id, text: s.name, in_view: true })), lines: ['In view line'] },
  ], in_view: { section: 'Your hotel', ids: hotels.map((s) => s.id) } };
  const snap: any = askSnapshot({ screen: 'plans', today: '2026-11-16', searchesLeft: 99, brief, result, places: data.places, picked: {}, subject: null, changes: [], turns: [], runId: ID, page: cleanPage(big) });
  assert.ok(estTokens(snap) <= SNAP_CAP_TOKENS, `${estTokens(snap)} tokens`);
  const inView = snap.page.find((s: any) => s.title === 'Your hotel');
  assert.equal(inView.items.length, hotels.length);
  assert.ok(inView.items.every((i: any) => i.text));
  assert.deepEqual(inView.lines, ['In view line']);
  assert.ok(snap.page.some((s: any) => s.items_more || s.lines_more), 'trimmed lists say how many more');
  for (const id of hotels.map((s) => s.id)) assert.ok(snap.facts.hotels[id]);
});

test('AC-C13: the tool schemas and the reply template have no unions, every field required, and stay small', () => {
  let props = 0; let unions = 0; let optional = 0;
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (Array.isArray(n.anyOf) || Array.isArray(n.oneOf) || Array.isArray(n.type)) unions += 1;
    if (n.properties) {
      props += Object.keys(n.properties).length;
      const req = new Set(n.required || []);
      optional += Object.keys(n.properties).filter((k) => !req.has(k)).length;
      assert.equal(n.additionalProperties, false);
    }
    for (const v of Object.values(n)) walk(v);
  };
  const tools = askTools();
  assert.deepEqual(tools.map((t) => t.name), ['get_flight', 'get_hotel', 'city_guide', 'explain_plan', 'compare', 'filter_current_results', 'choose_option', 'undo_last_change', 'propose_brief_change', 'run_search']);
  for (const t of tools) { assert.equal(t.strict, true); assert.ok(t.description.length > 40); walk(t.input_schema); }
  walk(askReplySchema());
  assert.deepEqual(Object.keys(askReplySchema().properties), ['parts', 'cites', 'change_said']);
  assert.equal(unions, 0);
  assert.equal(optional, 0);
  assert.ok(props <= 50, `${props} properties`);
  // The cached prefix (system + tools) is frozen: no date, id or number that changes per message.
  const a = JSON.stringify(buildAskRequest('claude-haiku-5-5', [], false).tools) + askSystemPrompt();
  assert.doesNotMatch(a, /20\d\d-\d\d-\d\d/);
  assert.ok(estTokens({ system: askSystemPrompt(), tools }) < 4000, `${estTokens({ system: askSystemPrompt(), tools })}`);
  assert.doesNotMatch(askSystemPrompt(), /!/);
});

test('cost: the round price counts cache reads at 0.1× and writes at 1.25×; the worst case fits the $2/day cap at 40 messages', () => {
  const s = liveSettings();
  assert.equal(askRoundUsd({ input_tokens: 1_000_000, output_tokens: 0 }, s), 0.1);
  assert.ok(Math.abs(askRoundUsd({ input_tokens: 0, cache_read_input_tokens: 1_000_000, output_tokens: 0 }, s) - 0.01) < 1e-12);
  assert.ok(Math.abs(askRoundUsd({ input_tokens: 0, cache_creation_input_tokens: 1_000_000, output_tokens: 0 }, s) - 0.125) < 1e-12);
  // Worst message: 4 rounds at the snapshot cap plus the prefix and tool results, uncached, and the full 1,200 output each.
  const worst = 4 * askRoundUsd({ input_tokens: SNAP_CAP_TOKENS + 4000 + 4000, output_tokens: ASK_MAX_TOKENS }, s);
  assert.ok(worst < 0.01, `$${worst}`);
  assert.ok(40 * worst < s.limits.llmUsdPerDay * 0.25);
});

test('the reply template is checked in code: sizes, sources and types', () => {
  assert.equal(readReply('nope'), null);
  assert.equal(readReply(JSON.stringify({ parts: [] })), null);
  const r = readReply(JSON.stringify({ parts: [{ text: 'a', source: 'our_data' }, { text: 'b', source: 'made_up' }, { text: 'c', source: 'general' }, { text: 'd', source: 'general' }, { text: 'e', source: 'general' }], cites: [{ kind: 'flight', id: 'x' }, { kind: 'boat', id: 'y' }], follow_ups: ['1'] }))!;
  assert.deepEqual(r.parts.map((p) => p.text), ['a', 'c', 'd']);
  assert.deepEqual(r.cites, [{ kind: 'flight', id: 'x' }]);
  assert.deepEqual(Object.keys(r), ['parts', 'cites', 'change_said']);
  assert.equal(r.change_said, 'none', 'not given reads as none');
  assert.equal(readReply(JSON.stringify({ parts: [{ text: 'a', source: 'our_data' }], cites: [], change_said: 'undo' }))!.change_said, 'undo');
  assert.equal(readReply(JSON.stringify({ parts: [{ text: 'a', source: 'our_data' }], cites: [], change_said: 'booked' }))!.change_said, 'none');
});


test('bad requests are refused before any call', async () => {
  for (const body of [{ screen: 'search', message: 'x' }, { screen: 'plans', message: '' }, { screen: 'plans', message: 'x'.repeat(601) }]) {
    const settings = liveSettings();
    const { budget, store } = budgetFor(settings);
    const f = fakeFetch([never]);
    const r = await askItinera(body, { settings, budget, store, fetch: f.fn as any, sources: { sample: false }, data, now: () => NOW });
    assert.equal(r.status, 400);
    assert.equal(f.calls.length, 0);
  }
});


// ---- G2b: a change is said only when a tool made it (live 2026-11-21: "Undo that" → "Undoing…", no tool) ----

const SWAP = { when: '2026-11-21T10:29:26.003Z', what: 'Hotel: Casa Graça', kind: 'swap', run_id: ID, from_run: '' };
const said = (text: string, change_said: string) => ({ reply: { parts: [{ text, source: 'our_data' }], cites: [], change_said } });

test('G2b: changeBacked compares what the reply says with what the tools did', () => {
  assert.equal(changeBacked('none', [], false), true);
  assert.equal(changeBacked('undo', [], false), false);
  assert.equal(changeBacked('undo', [{ type: 'undo' }], false), true);
  assert.equal(changeBacked('choose', [{ type: 'filter' }], false), false);
  assert.equal(changeBacked('trip', [], true), true, 'a proposal is the trip change said');
  assert.equal(changeBacked('trip', [{ type: 'brief' }], false), true);
});

test('eval: "use the second hotel instead" → "undo that": the swap, then the undo of that swap (the original hotel comes back)', async () => {
  const { store } = await storedRun();
  const sw = await ask({ screen: 'plans', message: 'Use the second hotel instead', script: EVALS[20].script, picked: { flight_id: 'lis-ua', hotel_id: 'lis-miradouro' }, store });
  assert.deepEqual(sw.r.body.actions, [{ type: 'choose', what: 'Hotel: Casa Graça', kind: 'hotel', id: 'lis-casa-graca' }]);
  // The tab keeps the swap on its stack and sends it with the next message.
  const un = await ask({ screen: 'plans', message: 'Undo that', store, picked: { flight_id: 'lis-ua', hotel_id: 'lis-casa-graca' }, changes: [SWAP], script: [
    said('Undoing the last change, the swap to Casa Graça.', 'undo'), // what Haiku did live: no tool
    { tools: [{ name: 'undo_last_change', input: {} }] },
    said('Done: the hotel is back to the one before.', 'undo'),
  ] });
  assert.equal(un.r.status, 200);
  assert.deepEqual(un.r.body.actions, [{ type: 'undo', what: 'Undid: Hotel: Casa Graça' }]);
  assert.deepEqual(un.r.log.tools, ['undo_last_change']);
  assert.equal(un.r.log.unbacked, 1, 'one nudge');
  assert.match(JSON.stringify(un.m.reqs[1].messages.at(-1).content), /no tool made it/);
  assert.equal(un.r.body.parts[0].text, 'Done: the hotel is back to the one before.');
});

test('G2b: a reply that keeps saying it changed something with no tool gets the honest line, and the page gets no action', async () => {
  const { r, m } = await ask({ screen: 'plans', message: 'Use Casa Graça', changes: [], script: [said('I switched the hotel to Casa Graça.', 'choose')] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions, []);
  assert.deepEqual(r.body.parts, [{ text: NOT_CHANGED_TEXT, source: 'our_data' }]);
  assert.equal(r.log.unbacked, 3);
  assert.equal(m.reqs.length, 3, 'two nudges, then no more rounds spent');
  // An answer that changes nothing is left alone (one round).
  const q = await ask({ screen: 'plans', message: 'Is it walkable?', script: [said('Yes, about 6 minutes on foot.', 'none')] });
  assert.equal(q.m.reqs.length, 1);
  assert.equal(q.r.log.unbacked, undefined);
});

test('2-city: "only nonstop" filters every leg (free); nothing changes when a leg has no nonstop, and the counts say which', async () => {
  const { parseTrip, setBriefField, multiCityDates } = await import('../../src/intake/parse.js');
  const { runMultiCuration, multiLegs, cityBrief } = await import('../../src/curation/multi.js');
  const { searchSampleOneWay, sampleCityStays } = await import('../../src/search/sample-adapter.js');
  const { filterFlights } = await import('../../src/curation/rank.js');
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, '2026-11-16', { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l: any) => ({ ...l, raws: searchSampleOneWay(b, l, data.offers, data.airports, NOW) }));
  const result: any = runMultiCuration({ brief: b, config: data.config, airports: data.airports, places: data.places, now: NOW, dates, legs, cityStays: (city: string, w: any) => sampleCityStays(cityBrief(b, city, data.places), city, w, data.offers, NOW), maxWindows: 2 });
  const settings = liveSettings();
  const store = new MemoryStore();
  const ctx = (res: any): any => ({ screen: 'plans', runId: ID, result: res, brief: b, picked: {}, sample: true, data, settings, budget: budgetFor(settings, store).budget, store, fetch: never, sources: {}, searchesLeft: 9, lastProposalId: '', changes: [], actions: [], proposal: null, log: [] });
  // Give every leg one nonstop (the sample has connections only), then ask.
  const withNonstop = JSON.parse(JSON.stringify(result));
  for (const l of withNonstop.legs) { const f = l.flights[0]; f.stops_max = 0; for (const d of f.directions) { d.stops = 0; d.layovers = []; } }
  const counts = withNonstop.legs.map((l: any) => filterFlights(l.flights.filter((f: any) => Number.isFinite(f.total)), ['nonstop']).length);
  assert.ok(counts.every((n: number) => n > 0), `sample made nonstop: ${counts}`);
  const c1 = ctx(withNonstop);
  const out: any = await runTool('filter_current_results', { flight_filters: ['nonstop'], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 }, c1);
  assert.equal(out.is_error, undefined);
  assert.equal(out.content.applied, true);
  assert.equal(out.content.legs.length, withNonstop.legs.length);
  assert.deepEqual(out.content.legs.map((l: any) => l.flights_matching), counts);
  assert.match(out.content.legs[0].leg, /Seattle → Lisbon/);
  assert.deepEqual(c1.actions, [{ type: 'filter', what: 'Showing nonstop only on every leg and city', view: { flight_filters: ['nonstop'], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 } }]);
  // One leg with no nonstop: the page stays as it is.
  const oneMissing = JSON.parse(JSON.stringify(withNonstop));
  for (const f of oneMissing.legs[1].flights) { f.stops_max = 1; for (const d of f.directions) d.stops = 1; }
  const c2 = ctx(oneMissing);
  const miss: any = await runTool('filter_current_results', { flight_filters: ['nonstop'], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 }, c2);
  assert.equal(miss.content.applied, false);
  assert.equal(miss.content.legs[1].flights_matching, 0);
  assert.deepEqual(c2.actions, []);
  // Hotels on a 2-city trip: every city's list.
  const c3 = ctx(result);
  const h: any = await runTool('filter_current_results', { flight_filters: [], hotel_filters: [], hotel_sort: 'rating', max_total_usd: -1 }, c3);
  assert.equal(h.content.cities.length, result.cities.length);
  assert.equal(c3.actions[0].view.hotel_sort, 'rating');
});
