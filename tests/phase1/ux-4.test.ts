// UX-4: UX review 4 (decision #98, docs/design/ux-review.md) and Kamal's live checks, on the server, with a scripted
// model (the model decides, code checks; no phrase rules):
//   H14 Compare / Replace under a place question are answered by code with the place they belong to (no model call);
//   H15 a replacement keeps the dates and nights unless the words move them, says the place plainly, no calendar;
//   H17 "maybe business class if it's not crazy" read by the real model as cabin business + the upgrade pref: economy;
//   M18 the yes to a place's version is the tool behind the place: no second Compare / Replace question;
//   M19 every proposal carries its tapped yes's words;
//   live "what's the total?": the bar's total is in the snapshot and its figures pass the facts check;
//   live (reopen): a traveler's picks are kept with the run, owner-only.
// No network: recorded provider answers and a scripted model; any other URL fails the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera, versionsHonest, proposalYes } from '../../lib/ask/loop.ts';
import { buildEvidence, checkParts } from '../../lib/ask/guard.ts';
import { cleanView } from '../../lib/ask/snapshot.ts';
import { readTrip } from '../../lib/intake/index.ts';
import { readPicks, writePicks } from '../../lib/picks.ts';
import { data, NOW, TODAY, budgetFor, fakeFetch, lisbonBrief, never, liveSettings, recorded } from './helpers.ts';

const TRIP = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const ON = { ITINERA_ONE_PAGE: 'true' };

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
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: s.source || 'trip' }], cites: [], change_said: s.said || 'none', ...(s.versions_said ? { versions_said: s.versions_said } : {}), ...(s.place ? { place_asked: s.place } : {}) }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, reqs };
}
const PAGE = { sections: [{ title: 'Your picks', items: [], lines: [] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: [] } };
async function ask(o: { message: string; script?: any[]; store?: MemoryStore; last?: string; view?: any; extra?: any }) {
  const settings = liveSettings({});
  const run = o.store ? { store: o.store } : await storedRun();
  const { budget } = budgetFor(settings, run.store);
  const m = model(o.script || [{ reply: 'Done.' }]);
  const view = { state: 'results', trips: [], categories: [], ...(o.view || {}) };
  const r = await askItinera({ screen: 'plans', message: o.message, run_id: TRIP, page: PAGE, view, picked: { open_step: 'flights' }, today: '2026-11-16', ...(o.last ? { last_proposal_id: o.last } : {}), ...(o.extra || {}) },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  return { r, m, store: run.store };
}
const pbc = (over: any) => ({ name: 'propose_brief_change', input: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, hotel_nights: -1, dates_asked: false, ...over } });
const REPLACE = /^Replace Lisbon with Porto, same dates \(Oct 4 – 11, 7 nights\)\? This runs a new search\.$/;

test('H14 · "what about Porto?" asks with the place attached; Compare and Replace are answered by code, no model call', async () => {
  const q = await ask({ message: 'what about Porto?', script: [{ tools: [{ name: 'versions', input: { do: 'place', add: [{ start: '', end: '', destination_city: 'Porto', cities: [], origin_city: '' }] } }] }, { reply: 'Compare Porto with your Lisbon trip, or replace it?', place: 'Porto' }] });
  assert.deepEqual(q.r.body.choices, ['Compare', 'Replace']);
  assert.deepEqual(q.r.body.place_ask, { destination_city: 'porto' }, 'the place goes with the question');
  // Compare: the Porto version's proposal, on the trip's dates, no calendar, its own Yes.
  const c = await ask({ store: q.store, message: 'Compare', extra: { tap_place: { choice: 'compare', place: q.r.body.place_ask } } });
  assert.equal(c.m.reqs.length, 0, 'answered by code: no model call');
  assert.equal(c.r.status, 200);
  assert.deepEqual(c.r.body.proposal.chips, ['Porto']);
  assert.equal(c.r.body.proposal.note, 'Add Porto to compare? This runs one more search.');
  assert.equal(c.r.body.proposal.dates, undefined);
  assert.equal(c.r.body.proposal.yes, 'Yes, add it');
  assert.match(c.r.body.parts[0].text, /^Porto on your trip's dates \(Oct 4 – 11\) would sit next to your Lisbon trip/);
  // Replace: the replacement's proposal, the same dates and nights, said plainly.
  const rp = await ask({ store: q.store, message: 'Replace', extra: { tap_place: { choice: 'replace', place: { destination_city: 'porto' } } } });
  assert.equal(rp.m.reqs.length, 0);
  assert.match(rp.r.body.proposal.note, REPLACE);
  assert.deepEqual(rp.r.body.proposal.chips, ['To Lisbon → Porto'], 'no nights change');
  assert.equal(rp.r.body.proposal.dates, undefined, 'no calendar for a place');
  assert.equal(rp.r.body.proposal.yes, 'Yes, search Porto');
  // Its yes searches exactly that: Porto, the same dates.
  const y = await ask({ store: q.store, last: rp.r.body.proposal.id, message: 'Yes, search Porto', extra: { tap_yes: true } });
  assert.equal(y.m.reqs.length, 0);
  const a = y.r.body.actions[0];
  assert.equal(a.type, 'search');
  assert.deepEqual(a.ops.map((o: any) => o.field), ['destination']);
});

test('H15 · "instead of Lisbon, Porto" with the hotel\'s nights read back as the trip\'s: the dates and nights stay, the place is said', async () => {
  // The live misreading: a destination with Lisbon's 6 hotel nights (dates_asked false: their words don't move the dates).
  const r = await ask({ message: "actually, instead of Lisbon let's do Porto", view: { stays: [{ city: 'Lisbon', nights: 6, check_in: '2027-10-05', check_out: '2027-10-11' }] }, script: [{ tools: [pbc({ destination_city: 'Porto', hotel_nights: 6 })] }, { reply: 'No new version has started. Say which dates to add.', said: 'trip', versions_said: [{ start: '2027-10-04', end: '2027-10-11' }] }] });
  const p = r.r.body.proposal;
  assert.deepEqual(p.chips, ['To Lisbon → Porto'], '7 nights stay 7');
  assert.match(p.note, REPLACE);
  assert.equal(p.dates, undefined, 'no calendar');
  const text = r.r.body.parts.map((x: any) => x.text).join(' ');
  assert.doesNotMatch(text, /No new version|which dates/);
  assert.match(text, /Porto/, 'the reply names the place');
  // When their words move the dates too (the model says so), the nights change is kept.
  const both = await ask({ message: 'instead of Lisbon, Porto, and make it 5 nights', script: [{ tools: [pbc({ destination_city: 'Porto', nights: 5, dates_asked: true })] }, { reply: 'Porto for 5 nights instead of Lisbon.', said: 'trip' }] });
  assert.deepEqual(both.r.body.proposal.chips, ['To Lisbon → Porto', '7 → 5 nights']);
  assert.match(both.r.body.proposal.note, /^Replace Lisbon with Porto, for Oct 4 – 9 \(5 nights\)\?/);
  assert.equal(versionsHonest([], { chips: ['To Lisbon → Porto'] } as any), 'To Lisbon → Porto. Nothing changes until you say yes.');
});

test('M18 · the yes that starts a place\'s version is the tool behind the place: no second Compare / Replace question', async () => {
  const first = await ask({ message: 'Porto too', script: [{ tools: [{ name: 'versions', input: { do: 'add', add: [{ start: '2027-10-04', end: '2027-10-11', destination_city: 'Porto', cities: [], origin_city: '' }] } }] }, { reply: 'I can add Porto next to this trip.', said: 'version' }] });
  const yes = await ask({ store: first.store, last: first.r.body.proposal.id, message: 'yes', script: [{ tools: [{ name: 'run_search', input: { proposal_id: first.r.body.proposal.id } }] }, { reply: 'Porto is searching next to your trip.', said: 'version', place: 'Porto' }] });
  assert.equal(yes.r.body.actions[0].type, 'versions');
  assert.equal(yes.r.body.choices, undefined, 'no question after the yes');
  assert.equal(yes.r.body.parts[0].text, 'Porto is searching next to your trip.');
  assert.equal(yes.m.reqs.length, 2, 'no retry by the place guard');
});

test('M19 · every proposal says what its tapped yes does', () => {
  const base: any = { id: 'x', chips: [], ops: [], run_id: null, at: 0, used: false };
  assert.equal(proposalYes({ ...base, kind: 'cabin', cabin: { cabin: 'business', legs: [], mode: 'compare' } }), 'Yes, check the fares');
  assert.equal(proposalYes({ ...base, kind: 'cabin', cabin: { cabin: 'business', legs: [], mode: 'version' } }), 'Yes, add it');
  assert.equal(proposalYes({ ...base, versions: [{}, {}] }), 'Yes, add them');
  assert.equal(proposalYes({ ...base, recheck: true }), 'Yes, check again');
  assert.equal(proposalYes({ ...base, ops: [{ field: 'destination', value: 'porto' }] }, data.places), 'Yes, search Porto');
  assert.equal(proposalYes({ ...base, ops: [{ field: 'dates', value: {} }], dates: { current: {}, proposed: [] } }), 'Yes, search these dates');
});

// GUARD-1 (Kamal: "don't try to control AI a lot", #57): code no longer turns the model's cabin into economy; its template
// says a maybe is the upgrade pref and no cabin, and what it reads stands.
test('H17 / GUARD-1 · the cabin is the model\'s reading: a maybe read as no cabin is economy + the upgrade pref; a cabin read stays', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const reading = (cabin: string, upgrade: boolean) => fakeFetch([{ match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = [];
    r.cabin = cabin;
    r.prefs = upgrade ? [{ name: 'upgrade', value: 'true', said: "business class if it's not crazy" }] : [];
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } }]);
  const maybe = await readTrip("From Seattle, a week in Lisbon in late February, maybe business class if it's not crazy", TODAY, { settings, budget, fetch: reading(null as any, true).fn as any, places: data.places, config: data.config });
  assert.equal(maybe.brief.cabin.value, 'economy', 'the soft wish is compared, not searched');
  assert.equal(maybe.brief.prefs.upgrade_interest.value, true);
  const judged = await readTrip("From Seattle, a week in Lisbon in late February, maybe business class if it's not crazy", TODAY, { settings, budget, fetch: reading('business', true).fn as any, places: data.places, config: data.config });
  assert.equal(judged.brief.cabin.value, 'business', 'the model judged it a cabin: code does not override it');
  const firm = await readTrip('From Seattle, a week in Lisbon in late February, we fly business', TODAY, { settings, budget, fetch: reading('business', false).fn as any, places: data.places, config: data.config });
  assert.equal(firm.brief.cabin.value, 'business', 'a firm ask stays');
});

test('Live · "what\'s the total?": the bar\'s total is in the snapshot, and the reply\'s figures from it pass the facts check', async () => {
  const total = { total: 2813, total_per_person: 1406, party: 2, covers: 'flights + 7 nights hotels, incl. taxes', parts: [{ what: 'Flight Seattle → Porto', price: 1180.4 }, { what: 'Pestana (4 nights)', price: 381.25 }] };
  assert.deepEqual(cleanView({ state: 'plan', trips: [], categories: [], total })!.total, total);
  const r = await ask({ message: "what's the total?", view: { total }, script: [{ reply: 'Your total is $2,813 for 2 ($1,406 each): flights + 7 nights hotels, incl. taxes.', source: 'our_data' }] });
  const snap = JSON.parse(r.m.reqs[0].messages[0].content[0].text.replace(/^Snapshot of the traveler's screen:\n/, ''));
  assert.equal(snap.your_total.total, 2813);
  assert.equal(r.r.body.parts[0].text, 'Your total is $2,813 for 2 ($1,406 each): flights + 7 nights hotels, incl. taxes.', 'not dropped by the guard');
  // The guard on its own: the bar's figures are vouched; a figure that isn't anywhere is still left out.
  const ev = buildEvidence({ your_total: total }, [], "what's the total?");
  assert.equal(checkParts([{ text: 'Your total is $2,813 for 2 ($1,406 each).', source: 'our_data' }], ev).dropped, 0);
  assert.equal(checkParts([{ text: 'Your total is $3,999 for 2.', source: 'our_data' }], ev).dropped, 1);
});

test('Live · reopen: the traveler\'s picks are kept with the run, owner-only, newest wins', async () => {
  const { store } = await storedRun();
  const picks = { f: ['ow-a', 'ow-b', 'premium_economy:ow-c'], s: ['lis-x', 'opo-y'], cabin: null };
  assert.equal((await writePicks(store, 'kamal', TRIP, { picks, at: NOW })).body.kept, true);
  assert.deepEqual((await readPicks(store, 'kamal', TRIP)).body.picks, { f: picks.f, s: picks.s });
  assert.equal((await readPicks(store, 'someone', TRIP)).body.picks, null, 'another traveler has none of them');
  assert.equal((await readPicks(store, null, TRIP)).status, 401);
  assert.equal((await writePicks(store, 'kamal', TRIP, { picks: { f: 'x', s: 'y' }, at: NOW - 1000 })).body.kept, false, 'an older copy never wins');
  assert.equal((await writePicks(store, 'kamal', TRIP, { picks: { f: '<b>', s: 'y' } })).status, 400);
});
