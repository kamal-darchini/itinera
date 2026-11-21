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
import { askItinera, askRoundUsd, buildAskRequest, readReply, ASK_MAX_TOKENS } from '../../lib/ask/loop.ts';
import { askTools, askReplySchema, askSystemPrompt } from '../../lib/ask/schema.ts';
import { askSnapshot, estTokens, shownItems } from '../../lib/ask/snapshot.ts';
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
  propose_brief_change: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', cabin: 'unchanged', budget_usd: -1, area: '' },
};
const usage = (req: any) => {
  // As the API would bill it: the system prompt + tools are the cached prefix, the rest is new.
  const prefix = estTokens({ system: req.system, tools: req.tools });
  return { input_tokens: Math.max(0, estTokens(req) - prefix), cache_read_input_tokens: prefix, cache_creation_input_tokens: 0, output_tokens: 250 };
};
const textReply = (reply: any, req: any) => ({ body: { content: [{ type: 'text', text: typeof reply === 'string' ? reply : JSON.stringify(reply) }], stop_reason: 'end_turn', usage: usage(req) } });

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
        return { body: { content: step.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: { ...(schemaDefaults[t.name] || {}), ...t.input } })), stop_reason: 'tool_use', usage: usage(req) } };
      }
      const r = { ...step.reply };
      if (r.proposal_id === '$from_tool') {
        // The id the last tool result in this conversation returned ("" when none did).
        let id = '';
        for (const m of req.messages) for (const b of Array.isArray(m.content) ? m.content : []) if (b.type === 'tool_result') { try { id = JSON.parse(b.content).proposal_id || id; } catch { /* not JSON */ } }
        r.proposal_id = id;
      }
      return textReply(r, req);
    } },
  ]);
  return { fn: f.fn, calls: f.calls, reqs };
}

async function ask(o: { screen: string; message: string; script: any[]; env?: Record<string, string>; store?: MemoryStore; brief?: any; picked?: any; changes?: any[]; extra?: any[]; roundMs?: number; withRun?: boolean }) {
  const settings = liveSettings(o.env || {});
  const store = o.store || (await storedRun()).store;
  const { budget } = budgetFor(settings, store);
  const m = scriptedModel(o.script, o.extra);
  const withRun = o.withRun ?? (o.screen === 'plans' || o.screen === 'plan');
  const r = await askItinera({ screen: o.screen, message: o.message, run_id: withRun ? ID : undefined, brief: o.brief, picked: o.picked, changes: o.changes, today: '2026-11-16' },
    { settings, budget, store, fetch: m.fn as any, sources: { sample: false }, data, env: o.env || {}, now: () => NOW, roundMs: o.roundMs });
  return { r, m, store, budget };
}

// ---- The 20 evals (AC-C14) -------------------------------------------------------------------

for (const c of EVALS) {
  test(`eval ${c.id} · ${c.screen} · "${c.message}"`, async () => {
    const { store, brief } = await storedRun({ live: c.id === 12 });
    const before = await store.getCounter(`searches_${DAY}`);
    const { r, m } = await ask({ screen: c.screen, message: c.message, script: c.script, store, brief: c.screen === 'trip' || c.screen === 'home' ? brief : undefined, picked: c.plan_key ? { plan_key: c.plan_key } : undefined, changes: c.changes, withRun: c.screen === 'plans' || c.screen === 'plan' });
    const e = c.expect;
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.log.tools, e.tools, 'tools executed');
    assert.equal(r.log.proposal, e.proposal, 'proposal');
    assert.deepEqual([...new Set(r.body.parts.map((p: any) => p.source))].sort(), [...e.sources].sort(), 'sources');
    assert.equal(r.log.dropped_parts, e.dropped, 'facts check');
    if (e.chips !== undefined) assert.equal(r.body.proposal.chips.length, e.chips, JSON.stringify(r.body.proposal));
    if (e.cites) assert.deepEqual(r.body.cites.map((x: any) => x.id), e.cites);
    if (e.cite_link) assert.ok(r.body.cites.some((x: any) => x.url && x.source), 'a "View on" link for the cited offer');
    if (e.follow_ups !== undefined) assert.equal(r.body.follow_ups.length, e.follow_ups);
    if (e.dropped_proposal) assert.equal(r.log.dropped_proposal, true);
    if (e.says) assert.ok(r.body.parts.some((p: any) => p.text.includes(e.says)));
    if (e.no_figures) for (const p of r.body.parts) assert.doesNotMatch(p.text.replace(LEFT_OUT_TEXT, ''), /\$\s?\d|\d:\d\d/);
    if (e.tool_error) assert.ok(r.log.calls.some((x: any) => !x.ok), 'a tool answered with an error the model could relay');
    if (e.final_round_no_tools) assert.deepEqual(m.reqs.at(-1).tool_choice, { type: 'none' });
    // G1: no tool searched, nothing but the model was called (a city guide miss is one Haiku call, through the guard).
    assert.equal(await store.getCounter(`searches_${DAY}`), before, 'no search');
    for (const call of m.calls) assert.equal(call.url, ANTHROPIC);
    // Every cite chip is code-built from the stored offer.
    for (const x of r.body.cites) assert.ok(x.text && !/undefined|NaN/.test(x.text));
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

test('AC-C6 (G2): a proposal_id no tool made shows no card; a real one carries the code-made chips, not the model\'s words', async () => {
  const fake = await ask({ screen: 'plans', message: 'Make it cheaper', script: EVALS[18].script });
  assert.equal(fake.r.body.proposal, null);
  const real = await ask({ screen: 'plans', message: 'Make it 5 nights and add my son, 9', script: EVALS[4].script });
  assert.deepEqual(real.r.body.proposal.chips, ['7 → 5 nights', '2 adults → 2 adults, 1 child (9)']);
  assert.equal(real.r.body.proposal.cost, 'paid');
  assert.deepEqual(real.r.body.proposal.ops.map((o: any) => o.field), ['dates', 'travelers']);
  assert.equal(real.r.body.proposal.searches_left, 99); // the fixture's own search used one
});

test('AC-C4: a free filter proposal is code-made from the pool already found, with no provider call', async () => {
  const { r, m } = await ask({ screen: 'plans', message: 'Cheaper hotel please', script: EVALS[3].script });
  assert.equal(r.body.proposal.kind, 'filter');
  assert.equal(r.body.proposal.cost, 'free');
  assert.deepEqual(r.body.proposal.view.hotel_sort, 'price');
  assert.deepEqual(r.body.proposal.chips, ['Hotels by price']);
  for (const c of m.calls) assert.equal(c.url, ANTHROPIC);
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
  assert.deepEqual(m.reqs.map((q) => q.tool_choice.type), ['auto', 'auto', 'auto', 'none']);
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

test('G1: an unknown tool ("search") is refused with a reason; no search, booking or provider call can happen', async () => {
  const { store } = await storedRun();
  const searches = await store.getCounter(`searches_${DAY}`);
  const { r, m } = await ask({ screen: 'plans', message: 'Book the TAP flight', script: EVALS[16].script, store });
  assert.equal(r.status, 200);
  assert.ok(r.log.calls.some((c) => c.name === 'search_flights' && !c.ok));
  assert.match(JSON.stringify(m.reqs[1].messages.at(-1).content), /can't search, book or hold/);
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

test('AC-C10: the snapshot of the largest fixture is ≤ 3,000 tokens and the same inputs give the same text', async () => {
  const { brief, result } = await storedRun();
  const make = () => askSnapshot({ screen: 'plans', today: '2026-11-16', searchesLeft: 99, brief, result, places: data.places, picked: { flight_id: 'lis-dl', hotel_id: 'lis-pensao-rossio', plan_key: 'cheapest' }, subject: null, changes: [{ when: 'x', what: 'nights 7 → 6', run_id: '' }], turns: Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'itinera' as const : 'traveler' as const, text: 'x'.repeat(600) })), runId: ID });
  const snap = make();
  assert.ok(estTokens(snap) <= 3000, `${estTokens(snap)} tokens`);
  assert.equal(JSON.stringify(make()), JSON.stringify(snap));
  const shown = shownItems(result, {});
  assert.ok(shown.flights.length <= 4 && shown.hotels.length <= 8 && shown.plans.length <= 3);
  assert.deepEqual(shown.plans.map((p: any) => p.key), ['cheapest', 'fastest', 'best_located']);
  assert.doesNotMatch(JSON.stringify(snap), /search_url|item_url|retrieved_at|"raw"/); // no provider payloads
});

test('AC-C13: the 7 tool schemas and the reply template have no unions, every field required, and stay small', () => {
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
  assert.deepEqual(tools.map((t) => t.name), ['get_flight', 'get_hotel', 'city_guide', 'explain_plan', 'compare', 'filter_current_results', 'propose_brief_change']);
  for (const t of tools) { assert.equal(t.strict, true); assert.ok(t.description.length > 40); walk(t.input_schema); }
  walk(askReplySchema());
  assert.equal(unions, 0);
  assert.equal(optional, 0);
  assert.ok(props <= 40, `${props} properties`);
  // The cached prefix (system + tools) is frozen: no date, id or number that changes per message.
  const a = JSON.stringify(buildAskRequest('claude-haiku-5-5', [], false).tools) + askSystemPrompt();
  assert.doesNotMatch(a, /20\d\d-\d\d-\d\d/);
  assert.ok(estTokens({ system: askSystemPrompt(), tools }) < 2600);
  assert.doesNotMatch(askSystemPrompt(), /!/);
});

test('cost: the round price counts cache reads at 0.1× and writes at 1.25×; the worst case fits the $2/day cap at 40 messages', () => {
  const s = liveSettings();
  assert.equal(askRoundUsd({ input_tokens: 1_000_000, output_tokens: 0 }, s), 0.1);
  assert.ok(Math.abs(askRoundUsd({ input_tokens: 0, cache_read_input_tokens: 1_000_000, output_tokens: 0 }, s) - 0.01) < 1e-12);
  assert.ok(Math.abs(askRoundUsd({ input_tokens: 0, cache_creation_input_tokens: 1_000_000, output_tokens: 0 }, s) - 0.125) < 1e-12);
  // Worst message: 4 rounds of ~7,000 input tokens (uncached) and the full 1,200 output each.
  const worst = 4 * askRoundUsd({ input_tokens: 7000, output_tokens: ASK_MAX_TOKENS }, s);
  assert.ok(worst < 0.006, `$${worst}`);
  assert.ok(40 * worst < s.limits.llmUsdPerDay * 0.2);
});

test('the reply template is checked in code: sizes, sources and types', () => {
  assert.equal(readReply('nope'), null);
  assert.equal(readReply(JSON.stringify({ parts: [] })), null);
  const r = readReply(JSON.stringify({ parts: [{ text: 'a', source: 'our_data' }, { text: 'b', source: 'made_up' }, { text: 'c', source: 'general' }, { text: 'd', source: 'general' }, { text: 'e', source: 'general' }], cites: [{ kind: 'flight', id: 'x' }, { kind: 'boat', id: 'y' }], proposal_id: 3, follow_ups: ['1', '2', '3', '4'] }))!;
  assert.deepEqual(r.parts.map((p) => p.text), ['a', 'c', 'd']);
  assert.deepEqual(r.cites, [{ kind: 'flight', id: 'x' }]);
  assert.equal(r.proposal_id, '');
  assert.equal(r.follow_ups.length, 3);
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
