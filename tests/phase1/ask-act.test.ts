// Kamal (2026-11-22): "can you make the AI do literally anything. start over the search, go back one or
// multiple steps in search, or anything in the page." One generic ability, act, on any control the page drew
// (src/ui/act.js: ref, kind, label, state, effect), next to the tools that carry meaning. Stubbed model turns:
// phrase → the tool the model would call → the code-made action, or a refusal the model can relay. Code
// checks, never trust: the ref is on the page now and enabled; paid → the proposal path (a typed yes);
// destructive → a yes to the question (confirm_id); another site → only when the traveler asked for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera, NOT_CHANGED_TEXT, changeBacked } from '../../lib/ask/loop.ts';
import { askTools, askSystemPrompt } from '../../lib/ask/schema.ts';
import { cleanControls, controlsDigest, cleanView } from '../../lib/ask/snapshot.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const ID = '11111111-2222-4333-8444-555555555555';
const OTHER = '33333333-4444-4555-8666-777777777777';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = new Date(NOW).toISOString().slice(0, 10);

async function oneCity(store = new MemoryStore(), id = ID) {
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => id }, () => {});
  return { store, brief };
}

const DEFAULTS: Record<string, any> = { go_to: { view: '' }, act: { confirm_id: '', asked: '' } };
function model(script: any[]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    reqs.push(JSON.parse(init.body));
    const s = script[Math.min(i++, script.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: { ...(DEFAULTS[t.name] || {}), ...t.input } })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: s.source || 'trip' }], cites: [], change_said: s.said || 'none', heard: 'change' }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs };
}

/** Controls as the page sends them (src/ui/act.js pageControls), one per kind and effect. */
const C = {
  seeAll: { ref: 'b0seeal', kind: 'button', label: 'See all 10 flights', where: 'Choose your flight', state: ['collapsed'] },
  details2: { ref: 'b0detl2', kind: 'button', label: 'Details: Hotel Rua Nova', where: 'Choose your hotel' },
  cmp1: { ref: 'c0cmp01', kind: 'checkbox', label: 'Compare Casa Graça, $726', where: 'Choose your hotel' },
  cmp2: { ref: 'c0cmp02', kind: 'checkbox', label: 'Compare Pensão Rossio, $774', where: 'Choose your hotel' },
  radio: { ref: 'r0hotel', kind: 'radio', label: 'Pensão Rossio', where: 'Choose your hotel' },
  sort: { ref: 's0sortb', kind: 'select', label: 'Sort hotels', where: 'All hotels', options: ['Recommended', 'Price', 'Rating'], state: ['value: Recommended'] },
  box: { ref: 'i0filtr', kind: 'input', label: 'Find a hotel by name', where: 'All hotels' },
  tab: { ref: 't0toprt', kind: 'tab', label: 'Top rated · 2', where: 'Hotel categories' },
  fold: { ref: 'd0costs', kind: 'disclosure', label: 'Price breakdown', where: 'Your plan', state: ['closed'] },
  row: { ref: 'r0maprw', kind: 'row', label: 'Casa Graça, Graça, $726', where: 'Map' },
  link: { ref: 'l0trips', kind: 'link', label: 'Your trips', where: 'Site' },
  off: { ref: 'b0revie', kind: 'button', label: 'See your plan →', where: 'Your selection', state: ['disabled'] },
  recheck: { ref: 'b0rechk', kind: 'button', label: 'Check prices again →', where: 'Your plan', effect: 'paid' },
  remove: { ref: 'b0remov', kind: 'button', label: 'Remove Seattle → Lisbon', where: 'Your trips', effect: 'confirm' },
  clear: { ref: 'b0clear', kind: 'button', label: 'Clear all', where: 'Your trips', effect: 'confirm' },
  signout: { ref: 'b0signo', kind: 'button', label: 'Sign out', where: 'Site', effect: 'confirm' },
  maps: { ref: 'l0gmaps', kind: 'link', label: 'Map: where Casa Graça is, and Chiado. Opens Google Maps.', where: 'Choose your hotel', effect: 'external' },
  tick1: { ref: 'c0trip1', kind: 'checkbox', label: 'Compare Seattle → Lisbon', where: 'Your trips' },
  tick2: { ref: 'c0trip2', kind: 'checkbox', label: 'Compare Seattle → Lisbon → Porto', where: 'Your trips' },
};
const ALL = Object.values(C);
const pageWith = (controls: any[] = ALL) => ({ sections: [{ title: 'Your picks', items: [], lines: ['Flights · Lisbon hotel · Your plan'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: ['flights-all', 'hotels-all'] }, controls });
const view = (state: string, extra: any = {}) => ({ state, trips: [], categories: [], ...extra });

async function ask(o: { message: string; script: any[]; screen?: string; page?: any; view?: any; last_proposal_id?: string; last_confirm_id?: string; store?: MemoryStore; run?: boolean }) {
  const settings = liveSettings({});
  const made = o.store ? { store: o.store } : await oneCity();
  const { budget } = budgetFor(settings, made.store);
  const m = model(o.script);
  const r = await askItinera({ screen: o.screen || 'plans', message: o.message, run_id: o.run === false ? undefined : ID, page: o.page || pageWith(), view: o.view || view('results'), last_proposal_id: o.last_proposal_id, last_confirm_id: o.last_confirm_id, today: '2026-11-16' },
    { settings, budget, store: made.store, fetch: m.fn as any, sources: { sample: false }, data, env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  return { r, m, store: made.store };
}
const lastToolResult = (m: any) => JSON.stringify(m.reqs[1].messages.at(-1).content);

// ---- The tool, the snapshot, the prompt -----------------------------------------------------------------

test('act: one tool on the one page (not strict, checked in code); its description names the guards; the snapshot lists the controls by ref', async () => {
  const t = askTools({ onePage: true }).find((x) => x.name === 'act');
  assert.ok(t && t.strict === false);
  assert.match(t.description, /\{paid\}.*run_search/);
  assert.match(t.description, /\{confirm\}.*confirm_id/);
  assert.match(t.description, /\{external\}/);
  assert.ok(!askTools().some((x) => x.name === 'act'), 'flag off: no act');
  assert.match(askSystemPrompt({ onePage: true }), /act on a control from controls/);
  assert.match(askSystemPrompt({ onePage: true }), /"Start the search over".*recheck.*not "start over"/);
  const { m } = await ask({ message: 'what can I do here?', script: [{ reply: 'Anything on the page.' }] });
  const snap = m.reqs[0].messages[0].content[0].text;
  assert.match(snap, /"controls":\{/);
  assert.match(snap, /b0seeal button: See all 10 flights \[collapsed\]/);
  assert.match(snap, /b0rechk button: Check prices again → \{paid\}/);
  assert.match(snap, /s0sortb select: Sort hotels \[value: Recommended\] \(options: Recommended \| Price \| Rating\)/);
  assert.match(snap, /act: anything else on the page by its ref/);
});

test('act: the controls from the browser are checked (refs, kinds, plain text, a cap); unknown fields dropped', () => {
  const out = cleanControls([
    { ref: 'b0seeal', kind: 'button', label: '<b>See</b> all', evil: 1 },
    { ref: 'nope', kind: 'button', label: 'x' },
    { ref: 'b0seeal', kind: 'button', label: 'dupe' },
    { ref: 'x0slidr', kind: 'slider', label: 'unknown kind' },
    { ref: 'b0paid1', kind: 'button', label: 'Pay', effect: 'paid', state: ['disabled', 5] },
  ]);
  assert.deepEqual(out, [{ ref: 'b0seeal', kind: 'button', label: 'b See /b all' }, { ref: 'b0paid1', kind: 'button', label: 'Pay', state: ['disabled'], effect: 'paid' }]);
  assert.equal(cleanControls(Array.from({ length: 300 }, (_, i) => ({ ref: `b${String(i).padStart(6, '0')}`, kind: 'button', label: `B ${i}` }))).length, 160);
  const d = controlsDigest([{ ref: 'b0seeal', kind: 'button', label: 'See all', where: 'Flights' }]);
  assert.deepEqual(d, { Flights: ['b0seeal button: See all'] });
});

// ---- One eval per element kind --------------------------------------------------------------------------

const KIND_EVALS: [string, string, any, any][] = [
  ['button', 'show me all the flights', { ref: C.seeAll.ref, op: 'click' }, 'Pressed See all 10 flights'],
  ['button (another hotel\'s details)', 'open the second hotel\'s details', { ref: C.details2.ref, op: 'click' }, 'Pressed Details: Hotel Rua Nova'],
  ['checkbox', 'tick Casa Graça to compare', { ref: C.cmp1.ref, op: 'toggle' }, 'Switched Compare Casa Graça, $726'],
  ['radio', 'pick Pensão Rossio', { ref: C.radio.ref, op: 'click' }, 'Pressed Pensão Rossio'],
  ['select', 'sort the hotels by price', { ref: C.sort.ref, op: 'select', value: 'Price' }, 'Picked "Price" in Sort hotels'],
  ['input', 'find the Rossio hotel', { ref: C.box.ref, op: 'type', value: 'Rossio' }, 'Typed "Rossio" in Find a hotel by name'],
  ['tab', 'the top rated ones', { ref: C.tab.ref, op: 'click' }, 'Pressed Top rated · 2'],
  ['disclosure', 'open the price breakdown', { ref: C.fold.ref, op: 'toggle' }, 'Switched Price breakdown'],
  ['row', 'the Casa Graça on the map', { ref: C.row.ref, op: 'click' }, 'Pressed Casa Graça, Graça, $726'],
  ['link (inside Itinera)', 'go to my trips page', { ref: C.link.ref, op: 'open' }, 'Opened Your trips'],
];
for (const [kind, message, step, what] of KIND_EVALS) {
  test(`act eval · ${kind} · "${message}"`, async () => {
    const { r, m, store } = await ask({ message, script: [{ tools: [{ name: 'act', input: { steps: [{ value: '', ...step }] } }] }, { reply: 'Done.', said: 'act' }] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.actions.map((a: any) => [a.type, a.steps.map((x: any) => [x.ref, x.op, x.value])]), [['act', [[step.ref, step.op, step.value || '']]]]);
    assert.equal(r.body.actions[0].what, what);
    assert.equal(r.body.actions[0].paid, undefined);
    assert.equal(r.body.parts[0].text, 'Done.', 'the reply stands (a tool did it)');
    for (const c of m.calls) assert.equal(c.url, ANTHROPIC);
    assert.equal(await store.getCounter(`searches_${DAY}`), 1, 'no search from act');
  });
}

test('act eval · "compare the two cheapest hotels": two ticks in one act; a fourth step is refused', async () => {
  const { r } = await ask({ message: 'compare the two cheapest hotels', script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.cmp1.ref, op: 'toggle', value: '' }, { ref: C.cmp2.ref, op: 'toggle', value: '' }] } }] }, { reply: 'Comparing them now.', said: 'act' }] });
  assert.deepEqual(r.body.actions[0].steps.map((x: any) => x.ref), [C.cmp1.ref, C.cmp2.ref]);
  const four = await ask({ message: 'tick them all', script: [{ tools: [{ name: 'act', input: { steps: [C.cmp1, C.cmp2, C.tick1, C.tick2].map((x) => ({ ref: x.ref, op: 'toggle', value: '' })) } }] }, { reply: 'At most three at a time.' }] });
  assert.deepEqual(four.r.body.actions, []);
  assert.match(lastToolResult(four.m), /At most 3 steps/);
});

// ---- Refusals: code checks, never trust ----------------------------------------------------------------

test('act refusals: a ref that is gone, a disabled control, an op that does not fit, an option not listed; nothing happens', async () => {
  const cases: [any, RegExp][] = [
    [{ ref: 'b9gone9', op: 'click', value: '' }, /no control \W+b9gone9\W+ on the page now/],
    [{ ref: C.off.ref, op: 'click', value: '' }, /disabled on the page/],
    [{ ref: C.seeAll.ref, op: 'type', value: 'x' }, /is a button: op click/],
    [{ ref: C.sort.ref, op: 'select', value: 'Cheapest first' }, /not one of the options/],
  ];
  for (const [step, why] of cases) {
    const { r, m } = await ask({ message: 'do it', script: [{ tools: [{ name: 'act', input: { steps: [step] } }] }, { reply: 'I could not do that.' }] });
    assert.deepEqual(r.body.actions, [], JSON.stringify(step));
    assert.match(lastToolResult(m), why);
    assert.ok(r.log.calls.some((c: any) => c.name === 'act' && !c.ok));
  }
  // No controls sent (an older page): refused in words.
  const bare = await ask({ message: 'press it', page: { ...pageWith([]), controls: [] }, script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.seeAll.ref, op: 'click', value: '' }] } }] }, { reply: 'Not here.' }] });
  assert.match(lastToolResult(bare.m), /did not send its controls/);
  // A reply that claims a press with no tool behind it gets the honest line (G2b).
  const claim = await ask({ message: 'show me all the flights', script: [{ reply: 'I opened all the flights.', said: 'act' }] });
  assert.equal(claim.r.body.parts[0].text, NOT_CHANGED_TEXT);
  assert.ok(changeBacked('go', [{ type: 'act' }], false), 'act backs a reply that says the page moved');
  assert.ok(!changeBacked('search', [{ type: 'act' }], false), 'a free act never backs "searched"');
  assert.ok(changeBacked('search', [{ type: 'act', paid: true }], false));
});

test('act · paid ("check the prices again" by its button): a proposal, nothing done; no yes → run_search refused; the typed yes → the page presses it', async () => {
  const { store } = await oneCity();
  const base = await store.getCounter(`searches_${DAY}`);
  const p = await ask({ store, message: 'press check prices again', script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.recheck.ref, op: 'click', value: '' }] } }] }, { reply: 'That uses one of today\'s searches. Go ahead?', said: 'trip' }] });
  assert.deepEqual(p.r.body.actions, [], 'nothing pressed before the yes');
  assert.deepEqual(p.r.body.proposal.chips, ['Check prices again → (uses one of today\'s searches)']);
  // Without the previous reply's proposal (a new message, or the model guessing), run_search refuses.
  const early = await ask({ store, message: 'yes', last_proposal_id: '', script: [{ tools: [{ name: 'run_search', input: { proposal_id: p.r.body.proposal.id } }] }, { reply: 'Checking now.', said: 'search' }] });
  assert.deepEqual(early.r.body.actions, []);
  assert.equal(early.r.body.parts[0].text, NOT_CHANGED_TEXT, 'never "checking now" without the search');
  const yes = await ask({ store, message: 'yes please', last_proposal_id: p.r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: p.r.body.proposal.id } }] }, { reply: 'Checking the prices again now.', said: 'search' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => [a.type, a.paid, a.steps[0].ref]), [['act', true, C.recheck.ref]]);
  assert.equal(yes.r.body.parts[0].text, 'Checking the prices again now.');
  assert.equal((await store.getCounter(`searches_${DAY}`)) - base, 0, 'the page runs its own search after the press');
  // A paid control mixed with another step is refused (it goes alone).
  const mixed = await ask({ store, message: 'both', script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.seeAll.ref, op: 'click', value: '' }, { ref: C.recheck.ref, op: 'click', value: '' }] } }] }, { reply: 'One at a time.' }] });
  assert.match(lastToolResult(mixed.m), /goes alone/);
});

test('act · destructive ("remove this trip"): asks first, nothing removed; "no" removes nothing; "yes" → confirmed; a stale or guessed confirm is refused', async () => {
  const { store } = await oneCity();
  const trips = view('page', { page: 'your_trips' });
  const q = await ask({ store, message: 'remove this trip', view: trips, script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.remove.ref, op: 'click', value: '' }] } }] }, { reply: 'Remove your Seattle → Lisbon trip from Your trips?' }] });
  assert.deepEqual(q.r.body.actions, []);
  assert.ok(q.r.body.confirm && /^[0-9a-f-]{36}$/.test(q.r.body.confirm.id));
  assert.equal(q.r.body.confirm.what, 'Remove Seattle → Lisbon');
  const no = await ask({ store, message: 'no', view: trips, last_confirm_id: q.r.body.confirm.id, script: [{ reply: 'Alright, it stays.' }] });
  assert.deepEqual(no.r.body.actions, []);
  // Without the previous reply's question, a confirm_id is refused (the model can't confirm on its own).
  const guess = await ask({ store, message: 'yes', view: trips, last_confirm_id: '', script: [{ tools: [{ name: 'act', input: { steps: [], confirm_id: q.r.body.confirm.id } }] }, { reply: 'Removed.', said: 'act' }] });
  assert.deepEqual(guess.r.body.actions, []);
  assert.equal(guess.r.body.parts[0].text, NOT_CHANGED_TEXT);
  const yes = await ask({ store, message: 'yes, remove it', view: trips, last_confirm_id: q.r.body.confirm.id, script: [{ tools: [{ name: 'act', input: { steps: [], confirm_id: q.r.body.confirm.id } }] }, { reply: 'Removed it from Your trips.', said: 'act' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => [a.type, a.confirmed, a.steps[0].ref]), [['act', true, C.remove.ref]]);
  // Once only.
  const again = await ask({ store, message: 'yes', view: trips, last_confirm_id: q.r.body.confirm.id, script: [{ tools: [{ name: 'act', input: { steps: [], confirm_id: q.r.body.confirm.id } }] }, { reply: 'Done.' }] });
  assert.match(lastToolResult(again.m), /already done/);
  // The control gone from the page by the time of the yes: nothing done.
  const q2 = await ask({ store, message: 'clear the whole list', view: trips, script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.clear.ref, op: 'click', value: '' }] } }] }, { reply: 'Clear all your trips?' }] });
  const gone = await ask({ store, message: 'yes', view: trips, page: pageWith(ALL.filter((x) => x !== C.clear)), last_confirm_id: q2.r.body.confirm.id, script: [{ tools: [{ name: 'act', input: { steps: [], confirm_id: q2.r.body.confirm.id } }] }, { reply: 'Cleared.' }] });
  assert.deepEqual(gone.r.body.actions, []);
  assert.match(lastToolResult(gone.m), /not on the page any more/);
});

test('act · "sign me out": go_to sign_out asks first (the Sign out control); the yes signs out', async () => {
  const { store } = await oneCity();
  const q = await ask({ store, message: 'sign me out', script: [{ tools: [{ name: 'go_to', input: { place: 'sign_out' } }] }, { reply: 'Sign out of Itinera?' }] });
  assert.deepEqual(q.r.body.actions, []);
  assert.equal(q.r.body.confirm.what, 'Sign out');
  const yes = await ask({ store, message: 'yes', last_confirm_id: q.r.body.confirm.id, script: [{ tools: [{ name: 'act', input: { steps: [], confirm_id: q.r.body.confirm.id } }] }, { reply: 'Signing you out.', said: 'act' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => [a.type, a.confirmed, a.steps[0].ref]), [['act', true, C.signout.ref]]);
});

test('act · a link that leaves Itinera: only when their words asked for it (copied, checked in code); new tab', async () => {
  const no = await ask({ message: 'is Casa Graça near the tram?', script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.maps.ref, op: 'open', value: '' }], asked: 'open google maps' } }] }, { reply: 'It is a short walk.' }] });
  assert.deepEqual(no.r.body.actions, [], 'never opened on its own');
  assert.match(lastToolResult(no.m), /only when the traveler asked/);
  const yes = await ask({ message: 'Open Google Maps for Casa Graça please', script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.maps.ref, op: 'open', value: '' }], asked: 'open google maps' } }] }, { reply: 'Opened Google Maps in a new tab.', said: 'act' }] });
  assert.deepEqual(yes.r.body.actions.map((a: any) => [a.type, a.external, a.steps[0].ref]), [['act', true, C.maps.ref]]);
  const click = await ask({ message: 'open google maps', script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.maps.ref, op: 'click', value: '' }], asked: 'open google maps' } }] }, { reply: 'x' }] });
  assert.match(lastToolResult(click.m), /takes op open/);
});

test('act · compare two saved trips (Your trips): two ticks', async () => {
  const { r } = await ask({ message: 'compare my two trips', view: view('page', { page: 'your_trips' }), script: [{ tools: [{ name: 'act', input: { steps: [{ ref: C.tick1.ref, op: 'toggle', value: '' }, { ref: C.tick2.ref, op: 'toggle', value: '' }] } }] }, { reply: 'Comparing your two trips below the list.', said: 'act' }] });
  assert.deepEqual(r.body.actions[0].steps.map((x: any) => x.ref), [C.tick1.ref, C.tick2.ref]);
});

// ---- Multi-step navigation (go_to back, a saved trip then its step) ---------------------------------------

const TRAIL = [{ place: 'flights', label: 'the flights' }, { place: 'hotel_lisbon', label: 'the Lisbon hotel' }, { place: 'plan', label: 'your plan' }];

test('go_to back on a trip: the journey\'s steps (plan → flights); "go back" one; more than there are stops at the flights (BACK-1)', async () => {
  const two = await ask({ message: 'go back two steps', view: view('plan', { trail: TRAIL }), script: [{ tools: [{ name: 'go_to', input: { place: 'back', view: '2' } }] }, { reply: 'Back to the flights.', said: 'go' }] });
  assert.deepEqual(two.r.body.actions.map((a: any) => [a.type, a.place, a.back, a.what]), [['go', 'flights', undefined, 'Back to the flights']]);
  const one = await ask({ message: 'go back', view: view('plan', { trail: TRAIL }), script: [{ tools: [{ name: 'go_to', input: { place: 'back', view: '' } }] }, { reply: 'Back to the Lisbon hotel.', said: 'go' }] });
  assert.deepEqual(one.r.body.actions.map((a: any) => [a.place, a.what]), [['hotel_lisbon', 'Back to the Lisbon hotel']]);
  const far = await ask({ message: 'go back five steps', view: view('plan', { trail: TRAIL }), script: [{ tools: [{ name: 'go_to', input: { place: 'back', view: '5' } }] }, { reply: 'Back to the flights, the first step.', said: 'go' }] });
  assert.deepEqual(far.r.body.actions.map((a: any) => a.place), ['flights']);
  assert.match(lastToolResult(far.m), /The flights are the first step of this trip, so the page stopped there/);
  // Off the trip (Your trips), the page\'s own trail is still the way back.
  const off = await ask({ message: 'go back', view: view('page', { page: 'your_trips', trail: [...TRAIL, { place: 'your_trips', label: 'Your trips' }] }), script: [{ tools: [{ name: 'go_to', input: { place: 'back', view: '' } }] }, { reply: 'Back to your plan.', said: 'go' }] });
  assert.deepEqual(off.r.body.actions.map((a: any) => [a.place, a.back]), [['plan', 1]]);
  // The trail is what the page sent, checked (short plain values, the last 8).
  const v = cleanView({ state: 'results', trips: [], categories: [], trail: [...TRAIL, { place: '<script>', label: 'x' }, { place: 'trip_x', label: 'y'.repeat(200) }] });
  assert.equal(v!.trail!.length, 4);
  assert.equal(v!.trail![3].label.length, 60);
  const now = two.m.reqs[0].messages[0].content[0].text;
  assert.match(now, /go_to back \(view: how many steps, default 1\): back along this trip's steps \(the Lisbon hotel ← the flights\), stopping at the flights; only go_to start leaves the trip/);
  assert.doesNotMatch(now, /where they were before/);
});

test('"open my Lisbon trip from last week and show the hotel": go_to trip_<id>, then that trip\'s hotel step in the same reply (checked against that trip)', async () => {
  const store = new MemoryStore();
  await oneCity(store, ID);
  await oneCity(store, OTHER);
  const trips = view('empty', { trips: [{ id: OTHER, title: 'Seattle → Lisbon', when: 'searched Nov 15' }] });
  const { r, m } = await ask({ store, run: false, screen: 'home', message: 'open my Lisbon trip from last week and show the hotel', view: trips, page: { sections: [], in_view: null }, script: [{ tools: [{ name: 'go_to', input: { place: `trip_${OTHER}` } }, { name: 'go_to', input: { place: 'hotel_lisbon' } }] }, { reply: 'Here is your Lisbon trip, on its hotel step.', said: 'go' }] });
  assert.deepEqual(r.body.actions.map((a: any) => [a.type, a.place]), [['go', `trip_${OTHER}`], ['go', 'hotel_lisbon']]);
  assert.match(m.reqs[0].messages[0].content[0].text, /searched Nov 15/, 'the model sees when each saved trip was searched');
  // A step that trip does not have is still refused.
  const bad = await ask({ store, run: false, screen: 'home', message: 'open my Lisbon trip and show the Porto hotel', view: trips, page: { sections: [], in_view: null }, script: [{ tools: [{ name: 'go_to', input: { place: `trip_${OTHER}` } }, { name: 'go_to', input: { place: 'hotel_porto' } }] }, { reply: 'That trip has no Porto hotel.' }] });
  assert.deepEqual(bad.r.body.actions.map((a: any) => a.place), [`trip_${OTHER}`]);
});

test('"start the search over" is the same trip searched again (a proposal, after a yes); "start over" is the first page (free)', async () => {
  const { store } = await oneCity();
  const base = await store.getCounter(`searches_${DAY}`);
  const again = await ask({ store, message: 'start the search over', script: [{ tools: [{ name: 'propose_brief_change', input: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, seats: 'unchanged', recheck: true } }] }, { reply: 'Search the same trip again? It uses one of today\'s searches.', said: 'trip' }] });
  assert.deepEqual(again.r.body.actions, []);
  assert.deepEqual(again.r.body.proposal.chips, ['Same trip, prices checked again']);
  const fresh = await ask({ store, message: 'start over', script: [{ tools: [{ name: 'go_to', input: { place: 'start' } }] }, { reply: 'A fresh start.', said: 'go' }] });
  assert.deepEqual(fresh.r.body.actions.map((a: any) => [a.type, a.place]), [['go', 'start']]);
  assert.equal((await store.getCounter(`searches_${DAY}`)) - base, 0);
  // Unclear: the model asks (no tool, nothing changes).
  const which = await ask({ store, message: 'start again', script: [{ reply: 'Search this trip again, or start a new one from the first page?' }] });
  assert.deepEqual(which.r.body.actions, []);
  assert.equal(which.r.body.proposal, null);
});

test('"remove this trip" from the trip itself: go_to your_trips with then; the page asks again with that page\'s controls (continuing); the Remove asks first', async () => {
  const { store } = await oneCity();
  const go = await ask({ store, message: 'remove this trip', page: pageWith(ALL.filter((x) => x.where !== 'Your trips')), script: [{ tools: [{ name: 'go_to', input: { place: 'your_trips', then: 'remove the Seattle → Lisbon trip' } }] }, { reply: 'Opening Your trips.', said: 'go' }] });
  assert.deepEqual(go.r.body.actions.map((a: any) => [a.type, a.place, a.then]), [['go', 'your_trips', 'remove the Seattle → Lisbon trip']]);
  assert.match(lastToolResult(go.m), /then you get its controls to finish/);
  // The page's second request: same words, the new page's controls, and what is left.
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, store);
  const m = model([{ tools: [{ name: 'act', input: { steps: [{ ref: C.remove.ref, op: 'click', value: '' }] } }] }, { reply: 'Remove your Seattle → Lisbon trip from Your trips?' }]);
  const r = await askItinera({ screen: 'plans', message: 'remove this trip', run_id: ID, page: pageWith(), view: view('page', { page: 'your_trips' }), continuing: 'remove the Seattle → Lisbon trip', today: '2026-11-16' }, { settings, budget, store, fetch: m.fn as any, sources: { sample: false }, data, env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  assert.match(JSON.stringify(m.reqs[0].messages[0].content), /The page has just moved there for them.*Finish what is left.*remove the Seattle → Lisbon trip/);
  assert.deepEqual(r.body.actions, [], 'nothing removed before the yes');
  assert.equal(r.body.confirm.what, 'Remove Seattle → Lisbon');
});
