// COMPARE-2 (Kamal, live 2026-12-02, run 03cc3873): he asked the chat to compare 3 options on a trip; the versions
// were proposed and searched, then the chat called discover on the trip page, which opened a new ideas board as a
// separate trip and the comparison went from the screen. Now:
//   - the one-page prompt reads new trip, change or compare from their words; comparing puts ideas on this board (rule 19);
//   - discover on an open trip lands its ideas as versions on that trip's board (one proposal, searched only after
//     their yes, ≤ 4 in all), never a separate ideas board; a new trip they ask for still opens the ideas board.
// No network: a scripted chat model, stubbed discovery and city lookups; any other URL fails the test.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { askSystemPrompt, askTools } from '../../lib/ask/schema.ts';
import { resetLearnedForTests } from '../../lib/places-learned.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

beforeEach(() => resetLearnedForTests());
const TRIP = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DAY = new Date(NOW).toISOString().slice(0, 10);
const fresh = () => ({ ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) });

const CITY: Record<string, any> = {
  funchal: { name: 'Funchal', country: 'PT', airport: 'FNC', airport_tz: 'Atlantic/Madeira', airport_lat: 32.6979, airport_lng: -16.7745, center: 'Zona Velha', center_lat: 32.6497, center_lng: -16.9086 },
  'ponta delgada': { name: 'Ponta Delgada', country: 'PT', airport: 'PDL', airport_tz: 'Atlantic/Azores', airport_lat: 37.7412, airport_lng: -25.6979, center: 'Centro', center_lat: 37.7397, center_lng: -25.6686 },
};
const lookup = (asked: string) => {
  const c = CITY[asked.split(',')[0].trim().toLowerCase()];
  if (!c) return { found: false, name: '', country: '', airport: '', search_code: '', airport_tz: '', airport_lat: 0, airport_lng: 0, center: '', center_lat: 0, center_lng: 0, center_aliases: [], areas: [], aliases: [], region: '' };
  return { found: true, search_code: '', center_aliases: [], areas: [], aliases: [], region: 'Europe', ...c };
};
const idea = (name: string, why: string) => ({ name, area: '', country: 'PT', kind: 'island', why, best_time: 'Sep–Oct, mild', month: '2027-10' });
const IDEAS = [idea('Funchal', 'Green levada walks and mild October days.'), idea('Ponta Delgada', 'Crater lakes and quiet hot springs.')];
const body = (o: any) => ({ content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 600, output_tokens: 400 }, stop_reason: 'end_turn' });

async function storedRun(store = new MemoryStore()) {
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  await runSearch(await lisbonBrief(), { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => TRIP }, () => {});
  return store;
}
/** The network: the chat's scripted model, the discovery's Haiku and its city lookups. Nothing else. */
function net(script: any[]) {
  const reqs: any[] = [];
  let discovers = 0;
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    const first = typeof req.messages[0].content === 'string' ? req.messages[0].content : '';
    if (first.startsWith('Discover:')) { discovers += 1; return { body: body({ places: IDEAS }) }; }
    if (first.startsWith('Place:')) return { body: body(lookup(first.slice(6).trim())) };
    if (first.startsWith('Country:')) return { body: body({ found: false, name: '', url: '', publisher: '' }) };
    reqs.push(req);
    const s = script[Math.min(i++, script.length - 1)];
    const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: t.input })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: 'trip' }], cites: [], change_said: s.said || 'none' }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs, discovers: () => discovers };
}
const PAGE = { sections: [{ title: 'Your picks', items: [], lines: [] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'plans' }], on_demand: [] } };
const V = (id: string, label: string, sub: string, total: number, on = false, extra: any = {}) => ({ id, label, sub, state: 'landed', on_screen: on, total, total_per_person: Math.round(total / 2), ...extra });
const TWO = { board: true, list: [V('v0', 'Oct 4 – 11', 'First search', 2492, true, { dates: '2027-10-04 to 2027-10-11', place: 'Lisbon' }), V('v1', 'Porto', 'Same dates', 2300, false, { dates: '2027-10-04 to 2027-10-11', place: 'Porto' })] };
const FOUR = { board: true, list: [...TWO.list, V('v2', 'Oct 1 – 8', '3 days earlier', 2400, false, { dates: '2027-10-01 to 2027-10-08', place: 'Lisbon' }), V('v3', 'Oct 11 – 18', 'The week after', 2700, false, { dates: '2027-10-11 to 2027-10-18', place: 'Lisbon' })] };
const DISCOVER = (o: any = {}) => ({ name: 'discover', input: { words: 'somewhere warmer and quieter than Lisbon', from_city: '', from_said: true, home_city: '', month: '', start: '', end: '', nights: -1, adults: -1, children_ages: [], drive_limit_h: -1, drive_said: '', more: false, drop: [], from_only: false, new_trip: false, ...o } });

async function ask(o: { message: string; script: any[]; versions: any; store: MemoryStore; last?: string }) {
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, o.store);
  const m = net(o.script);
  const r = await askItinera({ screen: 'plans', message: o.message, run_id: TRIP, page: PAGE, view: { state: 'results', trips: [], categories: [], versions: o.versions }, picked: { open_step: 'flights' }, today: '2026-11-16', ...(o.last ? { last_proposal_id: o.last } : {}) },
    { settings, budget, store: o.store, fetch: m.fn as any, sources: { sample: false }, data: fresh(), env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
  return { r, m };
}

test('COMPARE-2 · the one-page prompt carries Kamal\'s rule; discover can say a new trip was asked for', () => {
  // Rule 19 (Kamal's review, 2026-12-16): their words decide new trip, change or compare; comparing keeps ideas on this board.
  const p = askSystemPrompt({ onePage: true });
  assert.match(p, /19\. With a trip open, judge from their words whether they want a new trip \(plan_trip; nothing of this one carries over\), a change to it \(propose_brief_change\) or it compared with other dates or places \(versions add; ideas join its board\)\./);
  assert.match(p, /Flights or a stay somewhere else, asked on its own, is a new trip/);
  assert.match(p, /Unsure: ask \(versions place\)\./);
  assert.doesNotMatch(p, /treat any new suggestion|never start a new trip/, 'the old blanket rule is gone');
  assert.doesNotMatch(askSystemPrompt(), /With a trip open, judge from their words/, 'flag off: unchanged');
  const d: any = askTools({ onePage: true }).find((t: any) => t.name === 'discover');
  assert.equal(d.input_schema.properties.new_trip.type, 'boolean');
  assert.ok(d.input_schema.required.includes('new_trip'));
});

test('COMPARE-2 · replay of run 03cc3873: versions on the board, then a suggestion on the trip page → the ideas join the same board as versions (a proposal; no ideas board, no new trip, nothing searched)', async () => {
  const store = await storedRun();
  const before = await store.getCounter(`searches_${DAY}`);
  const { r, m } = await ask({ store, versions: TWO, message: 'any other ideas? somewhere warmer and quieter', script: [{ tools: [DISCOVER()] }, { reply: 'Funchal and Ponta Delgada can sit next to Lisbon and Porto: Funchal is greener, Ponta Delgada quieter. Add them?', said: 'version' }] });
  assert.equal(r.status, 200);
  assert.ok(!r.body.actions.some((a: any) => a.type === 'discover'), 'no ideas board: the trip and its versions stay on screen');
  assert.ok(!r.body.actions.some((a: any) => ['search', 'plan', 'versions'].includes(a.type)), 'nothing applied or searched before the yes');

  assert.ok(r.body.proposal, "one proposal for the versions");
  assert.deepEqual(r.body.proposal.chips, ['Funchal', 'Ponta Delgada'], 'the same dates in each place, beside the trip');
  const res0 = JSON.parse(m.reqs[1].messages.at(-1).content[0].content);
  assert.equal(res0.versions.length, 2, '2 + 2 = the board holds 4');
  for (const v of res0.versions) assert.equal(v.dates, 'Oct 4 – 11', 'the same dates in each place');
  assert.match(r.body.proposal.note, /^Add Funchal and Ponta Delgada to compare\?/);
  assert.equal(m.discovers(), 1, 'one discovery read');
  assert.equal(await store.getCounter(`searches_${DAY}`), before, 'no search before the yes (#97, #102)');
  // The tool's words to the model: the ideas join this trip's board.
  const res = JSON.parse(m.reqs[1].messages.at(-1).content[0].content);
  assert.match(res.note, /join this trip's board as versions/);
  assert.deepEqual(res.ideas.map((x: any) => x.name), ['Funchal', 'Ponta Delgada']);
  // The discovery was asked with the trip's facts: from Seattle, its dates, and the places already on the board left out.
  const disc = m.calls.map((c: any) => JSON.parse(c.init.body)).find((q: any) => typeof q.messages[0].content === 'string' && q.messages[0].content.startsWith('Discover:'));
  const q = JSON.parse(disc.messages[0].content.slice(9));
  assert.match(JSON.stringify(q), /Seattle/);
  assert.ok(q.exclude.map((x: string) => x.toLowerCase()).includes('lisbon') && q.exclude.map((x: string) => x.toLowerCase()).includes('porto'));
  // Their yes: the versions are added beside the trip (the page searches them), not a new trip.
  const yes = await ask({ store, versions: TWO, message: 'yes', last: r.body.proposal.id, script: [{ tools: [{ name: 'run_search', input: { proposal_id: r.body.proposal.id } }] }, { reply: 'Searching both now, beside Lisbon.', said: 'search' }] });
  const a = yes.r.body.actions.find((x: any) => x.type === 'versions');
  assert.equal(a.do, 'add');
  assert.deepEqual(a.add.map((x: any) => x.label), ['Funchal', 'Ponta Delgada']);
  assert.ok(!yes.r.body.actions.some((x: any) => x.type === 'search' || x.type === 'discover'));
});

test('COMPARE-2 · a full board (4 versions): refused in words before any discovery call; nothing spent', async () => {
  const store = await storedRun();
  const { r, m } = await ask({ store, versions: FOUR, message: 'other ideas?', script: [{ tools: [DISCOVER()] }, { reply: 'The board holds 4. Which one should I drop first?' }] });
  assert.equal(r.body.proposal, null);
  assert.ok(!r.body.actions.some((a: any) => a.type === 'discover'));
  assert.equal(m.discovers(), 0, 'no Haiku call');
  assert.match(JSON.parse(m.reqs[1].messages.at(-1).content[0].content).error, /board is full \(4 versions/);
});

test('COMPARE-2 · only a new trip they ask for leaves the trip: discover new_trip true opens the ideas board as before', async () => {
  const store = await storedRun();
  const { r } = await ask({ store, versions: TWO, message: 'forget this, plan a new trip somewhere warm', script: [{ tools: [DISCOVER({ new_trip: true, from_city: 'Seattle' })] }, { reply: 'Funchal is greener, Ponta Delgada quieter.', said: 'show' }] });
  const a = r.body.actions.find((x: any) => x.type === 'discover');
  assert.ok(a && a.ideas.cards.length === 2, 'the ideas board, as asked');
  assert.equal(r.body.proposal, null);
});
