// UX-2: UX review 2's chat findings on the server (decision #98, docs/design/ux-review.md), with a scripted model
// (the model decides, code checks; no phrase rules) and decision #101 (nights: hotel nights by default, the AI judges).
//   H6  a follow-up ("and the week after too") joins the versions still waiting for a yes: one proposal names both, the
//       yes starts exactly those, and a reply that claims more than was started is caught (once more, then code's words);
//   H7  the snapshot is this trip's only, with the nights at the hotel the page shows; "the week after" proposes a version
//       on a 2-city trip with no typed dates;
//   H9  the trip check says when the open question promised the search (its answer is the go-ahead), never a phrase;
//   M10 the proposal's own line: what a yes adds beside the trip and what it runs, no quota while many are left;
//   #101 "make it 5 days" (days away) and "5 nights in Lisbon" (nights at the hotel, from the day they land) are both
//       the model's to read; code does the dates.
// No network: recorded provider answers and a scripted model; any other URL fails the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera, versionsBacked, versionsHonest } from '../../lib/ask/loop.ts';
import { askSnapshot, cleanTripCheck, cleanView, pageNow, briefFacts } from '../../lib/ask/snapshot.ts';
import { askSystemPrompt, askTools, askReplySchema } from '../../lib/ask/schema.ts';
import { hotelNightsInput } from '../../lib/ask/tools.ts';
import { versionsAsk } from '../../src/ui/versions.js';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const TRIP = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const HOTEL_CHIPS = ['7 → 6 nights']; // #101: 5 nights at the hotel after a next-day landing = 6 nights away
const ON = { ITINERA_ONE_PAGE: 'true' };

async function storedRun(store = new MemoryStore()) {
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => TRIP }, () => {});
  return { store, brief };
}
/** A scripted model: each step is a tool call (tools) or a reply (reply, said, versions_said). */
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
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: 'trip' }], cites: [], change_said: s.said || 'none', ...(s.versions_said ? { versions_said: s.versions_said } : {}), ...(s.choices ? { choices: s.choices } : {}) }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs };
}
const PAGE = { sections: [{ title: 'Your picks', items: [], lines: [] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: [] } };
async function ask(o: { message: string; script: any[]; store?: MemoryStore; last?: string; view?: any }) {
  const settings = liveSettings({});
  const run = o.store ? { store: o.store } : await storedRun();
  const { budget } = budgetFor(settings, run.store);
  const m = model(o.script);
  const view = { state: 'results', trips: [], categories: [], ...(o.view || {}) };
  const r = await askItinera({ screen: 'plans', message: o.message, run_id: TRIP, page: PAGE, view, picked: { open_step: 'flights' }, today: '2026-11-16', ...(o.last ? { last_proposal_id: o.last } : {}) },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  return { r, m, store: run.store };
}
const add = (...items: any[]) => ({ name: 'versions', input: { do: 'add', add: items } });
const snapOf = (m: any, i = 0) => JSON.parse(m.reqs[i].messages[0].content[0].text.replace(/^Snapshot of the traveler's screen:\n/, ''));
const lastResult = (m: any, i: number) => JSON.parse(m.reqs[i].messages.at(-1).content[0].content);

// ---- H6: the versions waiting for a yes accumulate; the yes starts exactly those ---------------------------

test('H6 · "3 days earlier", then "and the week after too": one proposal names both; the yes starts both, no more', async () => {
  // The trip on screen is Oct 4 – 11 2027 (helpers.lisbonBrief).
  const first = await ask({ message: 'what if we leave 3 days earlier?', script: [{ tools: [add({ start: '2027-10-01', end: '2027-10-08' })] }, { reply: 'I can add Oct 1 – 8 next to this trip.', said: 'version', versions_said: [{ start: '2027-10-01', end: '2027-10-08' }] }] });
  assert.deepEqual(first.r.body.proposal.chips, ['Oct 1 – 8, 3 days earlier']);
  assert.equal(first.r.body.proposal.note, 'Add Oct 1 – 8 to compare? This runs one more search.', 'M10: no "search again", no quota while many are left');
  // The follow-up: the model names only the new one; code keeps the one waiting for the yes.
  const second = await ask({ store: first.store, last: first.r.body.proposal.id, message: 'and the week after too', script: [{ tools: [add({ start: '2027-10-11', end: '2027-10-18' })] }, { reply: 'I can add both next to this trip: Oct 1 – 8 and Oct 11 – 18.', said: 'version', versions_said: [{ start: '2027-10-01', end: '2027-10-08' }, { start: '2027-10-11', end: '2027-10-18' }] }] });
  const snap = snapOf(second.m);
  assert.deepEqual(snap.waiting_for_yes.map((w: any) => w.dates), ['2027-10-01 to 2027-10-08'], 'the model sees what waits for the yes');
  assert.deepEqual(second.r.body.proposal.chips, ['Oct 1 – 8, 3 days earlier', 'Oct 11 – 18, the week after'], 'one proposal names both');
  assert.equal(second.r.body.proposal.note, 'Add Oct 1 – 8 and Oct 11 – 18 to compare? This runs 2 more searches.');
  assert.deepEqual(lastResult(second.m, 1).kept_waiting, ['Oct 1 – 8']);
  // "yes, both": both start, and the reply may say so.
  const yes = await ask({ store: second.store, last: second.r.body.proposal.id, message: 'yes, both', script: [{ tools: [{ name: 'run_search', input: { proposal_id: second.r.body.proposal.id } }] }, { reply: 'Started both: Oct 1 – 8 and Oct 11 – 18, next to your trip.', said: 'search', versions_said: [{ start: '2027-10-01', end: '2027-10-08' }, { start: '2027-10-11', end: '2027-10-18' }] }] });
  const a = yes.r.body.actions.find((x: any) => x.type === 'versions');
  assert.deepEqual(a.add.map((v: any) => [v.start, v.end]), [['2027-10-01', '2027-10-08'], ['2027-10-11', '2027-10-18']], 'exactly the two the proposal named');
  assert.equal(yes.r.body.parts[0].text, 'Started both: Oct 1 – 8 and Oct 11 – 18, next to your trip.');
  assert.equal(yes.r.log.unbacked, undefined);
});

test('H6 · "instead" replaces what waits (keep_waiting false); a batch over 3 is refused in words, nothing kept', async () => {
  const first = await ask({ message: 'what if we leave 3 days earlier?', script: [{ tools: [add({ start: '2027-10-01', end: '2027-10-08' })] }, { reply: 'Oct 1 – 8?', said: 'version' }] });
  const swap = await ask({ store: first.store, last: first.r.body.proposal.id, message: 'no, the week after instead', script: [{ tools: [{ name: 'versions', input: { do: 'add', add: [{ start: '2027-10-11', end: '2027-10-18' }], keep_waiting: false } }] }, { reply: 'Oct 11 – 18 then.', said: 'version' }] });
  assert.deepEqual(swap.r.body.proposal.chips, ['Oct 11 – 18, the week after'], 'the model read "instead": the waiting one goes');
  // Three waiting + one more is over one yes's batch: refused, the model asks which.
  const three = await ask({ message: 'compare three dates', script: [{ tools: [add({ start: '2027-09-27', end: '2027-10-04' }, { start: '2027-10-01', end: '2027-10-08' }, { start: '2027-10-11', end: '2027-10-18' })] }, { reply: 'Three dates?', said: 'version' }] });
  const four = await ask({ store: three.store, last: three.r.body.proposal.id, message: 'and two weeks after too', script: [{ tools: [add({ start: '2027-10-18', end: '2027-10-25' })] }, { reply: 'One yes covers three. Which three?' }] });
  assert.equal(four.r.body.proposal, null);
  assert.match(lastResult(four.m, 1).error, /One yes covers up to 3 new versions \(3 already wait for their yes: Sep 27 – Oct 4, Oct 1 – 8, Oct 11 – 18\)/);
});

test('H6 · the honest-reply guard: "I started both" when the yes ran one is caught; once more, then code\'s own words', async () => {
  const first = await ask({ message: 'the week after', script: [{ tools: [add({ start: '2027-10-11', end: '2027-10-18' })] }, { reply: 'Oct 11 – 18?', said: 'version' }] });
  const both = [{ start: '2027-10-01', end: '2027-10-08' }, { start: '2027-10-11', end: '2027-10-18' }];
  // The model claims two (the live failure), twice: the second time code answers with what really started.
  const yes = await ask({ store: first.store, last: first.r.body.proposal.id, message: 'yes, both', script: [{ tools: [{ name: 'run_search', input: { proposal_id: first.r.body.proposal.id } }] }, { reply: "I've started the search for both versions: Oct 1 – 8 and Oct 11 – 18.", said: 'search', versions_said: both }] });
  assert.equal(yes.r.log.unbacked, 2, 'caught, asked once more, caught again');
  assert.match(JSON.stringify(yes.m.reqs[2].messages.at(-1).content), /Only these were: Oct 11 – 18 \(2027-10-11 to 2027-10-18\)/, 'the nudge names what really started');
  assert.equal(yes.r.body.parts[0].text, 'Started one new search: Oct 11 – 18, next to the trip on screen.');
  assert.equal(yes.r.body.actions.find((x: any) => x.type === 'versions').add.length, 1, 'the page still adds the one that started');
  // The pure check.
  const started = [{ type: 'versions', do: 'add', add: [{ label: 'Oct 11 – 18', start: '2027-10-11', end: '2027-10-18' }] }];
  assert.equal(versionsBacked(both, started, null), false);
  assert.equal(versionsBacked([both[1]], started, null), true);
  assert.equal(versionsBacked(undefined, [], null), true, 'a reply that names no version claims none');
  assert.equal(versionsBacked([both[0]], [], { versions: [{ label: 'Oct 1 – 8', start: '2027-10-01', end: '2027-10-08' } as any] }), true, 'a proposal backs what it names');
  assert.equal(versionsHonest([], { versions: [{ label: 'Oct 1 – 8' } as any, { label: 'Oct 11 – 18' } as any] }), 'I can add Oct 1 – 8 and Oct 11 – 18 next to this trip.');
  assert.ok((askReplySchema({ onePage: true }) as any).properties.versions_said, 'the reply template asks for it');
});

test('M10 · the proposal line: what a yes adds and runs; the count only when few are left', () => {
  assert.equal(versionsAsk(['Sep 28 – Oct 5'], 29), 'Add Sep 28 – Oct 5 to compare? This runs one more search.');
  assert.equal(versionsAsk(['Sep 28 – Oct 5', 'Oct 8 – 15'], 27), 'Add Sep 28 – Oct 5 and Oct 8 – 15 to compare? This runs 2 more searches.');
  assert.equal(versionsAsk(['A', 'B', 'C'], 3), 'Add A, B and C to compare? This runs 3 more searches (3 left today after that).');
  assert.equal(versionsAsk(['Porto'], 0), 'Add Porto to compare? This runs one more search (0 left today after it).');
  assert.doesNotMatch(versionsAsk(['Porto'], 12), /search again|left today/);
});

// ---- H7: this trip only, with the page's own nights ---------------------------------------------------------

test('H7 · the snapshot carries the nights at the hotel the page shows (#100), with the nights asked only where they differ', () => {
  const one = { dates: { start: '2027-10-01', end: '2027-10-08', nights: 7, mark: 'read' }, destination: { value: 'lisbon', mark: 'read' }, origin: { value: 'seattle', mark: 'read' } };
  const f1 = briefFacts(one, data.places, [{ city: 'Lisbon', nights: 6, check_in: '2027-10-02', check_out: '2027-10-08' }]) as any;
  assert.deepEqual([f1.dates.nights, f1.dates.land], [6, '2027-10-02'], 'the 6 the summary says, not the 7 days away');
  const two = { ...one, dates: { start: '2027-02-20', end: '2027-02-27', nights: 7, mark: 'read' }, cities: [{ value: 'lisbon', nights: 4 }, { value: 'porto', nights: 3 }] };
  const f2 = briefFacts(two, data.places, [{ city: 'Lisbon', nights: 3, check_in: '2027-02-21', check_out: '2027-02-24' }, { city: 'Porto', nights: 3, check_in: '2027-02-24', check_out: '2027-02-27' }]) as any;
  assert.deepEqual(f2.cities.map((c: any) => [c.key, c.nights, c.asked_nights ?? null]), [['lisbon', 3, 4], ['porto', 3, null]], 'live: the chat said "4 nights in Lisbon" against the page\'s 3');
  assert.equal(f2.dates.nights, 6);
  // Before the flights (no stays sent): the brief's own nights, as before.
  assert.equal((briefFacts(one, data.places) as any).dates.nights, 7);
  // The view's stays are checked (a city name, whole nights, dates) and kept only with results on screen.
  const v = cleanView({ state: 'results', trips: [], categories: [], stays: [{ city: 'Lisbon<script>', nights: 6, check_in: '2027-10-02', check_out: '2027-10-08' }, { city: 'X', nights: 99, check_in: 'x', check_out: 'y' }] }) as any;
  assert.deepEqual(v.stays, [{ city: 'Lisbon script', nights: 6, check_in: '2027-10-02', check_out: '2027-10-08' }]);
  assert.equal((cleanView({ state: 'asking', trips: [], categories: [], stays: [{ city: 'Lisbon', nights: 6, check_in: '2027-10-02', check_out: '2027-10-08' }] }) as any).stays, undefined);
});

test('H7 · on the trip on screen the model hears its nights and only its own changes; "the week after" proposes with no typed dates', async () => {
  const stays = [{ city: 'Lisbon', nights: 6, check_in: '2027-10-05', check_out: '2027-10-11' }];
  const r = await ask({ message: 'what if we went the week after?', view: { stays }, script: [{ tools: [add({ start: '2027-10-11', end: '2027-10-18' })] }, { reply: 'I can add Oct 11 – 18 next to this trip.', said: 'version', versions_said: [{ start: '2027-10-11', end: '2027-10-18' }] }] });
  const snap = snapOf(r.m);
  assert.equal(snap.brief.dates.nights, 6, 'the page\'s nights');
  assert.equal(snap.brief.dates.land, '2027-10-05');
  assert.equal(snap.changes_this_trip, undefined, 'no changes from another trip (the page sends only this trip\'s, tests/ux-2.test.js)');
  assert.deepEqual(r.r.body.proposal.chips, ['Oct 11 – 18, the week after'], 'one message, one proposal');
  const p = askSystemPrompt({ onePage: true });
  assert.match(p, /Work the dates out from brief\.dates/);
  assert.match(p, /14\. Only this trip counts\. Say nights as shown/);
  const v = askTools({ onePage: true }).find((t: any) => t.name === 'versions') as any;
  assert.match(v.input_schema.properties.add.description, /"the week after" = both \+7\); never ask them to type dates/);
  assert.ok(v.input_schema.properties.keep_waiting);
});

test('H7 · a 2-city trip: "the week after" is a version of its dates (no typed dates needed)', async () => {
  const { runTool } = await import('../../lib/ask/tools.ts');
  const { parseTrip, setBriefField } = await import('../../src/intake/parse.js');
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, '2026-11-16', { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true' });
  const store = new MemoryStore();
  const ctx: any = { screen: 'plans', runId: TRIP, result: { multi: true, plans: [{}] }, brief: b, picked: {}, sample: false, data, settings, budget: budgetFor(settings, store).budget, store, fetch: never as any, sources: {}, now: () => NOW, searchesLeft: 90, versionsLeft: 30, lastProposalId: '', changes: [], actions: [], proposal: null, log: [], onePage: true, view: { state: 'results', trips: [], categories: [] } };
  const out = await runTool('versions', { do: 'add', add: [{ start: '2027-03-10', end: '2027-03-17' }] }, ctx);
  assert.ok(!out.is_error, JSON.stringify(out.content));
  assert.deepEqual(ctx.proposal.chips, ['Mar 10 – 17, the week after']);
});

// ---- H9: the trip check's promise -------------------------------------------------------------------------

test('H9 · the open question promised the search: the model is told its answer is the go-ahead, and never to ask for a phrase', () => {
  const tc = cleanTripCheck({ open: [{ id: 'dates', text: 'Which week in early October?' }], answered: [], ready_to_search: false, answer_starts_search: true })!;
  assert.equal(tc.answer_starts_search, true);
  assert.equal(cleanTripCheck({ open: [], answered: ['dates'], ready_to_search: false, answer_starts_search: true })!.answer_starts_search, undefined, 'no open question, no promise');
  const now = pageNow({ screen: 'trip', view: { state: 'asking', trips: [], categories: [] }, brief: {}, result: null, picked: {}, arrangement: null, tripCheck: tc, searching: false, pendingProposal: '', changes: [], places: data.places });
  assert.match(now.where, /the open question promised the search: their answer starts it/);
  assert.ok(now.you_can.some((x) => /settling the last one starts the search/.test(x)));
  const p = askSystemPrompt({ onePage: true });
  assert.match(p, /trip_check\.answer_starts_search: their answer is the go-ahead \(the page starts the search\)\. Never ask them to type a phrase to search\./);
  assert.match(p, /the page offers a Find plans button/);
  const snap = askSnapshot({ screen: 'trip', today: '2026-11-16', searchesLeft: 90, brief: null, result: null, places: data.places, picked: {}, subject: null, changes: [], turns: [], runId: null, tripCheck: tc }) as any;
  assert.equal(snap.trip_check.answer_starts_search, true);
});

// ---- The calendar under a date proposal (Kamal: "AI opens a calendar for user to visualize the dates") ----------

test('Calendar · a date proposal carries its dates (versions and a trip change); one that keeps the dates carries none', async () => {
  const v = await ask({ message: 'what if we leave 3 days earlier?', script: [{ tools: [add({ start: '2027-10-01', end: '2027-10-08' })] }, { reply: 'Oct 1 – 8?', said: 'version' }] });
  assert.deepEqual(v.r.body.proposal.dates, { current: { start: '2027-10-04', end: '2027-10-11' }, proposed: [{ start: '2027-10-01', end: '2027-10-08', label: 'Oct 1 – 8' }], kind: 'versions' });
  const pc = (o: any) => ({ name: 'propose_brief_change', input: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, hotel_nights: -1, ...o } });
  const t = await ask({ message: 'change it to Oct 6', script: [{ tools: [pc({ start: '2027-10-06' })] }, { reply: 'Oct 6 – 13: search again?', said: 'trip' }] });
  assert.deepEqual(t.r.body.proposal.dates, { current: { start: '2027-10-04', end: '2027-10-11' }, proposed: [{ start: '2027-10-06', end: '2027-10-13', label: 'Oct 6 – 13' }], kind: 'trip' });
  const cabin = await ask({ message: 'business class instead', script: [{ tools: [pc({ cabin: 'business' })] }, { reply: 'Business: search again?', said: 'trip' }] });
  // CABIN-2: a cabin on searched results is a fare check per flight (cabin_fares), never a search with a calendar.
  assert.ok(!(cabin.r.body.proposal && cabin.r.body.proposal.dates), 'no new dates, no calendar');
});

test('Calendar · adjust then yes: the moved range amends the proposal (no model call, nothing searched); the old one can\'t run; one tapped yes runs the new one', async () => {
  const first = await ask({ message: 'what if we leave 3 days earlier?', script: [{ tools: [add({ start: '2027-10-01', end: '2027-10-08' })] }, { reply: 'Oct 1 – 8?', said: 'version' }] });
  const p0 = first.r.body.proposal;
  const before = await first.store.getCounter(`searches_${new Date(NOW).toISOString().slice(0, 10)}`);
  // The traveler taps Sep 30 on the calendar (the length kept): the page asks the server to amend.
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, first.store);
  const m = model([{ reply: 'never called' }]);
  const run = (extra: any) => askItinera({ screen: 'plans', message: 'Adjusting the proposed dates', run_id: TRIP, page: PAGE, view: { state: 'results', trips: [], categories: [] }, picked: {}, today: '2026-11-16', ...extra }, { settings, budget, store: first.store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  const stale = await run({ last_proposal_id: p0.id, amend: { proposal_id: 'aaaaaaaa-0000-4000-8000-000000000000', index: 0, start: '2027-09-30', end: '2027-10-07' } });
  assert.equal(stale.status, 409, 'only the proposal waiting for the yes can be moved');
  const r = await run({ last_proposal_id: p0.id, amend: { proposal_id: p0.id, index: 0, start: '2027-09-30', end: '2027-10-07' } });
  assert.equal(r.status, 200);
  const p1 = r.body.proposal;
  assert.notEqual(p1.id, p0.id);
  assert.deepEqual(p1.chips, ['Sep 30 – Oct 7, 4 days earlier']);
  assert.equal(p1.note, 'Add Sep 30 – Oct 7 to compare? This runs one more search.');
  assert.deepEqual(p1.dates.proposed, [{ start: '2027-09-30', end: '2027-10-07', label: 'Sep 30 – Oct 7' }]);
  const refused = await run({ last_proposal_id: p1.id, amend: { proposal_id: p1.id, index: 0, start: '2027-10-04', end: '2027-10-11' } });
  assert.match(refused.body.refused, /dates of the trip on screen|already a version/);
  const past = await run({ last_proposal_id: p1.id, amend: { proposal_id: p1.id, index: 0, start: '2026-01-01', end: '2026-01-08' } });
  assert.ok(past.body.refused, 'a past range is refused in words');
  assert.equal(m.calls.length, 0, 'the calendar never calls the model');
  assert.equal(await first.store.getCounter(`searches_${new Date(NOW).toISOString().slice(0, 10)}`), before, 'nothing searched before the yes');
  // The old proposal can't run any more; the tapped yes runs the new one, exactly.
  const old = await run({ last_proposal_id: p0.id, message: 'Yes', tap_yes: true });
  assert.deepEqual(old.body.actions, [], 'the moved-away proposal is spent');
  const yes = await run({ last_proposal_id: p1.id, message: 'Yes, add it', tap_yes: true });
  const a = yes.body.actions.find((x: any) => x.type === 'versions');
  assert.deepEqual([a.add[0].start, a.add[0].end], ['2027-09-30', '2027-10-07']);
  assert.equal(yes.body.parts[0].text, 'Started one new search: Sep 30 – Oct 7, next to the trip on screen.');
  assert.equal(m.calls.length, 0, 'a tapped yes is code too');
  const twice = await run({ last_proposal_id: p1.id, message: 'Yes', tap_yes: true });
  assert.deepEqual(twice.body.actions, [], 'G1: once');
});

test('Calendar · a trip change moved on the calendar keeps its other changes; 2 cities: a version moved keeps the nights per city', async () => {
  const pc = { name: 'propose_brief_change', input: { nights: -1, start: '2027-10-06', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'business', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, hotel_nights: -1 } };
  const t = await ask({ message: 'Oct 6, and business class', script: [{ tools: [pc] }, { reply: 'Search again?', said: 'trip' }] });
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, t.store);
  const r = await askItinera({ screen: 'plans', message: 'Adjusting the proposed dates', run_id: TRIP, page: PAGE, view: { state: 'results', trips: [], categories: [] }, picked: {}, today: '2026-11-16', last_proposal_id: t.r.body.proposal.id, amend: { proposal_id: t.r.body.proposal.id, index: 0, start: '2027-10-07', end: '2027-10-15' } }, { settings, budget, store: t.store, fetch: never as any, sources: { sample: false }, data, env: ON, now: () => NOW });
  assert.equal(r.body.proposal.chips.length, 2);
  assert.match(r.body.proposal.chips.join(' | '), /Oct 7 – 15/);
  assert.match(r.body.proposal.chips.join(' | '), /Business/i, 'the cabin change stays');
  // 2 cities (the server's tools on a 2-city brief): a version's calendar and its move.
  const { runTool, amendProposal } = await import('../../lib/ask/tools.ts');
  const { parseTrip, setBriefField } = await import('../../src/intake/parse.js');
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, '2026-11-16', { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  const s2 = liveSettings({ ITINERA_MULTI_CITY: 'true' });
  const store = new MemoryStore();
  const ctx: any = { screen: 'plans', runId: TRIP, result: { multi: true, plans: [{}] }, brief: b, picked: {}, sample: false, data, settings: s2, budget: budgetFor(s2, store).budget, store, fetch: never as any, sources: {}, now: () => NOW, searchesLeft: 90, versionsLeft: 30, lastProposalId: '', changes: [], actions: [], proposal: null, log: [], onePage: true, view: { state: 'results', trips: [], categories: [] } };
  await runTool('versions', { do: 'add', add: [{ start: '2027-03-10', end: '2027-03-17' }] }, ctx);
  assert.deepEqual(ctx.proposal.dates.proposed, [{ start: '2027-03-10', end: '2027-03-17', label: 'Mar 10 – 17' }]);
  const moved: any = await amendProposal(ctx, ctx.proposal, 0, '2027-03-11', '2027-03-18');
  assert.equal(typeof moved, 'object', String(moved));
  assert.deepEqual(moved.versions[0].ops, [{ field: 'dates', value: { start: '2027-03-11', end: '2027-03-18' } }]);
  assert.deepEqual(moved.chips, ['Mar 11 – 18, 8 days later']);
});

// ---- Another place (Kamal: "AI should ask if user wants to compare, and if yes, keep the new search … in the compare format") ----

test('Places · "what about Porto too?" compares (a version, no calendar: the dates don\'t move); "instead of Lisbon, Porto" replaces; unclear asks with Compare / Replace and changes nothing', async () => {
  const cmp = await ask({ message: 'what about Porto too?', script: [{ tools: [add({ start: '2027-10-04', end: '2027-10-11', destination_city: 'Porto' })] }, { reply: 'I can add Porto next to this trip.', said: 'version' }] });
  assert.deepEqual(cmp.r.body.proposal.chips, ['Porto']);
  assert.equal(cmp.r.body.proposal.note, 'Add Porto to compare? This runs one more search.');
  assert.equal(cmp.r.body.proposal.dates, undefined, 'the calendar is for new dates only');
  const pc = { name: 'propose_brief_change', input: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: 'Porto', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, hotel_nights: -1 } };
  const rep = await ask({ message: 'instead of Lisbon, let\'s do Porto', script: [{ tools: [pc] }, { reply: 'Porto instead of Lisbon: search again?', said: 'trip' }] });
  assert.ok(rep.r.body.proposal && !rep.r.body.proposal.versions && /^Replace Lisbon with Porto, same dates \(/.test(rep.r.body.proposal.note || ''), 'a replacement (a new trip), not a version, said plainly (UX-4 H15)');
  assert.match(rep.r.body.proposal.chips.join(' '), /Porto/);
  const unclear = await ask({ message: 'Porto?', script: [{ reply: 'Compare Porto with your Lisbon trip, or replace it?', said: 'none', choices: ['Compare', 'Replace'] }] });
  assert.deepEqual(unclear.r.body.choices, ['Compare', 'Replace'], 'one short question, two reply buttons');
  assert.equal(unclear.r.body.proposal, null);
  assert.deepEqual(unclear.r.body.actions, []);
  assert.ok((askReplySchema({ onePage: true }) as any).properties.choices);
});

test('Places · 2 cities: another city pair (or one city) is a version of the same trip; another home city too; ≤ 4 a trip still', async () => {
  const { runTool, versionFromItem } = await import('../../lib/ask/tools.ts');
  const { parseTrip, setBriefField } = await import('../../src/intake/parse.js');
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, '2026-11-16', { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  const s2 = liveSettings({ ITINERA_MULTI_CITY: 'true' });
  const store = new MemoryStore();
  const mk = (list: any[] = []): any => ({ screen: 'plans', runId: TRIP, result: { multi: true, plans: [{}] }, brief: b, picked: {}, sample: false, data, settings: s2, budget: budgetFor(s2, store).budget, store, fetch: never as any, sources: {}, now: () => NOW, searchesLeft: 90, versionsLeft: 30, lastProposalId: '', changes: [], actions: [], proposal: null, log: [], onePage: true, view: { state: 'results', trips: [], categories: [], versions: { board: false, list } } });
  const v: any = versionFromItem(mk(), { start: '2027-03-03', end: '2027-03-10', cities: ['Paris', 'Porto'] });
  assert.equal(typeof v, 'object', String(v));
  assert.deepEqual(v.ops, [{ field: 'cities', value: [{ value: 'paris' }, { value: 'porto' }] }]);
  assert.deepEqual([v.label, v.sub, v.dest], ['Paris + Porto', 'Same dates', 'paris+porto']);
  assert.deepEqual(v.brief.cities.map((c: any) => [c.value, c.nights]), [['paris', 4], ['porto', 3]], 'the nights per position stay');
  const ctx = mk();
  const out = await runTool('versions', { do: 'add', add: [{ start: '2027-03-03', end: '2027-03-10', cities: ['Paris', 'Porto'] }] }, ctx);
  assert.ok(!out.is_error, JSON.stringify(out.content));
  assert.deepEqual(ctx.proposal.chips, ['Paris + Porto']);
  assert.equal(ctx.proposal.dates, null, 'no calendar: the dates stay');
  const one: any = versionFromItem(mk(), { start: '2027-03-03', end: '2027-03-10', destination_city: 'Porto' });
  assert.deepEqual([one.label, one.dest], ['Porto', 'porto'], 'one city instead of two, beside it');
  const from: any = versionFromItem(mk(), { start: '2027-03-03', end: '2027-03-10', origin_city: 'Denver' });
  assert.deepEqual([from.label, from.sub], ['From Denver', 'Same dates']);
  const four = [{ id: 'v0', label: 'a', on_screen: true }, { id: 'v1', label: 'b' }, { id: 'v2', label: 'c' }, { id: 'v3', label: 'd' }];
  const full = await runTool('versions', { do: 'add', add: [{ start: '2027-03-03', end: '2027-03-10', cities: ['Paris', 'Porto'] }] }, mk(four));
  assert.match(full.content.error, /at most 4 fit side by side/);
});

test('A version that couldn\'t search is offered again in the chat: "try again" proposes it once more (not "already a version"), in its own place (≤ 4 holds)', async () => {
  const failed = { board: false, list: [{ id: 'v0', label: 'Oct 4 – 11', sub: 'First search', state: 'landed', on_screen: true, dates: '2027-10-04 to 2027-10-11' }, { id: 'v1', label: 'Oct 1 – 8', sub: '3 days earlier', state: 'failed', on_screen: false, dates: '2027-10-01 to 2027-10-08' }, { id: 'v2', label: 'Oct 11 – 18', sub: 'The week after', state: 'landed', dates: '2027-10-11 to 2027-10-18' }, { id: 'v3', label: 'Oct 18 – 25', sub: 'Two weeks after', state: 'landed', dates: '2027-10-18 to 2027-10-25' }] };
  const r = await ask({ message: 'try Oct 1 – 8 again', view: { versions: failed }, script: [{ tools: [add({ start: '2027-10-01', end: '2027-10-08' })] }, { reply: 'I can search Oct 1 – 8 again.', said: 'version' }] });
  assert.ok(r.r.body.proposal, 'a proposal: the yes searches it once more');
  assert.deepEqual(r.r.body.proposal.chips, ['Oct 1 – 8, 3 days earlier']);
  const landed = { ...failed, list: failed.list.map((x) => (x.id === 'v1' ? { ...x, state: 'landed' } : x)) };
  const dup = await ask({ message: 'try Oct 1 – 8 again', view: { versions: landed }, script: [{ tools: [add({ start: '2027-10-01', end: '2027-10-08' })] }, { reply: 'That one is already there.' }] });
  assert.equal(dup.r.body.proposal, null, 'a version that landed is not searched twice');
});

// ---- Decision #101: what "nights" means is the AI's to read; code does the dates -------------------------------

test('#101 · "make it 5 nights in Lisbon" (hotel_nights) counts from the day they land; "make it 5 days" is 4 nights away; an end date wins', () => {
  const brief = { dates: { start: '2027-10-01', end: '2027-10-08', nights: 7 }, destination: { value: 'lisbon' } };
  const c: any = { brief, view: { stays: [{ city: 'Lisbon', nights: 6, check_in: '2027-10-02', check_out: '2027-10-08' }] } };
  assert.deepEqual(hotelNightsInput(c, { hotel_nights: 5, nights: -1, start: '', end: '' }), { hotel_nights: 5, nights: -1, start: '', end: '2027-10-07' }, 'lands Sat Oct 2: 5 nights at the hotel → home Thu Oct 7');
  assert.deepEqual(hotelNightsInput(c, { hotel_nights: -1, nights: 4, start: '', end: '' }), { hotel_nights: -1, nights: 4, start: '', end: '' }, '"5 days" door to door: the model gave nights 4; code leaves it');
  assert.equal(hotelNightsInput(c, { hotel_nights: 5, nights: -1, start: '', end: '2027-10-09' }).end, '2027-10-09');
  assert.equal(hotelNightsInput({ brief, view: null } as any, { hotel_nights: 5, nights: -1, start: '', end: '' }).end, '2027-10-06', 'before the flights: no landing day yet, so from the start');
  const two: any = { brief: { ...brief, cities: [{ value: 'lisbon', nights: 4 }, { value: 'porto', nights: 3 }] }, view: c.view };
  assert.equal(hotelNightsInput(two, { hotel_nights: 5, nights: -1, start: '', end: '' }).end, '', '2 cities say nights per city (city_nights)');
  const pc = askTools({ onePage: true }).find((t: any) => t.name === 'propose_brief_change') as any;
  assert.match(pc.input_schema.properties.hotel_nights.description, /from the day they land; days away is nights \("5 days" = 4\)/);
});

test('#101 · the scripted model reads "make it 5 days" as days away and "5 nights in Lisbon" as nights at the hotel; code makes the dates', async () => {
  const pc = (o: any) => ({ name: 'propose_brief_change', input: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, hotel_nights: -1, ...o } });
  const stays = [{ city: 'Lisbon', nights: 6, check_in: '2027-10-05', check_out: '2027-10-11' }];
  const days = await ask({ message: 'make it 5 days', view: { stays }, script: [{ tools: [pc({ nights: 4 })] }, { reply: 'Oct 4 – 8: search again?', said: 'trip' }] });
  assert.deepEqual(days.r.body.proposal.chips, ['7 → 4 nights'], 'home Fri Oct 8');
  const hotel = await ask({ message: 'make it 5 nights in Lisbon', view: { stays }, script: [{ tools: [pc({ hotel_nights: 5 })] }, { reply: 'Five nights at the hotel: search again?', said: 'trip' }] });
  assert.equal(JSON.stringify(hotel.r.body.proposal.chips), JSON.stringify(HOTEL_CHIPS), 'you land Tue Oct 5: 5 nights at the hotel, home Sun Oct 10');
});
