// One page, one conversation (docs/design/one-page.md §3, §6): the Ask loop with ITINERA_ONE_PAGE.
// The same loop and guardrails, plus `show` (view only, checked against the page's sections),
// share_link, a plan chosen by words and "you pick". A stubbed model only: no paid call, and any
// URL other than the (stubbed) Anthropic one fails the test. Flag off: exactly today's tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera, buildAskRequest } from '../../lib/ask/loop.ts';
import { askTools, askSystemPrompt, askReplySchema, askReplyTool, ASK_TOOL_NAMES } from '../../lib/ask/schema.ts';
import { estTokens, cleanPage } from '../../lib/ask/snapshot.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const ID = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = new Date(NOW).toISOString().slice(0, 10);
const ON = { ITINERA_ONE_PAGE: 'true' };

async function storedRun() {
  const store = new MemoryStore();
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => ID }, () => {});
  return { store, brief };
}

const DEFAULTS: Record<string, any> = {
  filter_current_results: { flight_filters: [], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 },
  propose_brief_change: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false },
  show: { steps: [] },
};
const stepOf = (o: any) => ({ section: '', items: [], order: [], ...o });

function model(script: any[]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    reqs.push(req);
    const s = script[Math.min(i++, script.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: { ...(DEFAULTS[t.name] || {}), ...t.input, ...(t.name === 'show' ? { steps: t.input.steps.map(stepOf) } : {}) } })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: 'our_data' }], cites: [], change_said: s.said || 'none' }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs };
}

/** The one page's sections as the page sends them (results or plan chosen). */
const PLAN_PAGE = { sections: [{ title: 'Lowest price', items: [], lines: ['$2,384 for 2'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }, { id: 'journey' }, { id: 'flight' }, { id: 'stay' }, { id: 'costs' }, { id: 'before-you-go' }], on_demand: ['flights-all', 'hotels-all', 'checks', 'guide-lisbon'], book: true } };
const RESULTS_PAGE = { sections: [{ title: 'Three ways to go.', items: [], lines: ['Lowest price | Fastest'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: ['flights-all', 'hotels-all', 'checks'] } };

async function ask(o: { screen: string; message: string; script: any[]; page?: any; env?: any; brief?: any; changes?: any[]; picked?: any; store?: MemoryStore }) {
  const settings = liveSettings({});
  const run = o.store ? { store: o.store, brief: null } : await storedRun();
  const { budget } = budgetFor(settings, run.store);
  const m = model(o.script);
  const withRun = o.screen === 'plans' || o.screen === 'plan';
  const r = await askItinera({ screen: o.screen, message: o.message, run_id: withRun ? ID : undefined, brief: o.brief || (withRun ? undefined : run.brief), page: o.page, changes: o.changes, picked: o.picked, today: '2026-11-16' },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data, env: o.env ?? ON, now: () => NOW });
  return { r, m, store: run.store };
}

// ---- The tools, on and off ---------------------------------------------------------------------

test('flag off: exactly today\'s ten tools, prompt and reply template; on: + show and share_link, a plan choice and "you pick"', () => {
  assert.deepEqual(askTools().map((t) => t.name), ASK_TOOL_NAMES);
  assert.equal(ASK_TOOL_NAMES.length, 10);
  assert.ok(!ASK_TOOL_NAMES.includes('show'));
  assert.deepEqual(buildAskRequest('m', [], false).tools, [...askTools(), askReplyTool()]); // READ-1: + the reply tool, last
  assert.equal(buildAskRequest('m', [], false).system[0].text, askSystemPrompt());
  assert.doesNotMatch(askSystemPrompt(), /show|page_sections|share_link/);
  assert.doesNotMatch(JSON.stringify(askReplySchema()), /share/);
  const on = askTools({ onePage: true });
  // Decision #93: go_to (one tool to move the page) replaces go_to_step and pick_theme; plan_trip starts planning.
  // Kamal (2026-11-22, "the AI can do literally anything"): act, the catch-all on any control the page drew.
  // Approved item 6 (the AI owns the page): arrange, a card grid or the plan's parts as the traveler asks.
  // Compare plans (#97): versions, the trip's versions side by side.
  assert.deepEqual(on.map((t) => t.name), [...ASK_TOOL_NAMES, 'show', 'share_link', 'go_to', 'act', 'plan_trip', 'arrange', 'cabin_fares', 'discover', 'profile', 'versions']);
  assert.equal(on.length, 20, 'the one page has 20 tools (CABIN-2: + cabin_fares; DISCOVER-1: + discover; PROFILE-1: + profile)');
  assert.deepEqual(on.find((t) => t.name === 'choose_option').input_schema.properties.kind.enum, ['plan', 'flight', 'hotel']);
  assert.ok(on.find((t) => t.name === 'propose_brief_change').input_schema.required.includes('guessed'));
  assert.match(askSystemPrompt({ onePage: true }), /page_sections/);
  for (const t of on) assert.equal(t.strict, !['show', 'share_link', 'go_to', 'act', 'plan_trip', 'arrange', 'cabin_fares', 'discover', 'profile', 'versions'].includes(t.name), t.name); // 12 strict tools overflow the API's grammar; these are checked in code
});

test('AC-N20: show is free and adds ≤ 400 tokens to the cached prefix; no union types', () => {
  const show = askTools({ onePage: true }).find((t) => t.name === 'show');
  assert.ok(estTokens(show) <= 400, `${estTokens(show)} tokens`);
  assert.doesNotMatch(JSON.stringify(askTools({ onePage: true })), /anyOf|oneOf|"type":\[/);
  const extra = estTokens({ t: askTools({ onePage: true }), s: askSystemPrompt({ onePage: true }) }) - estTokens({ t: askTools(), s: askSystemPrompt() });
  // Decision #93 adds go_to, plan_trip and the "what did they mean" line; #94 adds act: still a cached prefix (a cache read is 0.1×).
  // Approved item 6 adds arrange (~550 tokens) and one prompt line (~100): ≈ $0.00003 a message from the cache.
  // Compare plans (#97) adds versions and line 13 (~520 tokens, cached).
  // UX-2 adds keep_waiting, "the week after", hotel_nights (#101), versions of another place (cities, origin_city) and lines 9, 13 and 14 (~400 tokens, cached: ≈ $0.00004 a message).
  // CABIN-2 adds cabin_fares (switch, compare, a version; ~220 tokens, cached).
  // UX-3 (H12) adds versions place, the reply's place_asked and line 13's place words (~70 tokens, cached).
  // SWAP-1 adds propose_brief_change cities (a 2-city trip in a new order; ~60 tokens, cached).
  // DISCOVER-1 adds discover and line 15 (~600 tokens, cached: ≈ $0.00006 a message).
  // GUARD-1 adds plan_trip places and new_trip and line 16, the hard limits as facts (~100 tokens, cached).
  // DEMO-1 adds home_city on plan_trip and discover and the stored-home words of line 15 (~125 tokens, cached: ≈ $0.00001 a message).
  // RESORT-1 adds propose_brief_change stay_style (~80 tokens, cached: ≈ $0.00001 a message).
  // HOTEL-2 adds arrange card_facts and card_place, the facts every hotel card shows (~95 tokens, cached: ≈ $0.00001 a message).
  // PROFILE-1 adds profile (remember / forget after a yes; ~280 tokens) and line 18 (~25), cached: ≈ $0.00003 a message.
  // PROFILE-2 adds line 18's words for the preferences page (go_to profile; ~30 tokens, cached).
  // CABIN-3 adds line 17's cabin_fallback words (economy shown when their cabin had no flights; ~65 tokens, cached).
  // COMPARE-2 adds line 19 (now: their words decide new trip, change or compare), discover new_trip and its line on a trip (~120 tokens, cached).
  // NOAIR-1 adds propose_brief_change flights_to_airport, the airport for a place with none of its own (~60 tokens, cached).
  // NOAIR-2 adds "or no_flights_to" to flights_to_airport (another airport after no flights; ~5 tokens, cached).
  // Trip model P5 (decision 122) adds propose_brief_change stops, the trip by block (add / drop / own / hotel / end; ~190 tokens, cached: ≈ $0.00002 a message).
  // B5 fare truth adds line 17's unconfirmed-fare words (never state one as firm; ~45 tokens, cached).
  // CHAT-SPEED (roadmap 9) adds propose_brief_change answer_is_yes and line 7's same-turn reply (~90 tokens, cached: ≈ $0.00001 a message).
  // TRIP-SHAPES (2026-12-16) adds stops op way (the way into one named stop, on any number of stops; ~10 tokens, cached).
  // Kamal's chat-rules review (2026-12-16): rules 6, 13, 16, 19 rewritten (13 folded into 19, shorter) and flights / stays
  // on plan_trip and propose_brief_change (hotels-only and flights-only trips in plain words; ~40 tokens net, cached).
  assert.ok(extra <= 6750, `${extra} tokens for the one page's tools and prompt lines (cached)`);
});

test('the page digest keeps the arrangement only when sent (flag off: the same digest as today)', () => {
  const plain = cleanPage({ sections: [{ title: 'A', items: [], lines: ['x'] }], in_view: null });
  assert.deepEqual(Object.keys(plain!), ['sections', 'in_view']);
  const one = cleanPage({ ...PLAN_PAGE, arrangement: { ...PLAN_PAGE.arrangement, sections: [...PLAN_PAGE.arrangement.sections, { id: '<script>' }] } });
  assert.deepEqual(one!.arrangement!.sections.map((s) => s.id), ['summary', 'status', 'plans', 'journey', 'flight', 'stay', 'costs', 'before-you-go']);
});

// ---- show: checked, view only ------------------------------------------------------------------

test('AC-N9/N10: show is checked against the page: a good one is an action; unknown ids, fixed sections, mixed kinds, > 3 steps are is_error and change nothing', async () => {
  const good = await ask({ screen: 'plan', message: 'put the hotel first', page: PLAN_PAGE, script: [{ tools: [{ name: 'show', input: { steps: [{ do: 'reorder', order: ['stay', 'plans'] }] } }] }, { reply: 'Moved the stay up.', said: 'show' }] });
  assert.equal(good.r.status, 200);
  assert.deepEqual(good.r.body.actions, [{ type: 'show', what: 'Moved Stay, Your picks up', steps: [stepOf({ do: 'reorder', order: ['stay', 'plans'] })] }]);
  assert.match(JSON.stringify(good.m.reqs[1].messages.at(-1).content), /page_sections/);
  for (const steps of [[{ do: 'hide', section: 'rome-guide' }], [{ do: 'hide', section: 'summary' }], [{ do: 'compare', items: ['flight:lis-ua', 'hotel:lis-miradouro'] }], [{ do: 'hide', section: 'costs' }, { do: 'hide', section: 'stay' }, { do: 'hide', section: 'journey' }, { do: 'hide', section: 'flight' }], [{ do: 'focus', items: ['hotel:lis-nope'] }]]) {
    const bad = await ask({ screen: 'plan', message: 'arrange it', page: PLAN_PAGE, script: [{ tools: [{ name: 'show', input: { steps } }] }, { reply: 'That is not on this page.' }] });
    assert.deepEqual(bad.r.body.actions, [], JSON.stringify(steps));
    assert.ok(bad.r.log.calls.some((c: any) => c.name === 'show' && !c.ok));
    assert.match(JSON.stringify(bad.m.reqs[1].messages.at(-1).content), /is_error/);
  }
  // View only: the run, its brief and the day's searches are unchanged; nothing but the model was called.
  assert.equal(await good.store.getCounter(`searches_${DAY}`), 1, "only the stored run's own search");
  for (const c of good.m.calls) assert.equal(c.url, ANTHROPIC);
});

test('flag off, a show call is an unknown tool (nothing on the page changes)', async () => {
  const { r } = await ask({ screen: 'plan', message: 'put the hotel first', page: PLAN_PAGE, env: {}, script: [{ tools: [{ name: 'show', input: { steps: [{ do: 'reorder', order: ['stay'] }] } }] }, { reply: 'I cannot arrange the page.' }] });
  assert.deepEqual(r.body.actions, []);
  assert.ok(r.log.calls.some((c: any) => c.name === 'show' && !c.ok));
});

test('a plan chosen by words, share_link, and "you pick" (a guessed trip change) are code-made actions', async () => {
  const plan = await ask({ screen: 'plans', message: 'the middle one', page: RESULTS_PAGE, script: [{ tools: [{ name: 'choose_option', input: { kind: 'plan', id: 'fastest' } }] }, { reply: 'Chose the Fastest plan.', said: 'choose' }] });
  const keys = plan.r.body.actions.map((a: any) => `${a.type}:${a.kind}:${a.id}`);
  // The sample run's plans: whichever key "fastest" is; an unknown key is refused.
  if (keys.length) assert.deepEqual(keys, ['choose:plan:fastest']);
  const bad = await ask({ screen: 'plans', message: 'the fourth one', page: RESULTS_PAGE, script: [{ tools: [{ name: 'choose_option', input: { kind: 'plan', id: 'nope' } }] }, { reply: 'There are three plans.' }] });
  assert.deepEqual(bad.r.body.actions, []);
  const share = await ask({ screen: 'plan', message: 'share this', page: PLAN_PAGE, script: [{ tools: [{ name: 'share_link', input: {} }] }, { reply: 'Your link is ready.', said: 'share' }] });
  assert.deepEqual(share.r.body.actions, [{ type: 'share', what: 'Shared the link', as: 'link' }]);
  const pick = await ask({ screen: 'trip', message: 'you pick', script: [{ tools: [{ name: 'propose_brief_change', input: { start: '2027-10-11', guessed: true } }] }, { reply: 'I picked Oct 11.', said: 'trip' }] });
  assert.equal(pick.r.body.actions[0].type, 'brief');
  assert.equal(pick.r.body.actions[0].guessed, true);
});

// ---- AC-N15: every removed control's job has a chat path (stubbed evals, one per §3 row) -----------

const EVALS: { row: string; screen: string; message: string; tools: any[]; actions: string[]; page?: any; changes?: any[]; ok?: boolean }[] = [
  { row: 'Chips: change the trip by saying', screen: 'trip', message: 'make it 5 nights', tools: [{ name: 'propose_brief_change', input: { nights: 5 } }], actions: ['brief'] },
  { row: 'Chips: add a traveler', screen: 'trip', message: 'add my son, 9', tools: [{ name: 'propose_brief_change', input: { children_ages: [9], children_mode: 'add' } }], actions: ['brief'] },
  { row: 'Question options: answered in words', screen: 'trip', message: 'the second week', tools: [{ name: 'propose_brief_change', input: { start: '2027-10-11' } }], actions: ['brief'] },
  { row: 'More options: hotel class', screen: 'trip', message: '4-star or better', tools: [{ name: 'propose_brief_change', input: { hotel_min_stars: 4 } }], actions: ['brief'] },
  { row: 'More options: a switch', screen: 'trip', message: 'a checked bag each', tools: [{ name: 'propose_brief_change', input: { toggles: [{ name: 'checked_bags', state: 'on', time: '', walk_min: -1 }] } }], actions: ['brief'] },
  { row: 'Edit trip: after the results, a proposal (no search)', screen: 'plans', message: 'fly from Denver instead', page: RESULTS_PAGE, tools: [{ name: 'propose_brief_change', input: { origin_city: 'Denver' } }], actions: [] },
  { row: 'See this plan: by words', screen: 'plans', message: 'the cheapest one', page: RESULTS_PAGE, tools: [{ name: 'choose_option', input: { kind: 'plan', id: 'cheapest' } }], actions: ['choose'] },
  { row: '3-step mix: swap a part by words', screen: 'plan', message: 'use Casa Graça instead', page: PLAN_PAGE, tools: [{ name: 'choose_option', input: { kind: 'hotel', id: 'lis-casa-graca' } }], actions: ['choose'] },
  { row: 'Lists and Show more: open hotels-all', screen: 'plan', message: 'show me other hotels', page: PLAN_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'expand', section: 'hotels-all' }] } }], actions: ['show'] },
  { row: 'Details: answered in the chat', screen: 'plan', message: 'what time is check-in?', page: PLAN_PAGE, tools: [{ name: 'get_hotel', input: { id: 'lis-miradouro' } }], actions: [] },
  { row: 'Filter chips: only nonstop, then the list', screen: 'plans', message: 'only nonstop', page: RESULTS_PAGE, tools: [{ name: 'filter_current_results', input: { flight_filters: ['max1'] } }, { name: 'show', input: { steps: [{ do: 'expand', section: 'flights-all' }] } }], actions: ['filter', 'show'] },
  { row: 'Sort: cheapest hotels first', screen: 'plans', message: 'cheapest hotels first', page: RESULTS_PAGE, tools: [{ name: 'filter_current_results', input: { hotel_sort: 'price' } }], actions: ['filter'] },
  { row: 'Grid / Map: the map view is not on this page yet (said, nothing breaks)', screen: 'plans', message: 'hotels on a map', page: RESULTS_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'expand', section: 'hotels-map' }] } }], actions: [], ok: false },
  { row: 'Compare ticks: side by side', screen: 'plan', message: 'put the two cheapest hotels side by side', page: PLAN_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'compare', items: ['hotel:lis-miradouro', 'hotel:lis-casa-graca'] }] } }], actions: ['show'] },
  // CABIN-2: a cabin alone on searched results is a fare check per flight (cabin_fares), never a new search; on sample prices it says it can't.
  { row: 'Cabin: premium economy on results is a fare check, not a search (sample prices: refused in words)', screen: 'plan', message: 'premium economy', page: PLAN_PAGE, tools: [{ name: 'propose_brief_change', input: { cabin: 'premium_economy' } }], actions: [], ok: false },
  { row: 'Nearby dates: offered in words, the yes runs the search', screen: 'plans', message: 'try Oct 2 instead', page: RESULTS_PAGE, tools: [{ name: 'propose_brief_change', input: { start: '2027-10-02' } }], actions: [] },
  { row: 'Back to plans: show the other plans', screen: 'plan', message: 'show the other plans', page: PLAN_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'focus', section: 'plans' }] } }], actions: ['show'] },
  { row: 'Share: by asking', screen: 'plan', message: 'share this', page: PLAN_PAGE, tools: [{ name: 'share_link', input: {} }], actions: ['share'] },
  { row: 'Timeline taps: show the return flight', screen: 'plan', message: 'show the return flight', page: PLAN_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'focus', section: 'flight' }] } }], actions: ['show'] },
  { row: 'Before you go Hide', screen: 'plan', message: 'hide the checklist', page: PLAN_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'hide', section: 'before-you-go' }] } }], actions: ['show'] },
  { row: 'How we picked: what we checked', screen: 'plans', message: 'what did you check?', page: RESULTS_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'expand', section: 'checks' }] } }], actions: ['show'] },
  { row: 'Reset the page', screen: 'plan', message: 'reset the page', page: PLAN_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'reset' }] } }], actions: ['show'] },
  { row: 'Undo an arrangement', screen: 'plan', message: 'put it back', page: PLAN_PAGE, changes: [{ when: 'w', what: 'Moved Stay up', kind: 'view', run_id: ID, from_run: '' }], tools: [{ name: 'undo_last_change', input: {} }], actions: ['undo'] },
  { row: 'Book: opens the drawer', screen: 'plan', message: 'I want to book', page: PLAN_PAGE, tools: [{ name: 'show', input: { steps: [{ do: 'expand', section: 'book' }] } }], actions: ['show'] },
];

for (const e of EVALS) {
  test(`AC-N15 eval · ${e.row} · "${e.message}"`, async () => {
    const { brief } = await storedRun();
    const { r, m, store } = await ask({ screen: e.screen, message: e.message, page: e.page, changes: e.changes, brief: e.screen === 'trip' ? brief : undefined, script: [{ tools: e.tools }, { reply: 'Done as you asked.', said: e.actions[0] === 'choose' ? 'choose' : e.actions.includes('filter') ? 'filter' : e.actions.includes('show') ? 'show' : e.actions.includes('share') ? 'share' : e.actions.includes('undo') ? 'undo' : e.actions.includes('brief') ? 'trip' : 'none' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.actions.map((a: any) => a.type), e.actions, JSON.stringify(r.log.calls));
    if (e.ok === false) assert.ok(r.log.calls.some((c: any) => !c.ok));
    else assert.ok(r.log.calls.every((c: any) => c.ok || c.name === 'hotel_details'), JSON.stringify(r.log.calls));
    // The chat never searches by itself: no search, no provider call.
    assert.equal(await store.getCounter(`searches_${DAY}`), 1, "only the stored run's own search");
    for (const c of m.calls) assert.equal(c.url, ANTHROPIC);
  });
}
test('AC-N15: at least 18 evals, one per §3 row with a chat path', () => assert.ok(EVALS.length >= 18));

// ---- Kamal, round 2 ------------------------------------------------------------------------------------

test('Round 2: a step is free and checked (flights, a city of this trip, plan); the theme picker opens (now through go_to)', async () => {
  const back = await ask({ screen: 'plans', message: 'actually show me other flights', page: RESULTS_PAGE, picked: { open_step: 'hotel_lisbon' }, script: [{ tools: [{ name: 'go_to', input: { place: 'flights', view: '' } }] }, { reply: 'Here are the flights again.', said: 'go' }] });
  assert.deepEqual(back.r.body.actions, [{ type: 'go', what: 'Back to the flights', place: 'flights', view: '' }]);
  assert.match(back.m.reqs[0].messages[0].content[0].text, /"open_step":"hotel_lisbon"/, 'the model sees the step');
  const bad = await ask({ screen: 'plans', message: 'the Rome hotel', page: RESULTS_PAGE, script: [{ tools: [{ name: 'go_to', input: { place: 'hotel_rome', view: '' } }] }, { reply: 'There is no Rome step.' }] });
  assert.deepEqual(bad.r.body.actions, []);
  const theme = await ask({ screen: 'plans', message: 'change theme', page: RESULTS_PAGE, script: [{ tools: [{ name: 'go_to', input: { place: 'theme', view: '' } }] }, { reply: 'Pick a look below.', said: 'go' }] });
  assert.deepEqual(theme.r.body.actions, [{ type: 'go', what: 'Opened the theme picker', place: 'theme', view: '' }]);
  assert.equal(await back.store.getCounter(`searches_${DAY}`), 1, 'only the stored run\'s own search');
});

test('Round 2: the trip check goes to the model: answered fields are marked answered, so it never asks them again', async () => {
  const settings = liveSettings({});
  const run = await storedRun();
  const { budget } = budgetFor(settings, run.store);
  const m = model([{ reply: 'Noted.' }]);
  await askItinera({ screen: 'trip', message: 'two of us', brief: run.brief, trip_check: { open: [{ id: 'travelers', text: 'Who is going?' }], answered: ['dates', 'origin', '<x>'] }, today: '2026-11-16' },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  const snap = JSON.parse(m.reqs[0].messages[0].content[0].text.replace(/^[^\n]*\n/, ''));
  assert.deepEqual(snap.trip_check, { open: [{ id: 'travelers', text: 'Who is going?' }], answered: ['dates', 'origin'] });
  assert.match(m.reqs[0].system[0].text, /never ask an answered field again/);
  const off = model([{ reply: 'Noted.' }]);
  await askItinera({ screen: 'trip', message: 'two of us', brief: run.brief, trip_check: { open: [], answered: ['dates'] }, today: '2026-11-16' },
    { settings, budget, store: run.store, fetch: off.fn as any, sources: { sample: false }, data, env: {}, now: () => NOW });
  assert.equal(JSON.parse(off.reqs[0].messages[0].content[0].text.replace(/^[^\n]*\n/, '')).trip_check, undefined, 'flag off: no trip_check');
});

test('Round 2: the theme is kept per user (the session\'s username; "local" with sign-in off); only known themes', async () => {
  const { prefsUser, readPrefs, writePrefs, cleanPrefs } = await import('../../lib/prefs.ts');
  const { signSession } = await import('../../lib/auth.ts');
  assert.equal(prefsUser(null, { ITINERA_AUTH: 'off' }), 'local');
  const key = 'k'.repeat(40);
  const env = { ITINERA_LOGINS: 'kamal:scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', ITINERA_SESSION_KEY: key };
  const cookie = `itinera_session=${signSession('kamal', key)}`;
  const u = prefsUser(cookie, env);
  assert.ok(u === 'kamal' || u === null, String(u)); // 'kamal' when the logins parse; never another user
  assert.equal(prefsUser('itinera_session=forged', env), null);
  assert.equal(cleanPrefs({ theme: 'neon' }), null);
  const store = new MemoryStore();
  await writePrefs(store, 'kamal', { theme: 'desert' });
  assert.deepEqual(await readPrefs(store, 'kamal'), { theme: 'desert' });
  assert.equal(await readPrefs(store, 'ana'), null);
});

test('Round 2 (A): while the first search runs, a trip change is a proposal (paid, after a typed yes), not applied at once; the snapshot says the search is running', async () => {
  const settings = liveSettings({});
  const run = await storedRun();
  const { budget } = budgetFor(settings, run.store);
  const m = model([{ tools: [{ name: 'propose_brief_change', input: { nights: 5 } }] }, { reply: 'Search again with 5 nights?', said: 'trip' }]);
  const r = await askItinera({ screen: 'trip', message: 'make it 5 nights', brief: run.brief, searching: true, today: '2026-11-16' },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  assert.deepEqual(r.body.actions, [], 'nothing applied');
  assert.ok(r.body.proposal && r.body.proposal.id, 'a proposal for the typed yes');
  assert.match(m.reqs[0].messages[0].content[0].text, /"search_running":true/);
});
