// READ-1 (2026-11-22): the trip reading, the chat, the city lookup, the entry page and the city guide answer
// without Haiku 5.5's default thinking, with the fixed prompt cached and one timing line per call; the chat's
// reply is a tool, so an action takes 2 rounds (tool, reply), not 3. A stubbed model only: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, readWithHaiku, INTAKE_MAX_TOKENS } from '../../lib/intake/haiku.ts';
import { calendarLine, systemPrompt } from '../../lib/intake/schema.ts';
import { buildAskRequest, askItinera, NOT_CHANGED_TEXT, ASK_MAX_TOKENS } from '../../lib/ask/loop.ts';
import { askTools, askReplyTool, askReplySchema, REPLY_TOOL } from '../../lib/ask/schema.ts';
import { buildCityRequest, CITY_MAX_TOKENS } from '../../lib/places-learned.ts';
import { buildEntryRequest, ENTRY_MAX_TOKENS, lookupEntry } from '../../lib/entry-sources.ts';
import { buildGuideRequest, guideInput, GUIDE_MAX_TOKENS } from '../../lib/city-guide.ts';
import { llmLogLine } from '../../lib/llm-log.ts';
import { nextOccurrence, fromWire, applyReading } from '../../lib/intake/index.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings, recorded } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const TODAY = '2026-11-22';
const ID = '11111111-2222-4333-8444-555555555555';
const ON = { ITINERA_ONE_PAGE: 'true' };
const CACHED = { type: 'ephemeral' };
/** A recorded Claude reading (Lisbon from Seattle), as the model sends it. */
const recordedReading = () => JSON.parse(recorded('anthropic-intake.json').content.find((b: any) => b.type === 'text').text);

/** console.log lines while fn runs (the timing lines), never printed. */
async function logged<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const log = console.log;
  const warn = console.warn;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  console.warn = () => {};
  try { return { out: await fn(), lines }; } finally { console.log = log; console.warn = warn; }
}

// ---- The trip reading -----------------------------------------------------------------------------

test('READ-1 reading request: no thinking, the fixed part cached, a 1,500-token cap', () => {
  const req: any = buildRequest('Lisbon with Aunt Zebulon', TODAY, data.places, liveSettings());
  assert.deepEqual(req.thinking, { type: 'disabled' });
  assert.equal(req.max_tokens, INTAKE_MAX_TOKENS);
  assert.equal(INTAKE_MAX_TOKENS, 1500);
  assert.equal(req.system.length, 1);
  assert.deepEqual(req.system[0].cache_control, CACHED);
  assert.equal(req.system[0].text, systemPrompt(data.places, TODAY));
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.output_config.effort, undefined, 'effort only matters with thinking on');
  // The traveler's words stay out of the cached part.
  assert.doesNotMatch(req.system[0].text, /Zebulon/);
  assert.equal(req.messages[0].content, 'Lisbon with Aunt Zebulon');
});

test('READ-1 the calendar fact: the next time each month comes, after today', () => {
  assert.equal(calendarLine('2026-11-22'), 'The next time each month comes (every date you write is after today): December 2026, January 2027, February 2027, March 2027, April 2027, May 2027, June 2027, July 2027, August 2027, September 2027, October 2027, November: 2026 after 2026-11-22, else 2027.');
  const jan = calendarLine('2027-01-15');
  assert.match(jan, /^The next time each month comes .*: February 2027, March 2027/);
  assert.match(jan, /December 2027, January: 2027 after 2027-01-15, else 2028\.$/);
  const dec = calendarLine('2026-12-31');
  assert.match(dec, /: January 2027, .*November 2027, December: 2026 after 2026-12-31, else 2027\.$/);
  // In the prompt, right after today's date.
  const lines = systemPrompt(data.places, TODAY).split('\n');
  assert.match(lines[0], /Today is 2026-11-22\.$/);
  assert.equal(lines[1], calendarLine(TODAY));
});

test('READ-1 the prompt says what thinking used to work out: a per-person budget as said, checked bags, no empty pref values', () => {
  const p = systemPrompt(data.places, TODAY);
  assert.match(p, /budget_usd: the budget in US dollars if stated, as said: a trip total, or a per-person amount as it is \(never multiplied; see loop4\.budget_kind\)/);
  assert.match(p, /checked_bags = a checked bag for each traveler \(carry-on only is "off"\)/);
  assert.match(p, /value \(never "" except for short_connections\)/);
});

test('READ-1 one timing line per reading: ms, tokens with the cache, usd priced with the cache, ok', async () => {
  const s = liveSettings();
  const { budget } = budgetFor(s);
  const reading = JSON.stringify({ hello: 'reading' });
  const usage = { input_tokens: 60, output_tokens: 480, cache_read_input_tokens: 6300, cache_creation_input_tokens: 0 };
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: () => ({ body: { content: [{ type: 'text', text: reading }], usage, stop_reason: 'end_turn' } }) }]);
  const { out, lines } = await logged(() => readWithHaiku('Lisbon', TODAY, data.places, { settings: s, budget, fetch: f.fn as any }));
  assert.equal(out.ok, true);
  const usd = ((60 + 0.1 * 6300) * 0.10 + 480 * 0.50) / 1e6;
  assert.equal(out.usd, usd);
  assert.deepEqual((out as any).tokens, { input: 60, output: 480, cache_read: 6300, cache_write: 0 });
  const line = lines.find((l) => l.startsWith('[intake]'))!;
  assert.match(line, /^\[intake\] reading \d+ ms in=60 cache_read=6300 cache_write=0 out=480 usd=0\.000309 ok$/);
  // A cut-off reading says why on the same line, and is not used.
  const cut = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: () => ({ body: { content: [{ type: 'text', text: '{"origin":' }], usage: { ...usage, output_tokens: 1500 }, stop_reason: 'max_tokens' } }) }]);
  const c = await logged(() => readWithHaiku('Lisbon', TODAY, data.places, { settings: s, budget, fetch: cut.fn as any }));
  assert.deepEqual([c.out.ok, (c.out as any).reason], [false, 'incomplete_output']);
  assert.match(c.lines.find((l) => l.startsWith('[intake]'))!, / incomplete_output$/);
});

test('READ-1 exact dates written for a month already past move one year on; a window already over keeps its note', async () => {
  assert.deepEqual(nextOccurrence({ start: '2026-02-20', end: '2026-02-27', nights: 7 }, TODAY), { start: '2027-02-20', end: '2027-02-27', nights: 7 });
  assert.deepEqual(nextOccurrence({ start: '2027-02-20', end: '2027-02-27' }, TODAY), { start: '2027-02-20', end: '2027-02-27' }, 'future dates unchanged');
  assert.deepEqual(nextOccurrence({ start: '2024-02-29', end: '2024-03-05' }, '2024-11-22'), { start: '2024-02-29', end: '2024-03-05' }, 'no Feb 29 next year: left to the checks');
  assert.deepEqual(nextOccurrence({ start: '2025-02-20', end: '2025-02-27' }, TODAY), { start: '2025-02-20', end: '2025-02-27' }, 'still past a year on: left to the checks');
  assert.deepEqual(nextOccurrence({ window_start: '2026-10-01', window_end: '2026-10-10' }, TODAY), { window_start: '2026-10-01', window_end: '2026-10-10' }, 'windows keep AC134');
  // Through the reading: the brief keeps Claude's reading, with the next February's dates.
  const text = 'Seattle to lisbon, feb 20, 4 nights in Lisbon, then 3 nights in porto, fly back feb 27th. I am going with my wife.';
  const base = parseTrip(text, data.places, TODAY, { multiCity: true });
  const wire = fromWire(structuredClone({ ...recordedReading(), dates: { start: '2026-02-20', end: '2026-02-27', nights: 7, window_start: '', window_end: '', window_quote: '' } }));
  const b = applyReading(base, wire, data.places, TODAY, { multiCity: true });
  assert.deepEqual([b.dates.start, b.dates.end, b.dates.nights], ['2027-02-20', '2027-02-27', 7]);
  // A window phrase with no dates: the keyword reading of that window, with the note.
  const t2 = 'Chicago to Paris mid-April, 5 nights';
  const w2 = fromWire(structuredClone({ ...recordedReading(), dates: { start: '', end: '', nights: 5, window_start: '', window_end: '', window_quote: 'mid-April' } }));
  const b2 = applyReading(parseTrip(t2, data.places, TODAY), w2, data.places, TODAY, {});
  assert.deepEqual(b2.dates.window, parseTrip(t2, data.places, TODAY).dates.window);
  assert.ok(b2.dates.window, 'the keyword reader has the window');
  assert.ok(b2.notes.includes('We used our usual reading of your dates.'));
});

// ---- The chat ---------------------------------------------------------------------------------------

test('READ-1 chat request: the reply is a tool (last, not strict), a tool every round, only reply at the bound, no thinking, cached', () => {
  for (const onePage of [false, true]) {
    const o = onePage ? { onePage: true } : {};
    const req: any = buildAskRequest('claude-haiku-5-5', [{ role: 'user', content: 'x' }], false, onePage);
    assert.deepEqual(req.tools.map((t: any) => t.name), [...askTools(o).map((t: any) => t.name), REPLY_TOOL]);
    const reply = req.tools.at(-1);
    assert.deepEqual(reply, askReplyTool(o));
    assert.deepEqual(reply.input_schema, askReplySchema(o));
    assert.equal(reply.strict, false, 'twelve strict tools overflow the grammar');
    assert.deepEqual(req.tool_choice, { type: 'any' });
    assert.deepEqual(req.thinking, { type: 'disabled' });
    assert.deepEqual(req.output_config, { effort: 'low' });
    assert.equal(req.output_config.format, undefined, 'the template is the reply tool now');
    assert.deepEqual(req.system[0].cache_control, CACHED);
    assert.deepEqual(req.cache_control, CACHED, 'the conversation is cached round to round');
    assert.equal(req.max_tokens, ASK_MAX_TOKENS);
    assert.match(req.system[0].text, /Answer only through reply\./);
    assert.doesNotMatch(req.system[0].text, /JSON template only/);
    const last: any = buildAskRequest('claude-haiku-5-5', [], true, onePage);
    assert.deepEqual(last.tool_choice, { type: 'tool', name: REPLY_TOOL });
  }
});

async function storedRun() {
  const store = new MemoryStore();
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => ID }, () => {});
  return store;
}

const replyInput = (text: string, said = 'none', heard = 'change') => ({ parts: [{ text, source: 'trip' }], cites: [], change_said: said, heard });
/** A model that answers each round with the given blocks (tool_use for a tool or the reply tool). */
function model(rounds: any[][]) {
  const reqs: any[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    reqs.push(JSON.parse(init.body));
    const r = rounds[Math.min(i++, rounds.length - 1)];
    const content = r.map((b: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: b.name, input: b.input }));
    return { body: { content, stop_reason: 'tool_use', usage: { input_tokens: 900, output_tokens: 80, cache_read_input_tokens: 8000, cache_creation_input_tokens: 0 } } };
  } }]);
  return { fn: f.fn, reqs };
}
const PAGE = { sections: [{ title: 'Your picks', items: [], lines: ['Flights · Lisbon hotel · Your plan'] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: ['flights-all', 'hotels-all', 'checks'] } };

async function ask(message: string, rounds: any[][]) {
  const store = await storedRun();
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, store);
  const m = model(rounds);
  const { out, lines } = await logged(() => askItinera({ screen: 'plans', message, run_id: ID, page: PAGE, view: { state: 'results', trips: [], categories: [] }, today: '2026-11-16' },
    { settings, budget, store, fetch: m.fn as any, sources: { sample: false }, data, env: ON, now: () => NOW }));
  return { r: out, m, lines };
}

const goStart = { name: 'go_to', input: { place: 'start', view: '' } };

test('READ-1 a question answered through reply: one round', async () => {
  const { r, m } = await ask('is Lisbon hilly?', [[{ name: REPLY_TOOL, input: replyInput('Yes, Lisbon is hilly.', 'none', 'question') }]]);
  assert.equal(r.status, 200);
  assert.equal(m.reqs.length, 1);
  assert.deepEqual(r.body.parts.map((p: any) => p.text), ['Yes, Lisbon is hilly.']);
  assert.equal(r.body.heard, 'question');
  assert.deepEqual(r.body.actions, []);
});

test('READ-1 an action: the tool, then reply: two rounds, no nudge, the page action made by the tool', async () => {
  const { r, m, lines } = await ask('start over', [[goStart], [{ name: REPLY_TOOL, input: replyInput('The page is back at its first box.', 'go') }]]);
  assert.equal(r.status, 200);
  assert.equal(m.reqs.length, 2);
  assert.equal(r.log.unbacked, undefined);
  assert.deepEqual(r.body.actions.map((a: any) => [a.type, a.place]), [['go', 'start']]);
  // Round 2 carries the tool's result, and the tool call, in the history.
  const hist = m.reqs[1].messages;
  assert.equal(hist.at(-2).role, 'assistant');
  assert.deepEqual(hist.at(-2).content.map((b: any) => b.name), ['go_to']);
  assert.equal(hist.at(-1).content[0].type, 'tool_result');
  // One line for the message, with each round's time and the tokens.
  const line = lines.find((l) => l.startsWith('[ask]'))!;
  assert.match(line, /^\[ask\] plans done rounds=2 tools=go_to ms=\d+ round_ms=\d+,\d+ in=1800 cache_read=16000 cache_write=0 out=160 usd=0\.\d+ .*actions=go/);
});

test('READ-1 a reply sent beside a page move that worked is kept: one round (same_round)', async () => {
  const { r, m, lines } = await ask('start over', [[goStart, { name: REPLY_TOOL, input: replyInput('The page is back at its first box.', 'go') }]]);
  assert.equal(r.status, 200);
  assert.equal(m.reqs.length, 1);
  assert.equal(r.log.same_round, true);
  assert.deepEqual(r.body.actions.map((a: any) => a.place), ['start']);
  assert.match(lines.find((l) => l.startsWith('[ask]'))!, / same_round /);
});

test('READ-1 a reply sent beside a tool whose result it needs (or a move that failed) waits for the results', async () => {
  // get_flight returns facts the reply should use: the early reply is left out, and asked again.
  const look = await ask('tell me about the United flight', [[{ name: 'get_flight', input: { id: 'lis-ua' } }, { name: REPLY_TOOL, input: replyInput('It is a good flight.', 'none', 'question') }], [{ name: REPLY_TOOL, input: replyInput('United, 1 stop.', 'none', 'question') }]]);
  assert.equal(look.r.status, 200);
  assert.equal(look.m.reqs.length, 2);
  assert.deepEqual(look.r.body.parts.map((p: any) => p.text), ['United, 1 stop.']);
  assert.deepEqual(look.m.reqs[1].messages.at(-2).content.map((b: any) => b.name), ['get_flight'], 'the early reply is not in the history');
  // A move the page can't make: no action, so the early reply ("done") is not kept.
  const bad = await ask('the Rome hotels', [[{ name: 'go_to', input: { place: 'hotel_rome', view: '' } }, { name: REPLY_TOOL, input: replyInput('Here are the Rome hotels.', 'go') }], [{ name: REPLY_TOOL, input: replyInput('Rome is not on this trip.', 'none') }]]);
  assert.equal(bad.m.reqs.length, 2);
  assert.deepEqual(bad.r.body.actions, []);
  assert.deepEqual(bad.r.body.parts.map((p: any) => p.text), ['Rome is not on this trip.']);
});

test('READ-1 the honest-reply guard (G2b) is unchanged: a reply that claims a change no tool made is sent back, then the honest line', async () => {
  // Claims a move with no tool: the note goes back as the reply tool's result; the model then moves and replies.
  const fixed = await ask('start over', [[{ name: REPLY_TOOL, input: replyInput('Done, back at the start.', 'go') }], [goStart], [{ name: REPLY_TOOL, input: replyInput('The page is back at its first box.', 'go') }]]);
  assert.equal(fixed.r.status, 200);
  assert.equal(fixed.m.reqs.length, 3);
  assert.equal(fixed.r.log.unbacked, 1);
  const note = fixed.m.reqs[1].messages.at(-1).content[0];
  assert.deepEqual([note.type, note.is_error, note.tool_use_id], ['tool_result', true, fixed.m.reqs[1].messages.at(-2).content[0].id]);
  assert.match(note.content, /^Your reply says a change was made \(go\), but no tool made it in this message/);
  assert.deepEqual(fixed.r.body.actions.map((a: any) => a.place), ['start']);
  // Claims it every time: the honest line, nothing on the page.
  const never = await ask('start over', [[{ name: REPLY_TOOL, input: replyInput('Done, back at the start.', 'go') }]]);
  assert.equal(never.r.status, 200);
  assert.deepEqual(never.r.body.parts.map((p: any) => p.text), [NOT_CHANGED_TEXT]);
  assert.deepEqual(never.r.body.actions, []);
});

test('READ-1 a reply tool with an unreadable template is an error, never a made-up answer', async () => {
  const { r } = await ask('hi', [[{ name: REPLY_TOOL, input: { parts: [] } }]]);
  assert.deepEqual([r.status, r.body.reason, r.log.reason], [502, 'llm', 'invalid_output']);
});

// ---- The city lookup, the entry page, the city guide -------------------------------------------------

test('READ-1 city lookup, entry page and city guide: the fixed prompt cached, sane caps; no thinking except the city lookup (PLACE-2)', () => {
  const s = liveSettings();
  const city: any = buildCityRequest('Istanbul', s);
  const entry: any = buildEntryRequest('TR', s);
  const guide: any = buildGuideRequest(guideInput({ text: 'walkable', dates: { start: '2027-02-20' } }, 'lisbon', data.places), s);
  for (const [req, cap] of [[city, CITY_MAX_TOKENS], [entry, ENTRY_MAX_TOKENS], [guide, GUIDE_MAX_TOKENS]] as const) {
    assert.deepEqual(req.thinking, { type: 'disabled' }); // PLACES-3: the city lookup's first pass too
    assert.deepEqual(req.system[0].cache_control, CACHED);
    assert.equal(req.max_tokens, cap);
    assert.equal(req.output_config.format.type, 'json_schema');
  }
  assert.deepEqual([CITY_MAX_TOKENS, ENTRY_MAX_TOKENS, GUIDE_MAX_TOKENS], [6000, 300, 1200]);
  assert.equal(city.output_config.effort, undefined);
  const deep: any = buildCityRequest('Istanbul', s, 'deep'); // PLACE-2: the deep pass thinks before it ranks the airports
  assert.deepEqual([deep.thinking, deep.output_config.effort], [{ type: 'adaptive' }, 'medium']);
});

test('READ-1 the entry lookup logs one timing line (ok, neutral or why not)', async () => {
  const s = liveSettings();
  const { budget } = budgetFor(s);
  const page = { found: true, name: 'Türkiye', url: 'https://www.mfa.gov.tr/visa-information-for-foreigners.en.mfa', publisher: 'Türkiye’s Ministry of Foreign Affairs' };
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: () => ({ body: { content: [{ type: 'text', text: JSON.stringify(page) }], usage: { input_tokens: 300, output_tokens: 75 }, stop_reason: 'end_turn' } }) }]);
  const { out, lines } = await logged(() => lookupEntry('TR', { settings: s, budget, fetch: f.fn as any }));
  assert.equal(out.ok, true);
  assert.match(lines.find((l) => l.startsWith('[entry]'))!, /^\[entry\] TR \d+ ms in=300 cache_read=0 cache_write=0 out=75 usd=0\.000068 ok$/);
});

test('READ-1 the timing line format', () => {
  assert.equal(llmLogLine('places', 'Istanbul', 1650.4, { in: 310, out: 402, cache_read: 0, cache_write: 0 }, 0.0002320001, 'ok'), '[places] Istanbul 1650 ms in=310 cache_read=0 cache_write=0 out=402 usd=0.000232 ok');
  assert.equal(llmLogLine('entry', 'TR', 12000, undefined, 0, 'timeout'), '[entry] TR 12000 ms usd=0 timeout');
});
