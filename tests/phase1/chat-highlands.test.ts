// Rev 00281 (Kamal, live): "from seattle to scotland, auguest" → "Highlands" → "WHICH ONE IS CLOSER TO HIGHLANDS?".
// The model called discover for the question, its 4 place lookups took 22 s of the chat's 25, the reply round timed
// out and the page re-read the last message alone ("Where do you want to go?"). Here, with a stubbed model and stubbed
// lookups (no paid call): the question is answered in the chat with the conversation sent; a slow tool is stopped so the
// reply keeps its time; nothing it finishes later reaches the answer; a "missing" part before any search has no
// source line; and discover is still the tool for an idea request (the tool's description says so).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { askItinera, ASK_REPLY_RESERVE_MS } from '../../lib/ask/loop.ts';
import { askTools, askSystemPrompt, REPLY_TOOL } from '../../lib/ask/schema.ts';
import { resetLearnedForTests } from '../../lib/places-learned.ts';
import { travelpayoutsMonthFares } from '../../lib/providers/travelpayouts.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

beforeEach(() => resetLearnedForTests());
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const fresh = () => ({ ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usage = { input_tokens: 900, output_tokens: 80, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const VIEW = { state: 'empty', trips: [], categories: [], home: { city: 'seattle', name: 'Seattle' } };
const TURNS = [
  { role: 'traveler', text: 'from seattle to scotland, auguest' },
  { role: 'itinera', text: 'Which part of Scotland: Edinburgh, Glasgow, the Highlands or the Isle of Skye? And how many nights in August?' },
  { role: 'traveler', text: 'Highlands' },
  { role: 'itinera', text: 'The Highlands is too broad for one airport. Would you like to fly into Inverness, or Glasgow or Edinburgh and travel north from there? And how many nights in August?' },
];
const Q3 = 'WHICH ONE IS CLOSER TO HIGHLANDS?';
const INVERNESS = [
  { text: 'Inverness is in the Highlands, so it is the closest of the three; Glasgow and Edinburgh are further south.', source: 'general' },
  { text: 'How many nights in August?', source: 'missing' },
];
const idea = (name: string, country: string) => ({ name, area: '', country, kind: 'town', why: 'Lochs and hills.', best_time: 'Jun–Aug, mild', month: '2027-08' });

/** The stubbed network: the chat's rounds in order, discover's suggestion, and (slow) place lookups. */
function net(rounds: any[], lookupMs = 0) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    const first = typeof req.messages[0].content === 'string' ? req.messages[0].content : '';
    if (first.startsWith('Discover:')) return { body: { content: [{ type: 'text', text: JSON.stringify({ places: [idea('Fort William', 'GB'), idea('Aviemore', 'GB'), idea('Portree', 'GB'), idea('Pitlochry', 'GB')] }) }], usage, stop_reason: 'end_turn' } };
    if (first.startsWith('Place:') || first.startsWith('Country:')) { await sleep(lookupMs); return { body: { content: [{ type: 'text', text: JSON.stringify({ found: false }) }], usage, stop_reason: 'end_turn' } }; }
    reqs.push(req);
    const r = rounds[Math.min(i++, rounds.length - 1)];
    return { body: { content: r.map((b: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: b.name, input: b.input })), stop_reason: 'tool_use', usage } };
  } }]);
  return { fn: f.fn as any, calls: f.calls, reqs };
}
async function ask(rounds: any[], extra: any = {}, lookupMs = 0) {
  const store = new MemoryStore();
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, store);
  const n = net(rounds, lookupMs);
  const t0 = Date.now();
  const r = await askItinera({ screen: 'home', message: Q3, view: VIEW, turns: TURNS, today: '2026-12-12' },
    { settings, budget, store, fetch: n.fn, sources: { sample: false, nearby: travelpayoutsMonthFares('test-tp') }, data: fresh(), env: { ITINERA_ONE_PAGE: 'true' }, ...extra });
  return { r, n, ms: Date.now() - t0 };
}
const reply = (parts: any[]) => ({ name: REPLY_TOOL, input: { parts, cites: [], change_said: 'none', heard: 'question' } });

test('turn 3: the question is answered in the chat (Inverness, then the nights), with the conversation sent; no tool, no reset', async () => {
  const { r, n } = await ask([[reply(INVERNESS)]]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.tools, []);
  assert.deepEqual(r.body.actions, []);
  assert.match(r.body.parts[0].text, /Inverness is in the Highlands/);
  assert.equal(r.body.heard, 'question');
  // The model saw the whole conversation, not the last message alone.
  const sent = JSON.stringify(n.reqs[0].messages[0]);
  assert.match(sent, /scotland, auguest/);
  assert.match(sent, /fly into Inverness/);
  // Before any search a part marked missing carries no "Not in the search results" line.
  assert.equal(r.body.parts[1].source, 'trip');
});

test('the prompt: discover is for "where should I go" only; a question about places said is answered in words', () => {
  const d = askTools({ onePage: true }).find((t) => t.name === 'discover')!;
  assert.match(d.description, /where should I go/);
  assert.match(d.description, /never for a question about places said/);
  assert.match(askSystemPrompt({ onePage: true }), /which is nearer/);
});

test('a slow tool is stopped before the chat\'s bound: the reply keeps its time and the answer comes (no failure)', async () => {
  const INPUT = { words: 'the Highlands, closest place', from_city: 'Seattle', from_said: true, home_city: '', month: '2027-08', start: '', end: '', nights: -1, adults: -1, children_ages: [], drive_limit_h: -1, drive_said: '', more: false, drop: [], from_only: false, new_trip: false };
  const { r, n, ms } = await ask([[{ name: 'discover', input: INPUT }], [reply(INVERNESS)]], { totalMs: 1500, replyMs: 900, roundMs: 500 }, 3000);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(ms < 1500, `${ms} ms`);
  assert.deepEqual(r.log.late, ['discover']);
  assert.match(r.body.parts[0].text, /Inverness/);
  // The model was told the tool ran out of time, and nothing from it is on the page.
  assert.match(JSON.stringify(n.reqs[1].messages.at(-1)), /ran out of time/);
  assert.ok(!r.body.actions.some((a: any) => a.type === 'discover'));
  // What the stopped tool does afterwards never reaches this answer.
  await sleep(3200);
  assert.ok(!r.body.actions.some((a: any) => a.type === 'discover'));
});

test('the reply keeps its reserve by default (8 s of the 25)', () => {
  assert.equal(ASK_REPLY_RESERVE_MS, 8000);
});
