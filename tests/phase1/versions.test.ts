// Compare plans, phase 1 (decision #97, docs/specs/compare-plans.md): the server's side of versions.
//   - the chat's `versions` tool: a proposal before any search (AC-V1, V3), refused in words past the limits
//     (AC-V4), the yes runs exactly the named versions (G1), free board / close / choose / remove, the nearby
//     dates' yes adds a version (AC-V13), and the phrasings evals with a scripted model (AC-V15);
//   - the limits on POST /api/search (≤ 4 a trip, ≤ 2 at once, ITINERA_VERSIONS_PER_DAY), each refusal spending nothing;
//   - the cost spy (AC-V12): a version makes the same provider calls as a normal search of its brief; its AI
//     layout and arrangement run only when it is opened (once); asked again within 3 h it makes 0 calls;
//   - the owner-only versions record (AC-V10, V11).
// No network: recorded provider answers and a scripted model; any other URL fails the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch, layoutLater } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { readTrip } from '../../lib/trip.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { readVersions, writeVersions, holdVersion, cleanVersionAsk, VERSION_TEXT } from '../../lib/versions.ts';
import { setBriefField } from '../../src/intake/parse.js';
import { resetHotelTypeCache } from '../../lib/providers/liteapi.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings, providerRoutes, recorded } from './helpers.ts';

const TRIP = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const ON = { ITINERA_ONE_PAGE: 'true' };
const DAY = new Date(NOW).toISOString().slice(0, 10);
const H = 3600_000;

// ---- The chat's versions tool (scripted model) -------------------------------------------------

async function storedRun(store = new MemoryStore()) {
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => TRIP }, () => {});
  return { store, brief };
}
function model(script: any[]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    reqs.push(req);
    const s = script[Math.min(i++, script.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: t.input })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: s.source || 'trip' }], cites: [], change_said: s.said || 'none' }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs };
}
const RESULTS_PAGE = { sections: [{ title: 'Your picks', items: [], lines: [] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: ['flights-all', 'hotels-all', 'checks', 'nearby-dates'] } };
/** The versions as the page sends them (src/ui/versions.js versionsDigest): figures made by the page's code. */
const V = (id: string, label: string, sub: string, total: number, on = false, extra: any = {}) => ({ id, label, sub, state: 'landed', on_screen: on, total, total_per_person: Math.round(total / 2), ...extra });
const TWO = { board: false, list: [V('v0', 'Oct 4 – 11', 'First search', 2492, true, { dates: '2027-10-04 to 2027-10-11' }), V('v1', 'Oct 11 – 18', 'The week after', 2700, false, { dates: '2027-10-11 to 2027-10-18', delta_vs_on_screen: 208 })] };

async function ask(o: { message: string; script: any[]; versions?: any; store?: MemoryStore; last?: string; env?: any }) {
  const settings = liveSettings(o.env || {});
  const run = o.store ? { store: o.store } : await storedRun();
  const { budget } = budgetFor(settings, run.store);
  const m = model(o.script);
  const view = { state: 'results', trips: [], categories: [], ...(o.versions ? { versions: o.versions } : {}) };
  const r = await askItinera({ screen: 'plans', message: o.message, run_id: TRIP, page: RESULTS_PAGE, view, picked: { open_step: 'flights' }, today: '2026-11-16', ...(o.last ? { last_proposal_id: o.last } : {}) },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  return { r, m, store: run.store };
}
const add = (...items: any[]) => ({ name: 'versions', input: { do: 'add', add: items } });
const searches = (store: MemoryStore) => store.getCounter(`searches_${DAY}`);

test('AC-V1 · "what if we leave 3 days earlier and come back 3 days earlier?" is one proposal naming Oct 1 – 8 and "1 new search"; nothing searched before the yes', async () => {
  const { r, store } = await ask({ message: 'what if we leave 3 days earlier and come back 3 days earlier?', script: [{ tools: [add({ start: '2027-10-01', end: '2027-10-08', destination_city: '' })] }, { reply: 'One new search, next to this plan: Fri Oct 1 – Fri Oct 8. Search it?', said: 'version' }] });
  assert.equal(r.status, 200);
  assert.ok(r.body.proposal, 'a proposal');
  assert.deepEqual(r.body.proposal.chips, ['Oct 1 – 8, 3 days earlier']);
  assert.equal(r.body.proposal.note, 'Add Oct 1 – 8 to compare? This runs one more search.', 'UX-2 (M10): what a yes adds beside the trip; no quota while many are left');
  assert.deepEqual(r.body.actions, [], 'nothing applied before the yes');
  const before = await searches(store);
  assert.equal(before, 1, 'only the first search ran (none for the version)');
  // The yes: run_search runs exactly the named version (an action the page searches with; one search each).
  const yes = await ask({ store, message: 'yes', last: r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: r.body.proposal.id } }] }, { reply: 'Searching it now, beside this plan.', said: 'search' }] });
  assert.equal(yes.r.status, 200);
  const a = yes.r.body.actions.find((x: any) => x.type === 'versions');
  assert.equal(a.do, 'add');
  assert.equal(a.add.length, 1);
  assert.deepEqual(a.add[0].ops, [{ field: 'dates', value: { start: '2027-10-01', end: '2027-10-08' } }]);
  assert.deepEqual([a.add[0].label, a.add[0].sub], ['Oct 1 – 8', '3 days earlier']);
  assert.ok(!yes.r.body.actions.some((x: any) => x.type === 'search'), 'a version is added, the trip is not replaced');
  // G1: the same yes again does nothing (the proposal is used).
  const again = await ask({ store, message: 'yes', last: r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: r.body.proposal.id } }] }, { reply: 'That already ran.' }] });
  assert.deepEqual(again.r.body.actions, []);
});

test('AC-V3 · "compare the week before and the week after" is one proposal with 2 versions; one yes covers both', async () => {
  const { r, store } = await ask({ message: 'compare the week before and the week after', script: [{ tools: [add({ start: '2027-09-27', end: '2027-10-04' }, { start: '2027-10-11', end: '2027-10-18' })] }, { reply: 'Two new searches, next to this plan. Search both?', said: 'version' }] });
  assert.deepEqual(r.body.proposal.chips, ['Sep 27 – Oct 4, the week before', 'Oct 11 – 18, the week after']);
  assert.equal(r.body.proposal.note, 'Add Sep 27 – Oct 4 and Oct 11 – 18 to compare? This runs 2 more searches.');
  const yes = await ask({ store, message: 'yes, both', last: r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: r.body.proposal.id } }] }, { reply: 'Searching both now.', said: 'search' }] });
  assert.equal(yes.r.body.actions[0].add.length, 2);
});

test('AC-V4 · a 5th version is refused in words, naming which to drop; past ITINERA_VERSIONS_PER_DAY too; nothing is spent', async () => {
  const four = { board: false, list: [TWO.list[0], TWO.list[1], V('v2', 'Oct 1 – 8', '3 days earlier', 2400), V('v3', 'Porto', 'Same dates', 2300)] };
  const { r, m, store } = await ask({ message: 'and the week before?', versions: four, script: [{ tools: [add({ start: '2027-09-27', end: '2027-10-04' })] }, { reply: 'This trip has 4 versions. Which one should I drop first?' }] });
  assert.equal(r.body.proposal, null);
  const res = JSON.parse(m.reqs[1].messages.at(-1).content[0].content);
  assert.match(res.error, /at most 4 fit side by side/);
  assert.match(res.error, /Oct 11 – 18 \(the week after\), Oct 1 – 8 \(3 days earlier\), Porto \(same dates\)/, 'it names which to drop');
  assert.equal(await searches(store), 1, 'no search');
  // The day's limit (here 0 left).
  const day = await ask({ message: 'what if the week after?', env: { ITINERA_VERSIONS_PER_DAY: '0' }, script: [{ tools: [add({ start: '2027-10-11', end: '2027-10-18' })] }, { reply: "Today's limit for versions is reached." }] });
  assert.equal(day.r.body.proposal, null);
  assert.match(JSON.parse(day.m.reqs[1].messages.at(-1).content[0].content).error, /limit for versions is reached/);
});

test('versions: a date or place the trip already has is not added twice; 2 cities change dates only; an impossible date is refused by the server\'s own check', async () => {
  const dup = await ask({ message: 'the week after', versions: TWO, script: [{ tools: [add({ start: '2027-10-11', end: '2027-10-18' })] }, { reply: 'That one is already beside it.' }] });
  assert.equal(dup.r.body.proposal, null);
  assert.match(JSON.parse(dup.m.reqs[1].messages.at(-1).content[0].content).error, /already a version/);
  const past = await ask({ message: 'what if last year?', script: [{ tools: [add({ start: '2025-10-01', end: '2025-10-08' })] }, { reply: 'Those dates have passed.' }] });
  assert.equal(past.r.body.proposal, null);
  assert.match(JSON.parse(past.m.reqs[1].messages.at(-1).content[0].content).error, /passed/);
  const same = await ask({ message: 'what if the same dates?', script: [{ tools: [add({ start: '2027-10-04', end: '2027-10-11' })] }, { reply: 'That is the trip on screen.' }] });
  assert.match(JSON.parse(same.m.reqs[1].messages.at(-1).content[0].content).error, /nothing would change/);
});

test('versions: side by side, close, choose and drop are free page actions, checked against the versions the page drew', async () => {
  const board = await ask({ message: 'side by side', versions: TWO, script: [{ tools: [{ name: 'versions', input: { do: 'board', rows: ['total', 'hotel', 'made_up'] } }] }, { reply: 'Oct 11 – 18 is $208 more for two.', source: 'our_data', said: 'version' }] });
  assert.deepEqual(board.r.body.actions, [{ type: 'versions', do: 'board', what: 'Side by side', rows: ['total', 'hotel'] }]);
  assert.equal(board.r.body.parts[0].text, 'Oct 11 – 18 is $208 more for two.', 'the verdict\'s figures are the code\'s, so it stands');
  assert.equal(board.r.body.proposal, null);
  // A verdict with a figure no code made is dropped (the facts check).
  const made = await ask({ message: 'which is cheaper?', versions: TWO, script: [{ tools: [{ name: 'versions', input: { do: 'board' } }] }, { reply: 'Oct 11 – 18 is $999 cheaper.', source: 'our_data', said: 'version' }] });
  assert.ok(!made.r.body.parts.some((p: any) => /\$999/.test(p.text)), 'a made-up figure never reaches the traveler');
  const choose = await ask({ message: 'go with the later dates', versions: TWO, script: [{ tools: [{ name: 'versions', input: { do: 'choose', version: 'v1' } }] }, { reply: 'You are on Oct 11 – 18 now.', said: 'version' }] });
  assert.deepEqual(choose.r.body.actions, [{ type: 'versions', do: 'choose', version: 'v1', what: 'Version: Oct 11 – 18' }]);
  const onScreen = await ask({ message: 'back to my trip', versions: TWO, script: [{ tools: [{ name: 'versions', input: { do: 'choose', version: 'v0' } }] }, { reply: 'It is the one on screen.' }] });
  assert.deepEqual(onScreen.r.body.actions, []);
  const drop = await ask({ message: 'drop the week after', versions: TWO, script: [{ tools: [{ name: 'versions', input: { do: 'remove', version: 'v1' } }] }, { reply: 'Dropped the week after.', said: 'version' }] });
  assert.deepEqual(drop.r.body.actions, [{ type: 'versions', do: 'remove', version: 'v1', what: 'Dropped Oct 11 – 18' }]);
  const close = await ask({ message: 'close', versions: { ...TWO, board: true }, script: [{ tools: [{ name: 'versions', input: { do: 'close' } }] }, { reply: 'Back to your trip.', said: 'version' }] });
  assert.equal(close.r.body.actions[0].do, 'close');
  const one = await ask({ message: 'side by side', script: [{ tools: [{ name: 'versions', input: { do: 'board' } }] }, { reply: 'There is only one version so far.' }] });
  assert.deepEqual(one.r.body.actions, []);
  // The snapshot shows the versions and what can be done with them (now.you_can).
  const snap = JSON.parse(board.m.reqs[0].messages[0].content[0].text.replace(/^Snapshot of the traveler's screen:\n/, ''));
  assert.equal(snap.versions.list.length, 2);
  assert.ok(snap.now.you_can.some((l: string) => /^versions board/.test(l)));
  assert.equal(typeof snap.versions_left_today, 'number');
});

test('AC-V13 · a yes to the nearby-dates offer adds a version beside the trip instead of replacing it', async () => {
  const { r, store } = await ask({ message: 'try the Oct 2 dates you found', script: [{ tools: [add({ start: '2027-10-02', end: '2027-10-09' })] }, { reply: 'One new search next to this plan: Oct 2 – 9. Search it?', said: 'version' }] });
  assert.deepEqual(r.body.proposal.chips, ['Oct 2 – 9, 2 days earlier']);
  const yes = await ask({ store, message: 'yes', last: r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: r.body.proposal.id } }] }, { reply: 'Searching it.', said: 'search' }] });
  assert.equal(yes.r.body.actions[0].type, 'versions');
  assert.ok(!yes.r.body.actions.some((a: any) => a.type === 'search'));
});

/**
 * AC-V15 · the phrasings (§1 of the spec plus the replace and board cases): each is the model's tool call as the
 * prompt asks for it (scripted), and the test checks the patch code makes from it. The live model's own choices
 * are checked once by scripts (docs/loop-log.md COMPARE-1).
 */
const EVALS: [string, any, (r: any, res: any) => void][] = [
  ['what if we leave 3 days earlier and come back 3 days earlier?', add({ start: '2027-10-01', end: '2027-10-08' }), (r) => assert.deepEqual(r.body.proposal.chips, ['Oct 1 – 8, 3 days earlier'])],
  ['come back 2 days later', add({ start: '2027-10-04', end: '2027-10-13' }), (r) => assert.deepEqual(r.body.proposal.chips, ['Oct 4 – 13, back 2 days later'])],
  ['10 nights instead', add({ start: '2027-10-04', end: '2027-10-14' }), (r) => assert.deepEqual(r.body.proposal.chips, ['Oct 4 – 14, back 3 days later'])],
  ['same plan the week after', add({ start: '2027-10-11', end: '2027-10-18' }), (r) => assert.deepEqual(r.body.proposal.chips, ['Oct 11 – 18, the week after'])],
  ['and Porto instead?', add({ start: '2027-10-04', end: '2027-10-11', destination_city: 'Porto' }), (r) => assert.deepEqual(r.body.proposal.chips, ['Porto'])],
  ['compare the week before and the week after', add({ start: '2027-09-27', end: '2027-10-04' }, { start: '2027-10-11', end: '2027-10-18' }), (r) => assert.equal(r.body.proposal.chips.length, 2)],
  ['what if we leave a few days earlier?', add({ start: '2027-10-01', end: '2027-10-08' }), (r) => assert.equal(r.body.proposal.note, 'Add Oct 1 – 8 to compare? This runs one more search.')],
  ['side by side', { name: 'versions', input: { do: 'board' } }, (r) => assert.equal(r.body.actions[0].do, 'board')],
  ['which is cheaper?', { name: 'versions', input: { do: 'board', rows: ['total'] } }, (r) => assert.deepEqual(r.body.actions[0].rows, ['total'])],
  ['go with the later dates', { name: 'versions', input: { do: 'choose', version: 'v1' } }, (r) => assert.equal(r.body.actions[0].version, 'v1')],
  ['drop the week after', { name: 'versions', input: { do: 'remove', version: 'v1' } }, (r) => assert.equal(r.body.actions[0].do, 'remove')],
  ['change it to Sep 28', { name: 'propose_brief_change', input: { nights: -1, start: '2027-09-28', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false } }, (r) => { assert.ok(r.body.proposal); assert.ok(!r.body.proposal.note, 'a replacement, not a version'); assert.deepEqual(r.body.proposal.chips, ['Oct 4 – 11, 7 nights → Sep 28 – Oct 5, 7 nights']); }],
  ['close', { name: 'versions', input: { do: 'close' } }, (r) => assert.equal(r.body.actions[0].do, 'close')],
];
for (const [message, call, check] of EVALS) {
  test(`AC-V15 eval · "${message}" → ${call.name} ${call.input.do || ''}`.trim(), async () => {
    const versions = message === 'close' ? { ...TWO, board: true } : TWO;
    const { r } = await ask({ message, versions: /^(what if|come back|10 nights|same plan|and Porto|compare)/.test(message) ? undefined : versions, script: [{ tools: [call] }, { reply: 'Done.', said: call.name === 'versions' ? 'version' : 'trip' }] });
    assert.equal(r.status, 200);
    check(r, null);
  });
}

test('AC-V15: the prompt names the versions cases, and "change it to" stays a replacement', async () => {
  const { askSystemPrompt, askTools } = await import('../../lib/ask/schema.ts');
  const p = askSystemPrompt({ onePage: true });
  assert.match(p, /"What if we leave 3 days earlier", "the week after", a nearby date we offered = versions add/);
  // UX-2 (Kamal: compare places): another place is compared or replaced as their words say, asked when unclear.
  // UX-3 (H12): the unclear case goes through a tool (versions place), which looks the place up and gives the question.
  assert.match(p, /Another place \(a city, the pair, where they fly from\), known or not: "…too", "compare" = versions add; "instead of Lisbon, …" = propose_brief_change; unclear = versions place \(asks "Compare X with your Y trip, or replace it\?"\)\. The tools look up any city; never turn a place down without one\./);
  assert.doesNotMatch(p, /Edit trip/);
  assert.match(p, /"change it to…", "make it…" = propose_brief_change \(replaces it\); unclear: add/);
  assert.ok(askTools({ onePage: true }).some((t: any) => t.name === 'versions'));
  assert.ok(!askTools().some((t: any) => t.name === 'versions'), 'flag off: no versions tool');
});

// ---- The limits on a version's search (POST /api/search { version }) -------------------------------

function harness(env: Record<string, string> = {}, store = new MemoryStore()) {
  const settings = liveSettings({ ITINERA_AI_LAYOUT: 'true', ...env });
  const { budget } = budgetFor(settings, store);
  const f = fakeFetch(providerRoutes());
  let n = 0;
  let t = NOW;
  const run = async (brief: any, opts: any = {}) => {
    const events: any[] = [];
    const before = f.calls.length;
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    await runSearch(brief, opts, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => t, newId: () => id, env: ON }, (e) => events.push(e));
    return { id, events, calls: f.calls.slice(before), result: events.find((e) => e.type === 'result'), blocked: events.find((e) => e.type === 'blocked'), run: await store.getRun(id) };
  };
  return { run, store, settings, budget, f, advance: (ms: number) => { t += ms; } };
}
const providerCalls = (calls: any[]) => calls.filter((c) => /ignav|liteapi|travelpayouts/.test(c.url)).map((c) => `${c.url} ${c.init && c.init.body ? c.init.body : ''}`);
const anthropic = (calls: any[]) => calls.filter((c) => c.url === ANTHROPIC).length;
const at = (b: any, start: string, end: string) => setBriefField(b, 'dates', { start, end }, data.places);

test('AC-V12 · cost spy: a version makes the same provider calls as a normal search of its brief; its AI layout runs only when opened, once; again within 3 h: 0 calls', async () => {
  const brief = await lisbonBrief();
  const shifted = at(brief, '2027-10-01', '2027-10-08');
  // A normal search of the shifted brief (its own store, so nothing is cached), the AI layout on.
  const plain = harness();
  const normal = await plain.run(shifted, {});
  assert.ok(normal.result, 'a normal search');
  assert.ok(anthropic(normal.calls) > 0, 'a normal search arranges the page (the layout and the arrangement)');
  // The trip, then its version (another store: the same cold start).
  const h = harness();
  const trip = await h.run(brief, {});
  resetHotelTypeCache(); // the same cold start as the normal search (the hotel types lookup is cached per process)
  const v = await h.run(shifted, { version: { trip: trip.id, id: 'v1', user: 'local' }, lazy: true });
  assert.ok(v.result);
  // Roadmap #14: the version's hotel window is its trip's (the recorded fares land on the same days) and nothing the
  // hotel search reads changed, so that part is reused from the trip; every other request is the normal search's.
  const liteapi = (c: string) => c.includes('liteapi');
  assert.ok(providerCalls(normal.calls).some(liteapi));
  assert.deepEqual(providerCalls(v.calls), providerCalls(normal.calls).filter((c) => !liteapi(c)), 'the same provider requests, one by one, less the reused hotel part');
  assert.ok(v.run!.steps.some((s: any) => s.step === 'parts'), 'the run says a part was reused');
  assert.equal(anthropic(v.calls), 0, 'no layout or arrangement until the version is opened');
  assert.equal(v.run!.version_of, trip.id);
  assert.equal(v.run!.lazy_layout, true);
  const kept = await readTrip(h.store, v.id);
  assert.equal(kept.body.version_of, trip.id);
  assert.equal(await h.store.getCounter(`versions_${DAY}`), 1, 'counted against ITINERA_VERSIONS_PER_DAY');
  // First opened: the layout and the arrangement, once (Anthropic only).
  const before = h.f.calls.length;
  const opened = await layoutLater(v.id, { settings: h.settings, budget: h.budget, store: h.store, sources: chooseSources(h.settings, {}), fetch: h.f.fn as any, data, now: () => NOW, env: ON } as any);
  assert.equal(opened.status, 200);
  const made = h.f.calls.slice(before);
  assert.ok(anthropic(made) > 0, 'the layout runs on opening');
  assert.equal(providerCalls(made).length, 0, 'no provider call');
  const twice = await layoutLater(v.id, { settings: h.settings, budget: h.budget, store: h.store, sources: chooseSources(h.settings, {}), fetch: h.f.fn as any, data, now: () => NOW, env: ON } as any);
  assert.equal(twice.body.calls, 0);
  assert.equal(h.f.calls.length, before + made.length, 'a second opening reads what was kept');
  // The same version asked again within 3 h: the saved result, 0 calls, not counted again.
  h.advance(H);
  const again = await h.run(shifted, { version: { trip: trip.id, id: 'v2', user: 'local' }, lazy: true });
  assert.equal(again.calls.length, 0);
  assert.equal(again.result.run_id, v.id);
  assert.equal(await h.store.getCounter(`versions_${DAY}`), 1);
});

test('AC-V4 · on the server: a trip with 4 versions, a 3rd version searching at once, and the day\'s versions limit are refused before any call', async () => {
  const brief = await lisbonBrief();
  const h = harness({ ITINERA_VERSIONS_PER_DAY: '1' });
  const trip = await h.run(brief, {});
  // The day's limit: the first version searches; the second is refused (no provider call, nothing counted).
  const one = await h.run(at(brief, '2027-10-01', '2027-10-08'), { version: { trip: trip.id, id: 'v1', user: 'local' }, lazy: true });
  assert.ok(one.result);
  const day = await h.run(at(brief, '2027-10-11', '2027-10-18'), { version: { trip: trip.id, id: 'v2', user: 'local' }, lazy: true });
  assert.equal(day.blocked.reason, 'version_day_cap');
  assert.equal(day.blocked.message, VERSION_TEXT.day_cap);
  assert.equal(day.calls.length, 0);
  assert.equal(await h.store.getCounter(`searches_${DAY}`), 2, 'the refused version used no search');
  // 4 versions already (the record): a 5th is refused.
  await writeVersions(h.store, 'local', trip.id, { at: NOW, versions: ['v0', 'v1', 'v2', 'v3'].map((id) => ({ id, run: null, label: id, sub: '', state: 'landed' })) }, NOW);
  const fifth = await h.run(at(brief, '2027-09-27', '2027-10-04'), { version: { trip: trip.id, id: 'v4', user: 'local' }, lazy: true });
  assert.equal(fifth.blocked.reason, 'version_trip_cap');
  assert.equal(fifth.calls.length, 0);
  // At most 2 of a trip's versions searching at once.
  const store = new MemoryStore();
  const a = await holdVersion(store, { trip: TRIP, id: 'v1', user: 'kamal' });
  const b = await holdVersion(store, { trip: TRIP, id: 'v2', user: 'kamal' });
  const c = await holdVersion(store, { trip: TRIP, id: 'v3', user: 'kamal' });
  assert.ok(a.ok && b.ok);
  assert.equal(c.ok, false);
  assert.equal((c as any).reason, 'version_busy');
  if (a.ok) a.release();
  const d = await holdVersion(store, { trip: TRIP, id: 'v3', user: 'kamal' });
  assert.ok(d.ok, 'the third starts once one lands');
  if (b.ok) b.release();
  if (d.ok) d.release();
  // The request's version part: a well-formed trip and id, signed in; v0 (the first search) is never a version search.
  assert.equal(cleanVersionAsk({ trip: TRIP, id: 'v1' }, null), null);
  assert.equal(cleanVersionAsk({ trip: TRIP, id: 'v0' }, 'kamal'), null);
  assert.equal(cleanVersionAsk({ trip: 'nope', id: 'v1' }, 'kamal'), null);
  assert.deepEqual(cleanVersionAsk({ trip: TRIP, id: 'v1' }, 'kamal'), { trip: TRIP, id: 'v1', user: 'kamal' });
});

// ---- The versions record: its owner only (AC-V10, V11) ---------------------------------------------

test('AC-V10/V11 · the versions record is its owner\'s only: no session 401, another\'s 403, a made-up trip 404; a newer copy wins; ≤ 4 rows, checked field by field', async () => {
  const { store } = await storedRun();
  assert.equal((await readVersions(store, null, TRIP)).status, 401);
  assert.equal((await writeVersions(store, 'kamal', '22222222-3333-4444-8555-666666666666', { versions: [] })).status, 404);
  assert.deepEqual((await readVersions(store, 'kamal', TRIP)).body, { trip: TRIP, chosen: null, versions: [], at: 0 });
  const rows = [
    { id: 'v0', run: TRIP, label: 'Oct 4 – 11', sub: 'First search', state: 'landed', total: 2492, start: '2027-10-04', end: '2027-10-11', dest: 'lisbon' },
    { id: 'v1', run: null, label: '<b>Oct 11 – 18</b>', sub: 'The week after', state: 'searching', start: '2027-10-11', end: '2027-10-18', dest: 'lisbon', proposal_id: 'secret' },
    { id: 'v2', label: 'x' }, { id: 'v3', label: 'y' }, { id: 'v4', label: 'z' }, { id: 'bad id' },
  ];
  assert.equal((await writeVersions(store, 'kamal', TRIP, { at: NOW, chosen: TRIP, versions: rows }, NOW)).status, 200);
  const mine = await readVersions(store, 'kamal', TRIP);
  assert.equal(mine.body.versions.length, 4);
  assert.equal(mine.body.chosen, TRIP);
  assert.equal(mine.body.versions[1].label, 'Oct 11 – 18', 'markup dropped');
  assert.equal(mine.body.versions[1].proposal_id, undefined, 'unknown fields dropped');
  // Someone the link was shared with: their own (empty) record, never the owner's.
  assert.deepEqual((await readVersions(store, 'anna', TRIP)).body.versions, []);
  // An older copy never overwrites a newer one.
  assert.deepEqual((await writeVersions(store, 'kamal', TRIP, { at: NOW - 5000, versions: [] }, NOW)).body, { kept: false, reason: 'older' });
  assert.equal((await readVersions(store, 'kamal', TRIP)).body.versions.length, 4);
});
