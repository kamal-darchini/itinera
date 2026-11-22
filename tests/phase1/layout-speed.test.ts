// LAYOUT-1 (2026-11-22): the AI layout lands in seconds, not at the 15 s timeout.
// Cause: Claude Haiku 5.5 thinks before answering unless told not to; on this call the thinking was ~85% of
// the output. Now: no thinking, the fixed part cached, hotels referred to by id, a 2,000-token cap, one
// timing line per call. Every reply here is a stub: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { llmUsd, llmUsdCached } from '../../lib/cost.ts';
import { validateBrief } from '../../lib/validate.ts';
import { composeLayout, buildLayoutRequest, layoutSchema, layoutSystemPrompt, layoutLogLine, withHotelNames, LAYOUT_MAX_TOKENS, LAYOUT_TIMEOUT_MS } from '../../lib/layout.ts';
import { checkLayout } from '../../src/curation/layout.js';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const isLayoutCall = (u: string, init: any) => u === ANTHROPIC && String(init?.body || '').includes('compare_rows');
const USAGE = { input_tokens: 5800, output_tokens: 540, cache_read_input_tokens: 2255, cache_creation_input_tokens: 0 };
const reply = (plan: any, usage: any = USAGE) => ({ body: { content: [{ type: 'text', text: JSON.stringify(plan) }], usage, stop_reason: 'end_turn' } });
const LISTS = {
  plans_page: ['lead', 'compare_table', 'notes', 'how_we_picked'],
  compare_rows: ['stay', 'class', 'reviews', 'total', 'flight', 'prices'],
  plan_page: ['why', 'stays', 'journey', 'flight_timeline', 'breakdown', 'book'],
  emphasis: ['walk'], alternatives: [],
};

/** A reply that uses every part of the input the layout can use: a why line per plan quoting its own facts, a note on every hotel. */
function fullReply(input: any) {
  const facts = (p: any) => {
    const st = p.stay || (p.stays || [])[0] || {};
    return [p.total, st.reviews, st.to_area || st.walk].filter(Boolean).join(', ');
  };
  return {
    ...LISTS,
    alternatives: input.plans.filter((p: any) => p.key !== 'cheapest').slice(0, 2).map((p: any) => p.key),
    why_lines: input.plans.map((p: any) => ({ plan: p.key, line: `For ${facts(p)}`.slice(0, 120), caveat: p.caveats.length ? 'Misses one of your checks' : '' })),
    area_notes: input.hotels.map((h: any) => ({ hotel: h.id, words: h.shown ? 'quiet, hilly, viewpoints' : '', transfer: h.shown ? 'the metro or a taxi' : '', story: h.about ? 'restored former convent' : '' })),
  };
}

async function oneCity(respond: (input: any) => any, extra: Record<string, string> = {}) {
  const settings = liveSettings({ ITINERA_AI_LAYOUT: 'true', ...extra });
  const { budget, store } = budgetFor(settings);
  let input: any = null;
  let req: any = null;
  const f = fakeFetch([{ match: isLayoutCall, respond: (_u: string, init: any) => { req = JSON.parse(init.body); input = JSON.parse(req.messages[0].content); return respond(input); } }, ...providerRoutes().filter((r) => !r.match(ANTHROPIC, {}))]);
  const events: SearchEvent[] = [];
  let n = 0;
  await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + (n++), newId: () => 'run-1' }, (e) => events.push(e));
  return { input, req, events, budget, run: await store.getRun('run-1') };
}

async function twoCity(respond: (input: any) => any) {
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true', ITINERA_AI_LAYOUT: 'true' });
  const { budget, store } = budgetFor(settings);
  const sources: any = { ...chooseSources(readSettings({}), {}), sample: false }; // the sample flights and stays, treated as live
  let input: any = null;
  const f = fakeFetch([{ match: (u: string) => u === ANTHROPIC, respond: (_u: string, init: any) => { input = JSON.parse(JSON.parse(init.body).messages[0].content); return respond(input); } }]);
  const text = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(text, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  await runSearch(brief, {}, { settings, budget, store, sources, fetch: f.fn as any, data, now: () => NOW, newId: () => 'mc-speed' }, (e) => events.push(e));
  return { input, events, run: await store.getRun('mc-speed') };
}

function quiet<T>(fn: () => Promise<T>): Promise<{ out: T; logs: string[]; warns: string[] }> {
  const log = console.log; const warn = console.warn;
  const logs: string[] = []; const warns: string[] = [];
  console.log = (...a: any[]) => { logs.push(a.join(' ')); };
  console.warn = (...a: any[]) => { warns.push(a.join(' ')); };
  return fn().then((out) => ({ out, logs, warns })).finally(() => { console.log = log; console.warn = warn; });
}

// ---- The request ---------------------------------------------------------------------------
test('LAYOUT-1: the request runs without thinking, caches the fixed part, and caps the reply at 2,000 tokens', () => {
  const req: any = buildLayoutRequest({ trip: {}, plans: [], hotels: [] }, liveSettings());
  assert.deepEqual(req.thinking, { type: 'disabled' }, 'Haiku 5.5 thinks by default: ~85% of the output and ~10 s on this call');
  assert.deepEqual(req.system, [{ type: 'text', text: layoutSystemPrompt(), cache_control: { type: 'ephemeral' } }]);
  assert.equal(req.max_tokens, 2000);
  assert.equal(LAYOUT_MAX_TOKENS, 2000);
  assert.equal(LAYOUT_TIMEOUT_MS, 15000, 'the timeout stays; the call now lands in 3–5 s');
  // No sampling parameters (Haiku 5.5 refuses them) and no effort override: thinking off is the lever.
  for (const k of ['temperature', 'top_p', 'top_k']) assert.equal(k in req, false);
  assert.deepEqual(Object.keys(req.output_config), ['format']);
  // The cached part never changes between searches: the system prompt and the schema are the same bytes every time.
  const again: any = buildLayoutRequest({ trip: { words: 'other' }, plans: [{ key: 'x' }], hotels: [] }, liveSettings());
  assert.equal(JSON.stringify(again.system), JSON.stringify(req.system));
  assert.equal(JSON.stringify(again.output_config), JSON.stringify(req.output_config));
  assert.match(layoutSchema().properties.area_notes.items.properties.hotel.description, /id from "hotels"/);
});

// ---- The trimmed input carries everything the layout uses -------------------------------------
test('LAYOUT-1: 1 city: the input has every fact the layout uses; a reply using all of it keeps every line and note', async () => {
  const { input, events, run } = await oneCity((i) => reply(fullReply(i)));
  assert.ok(input && input.plans.length >= 2 && input.hotels.length >= 1, `${input?.plans.length} plans, ${input?.hotels.length} hotels`);
  // The traveler's words and what was switched on: what the order and the lines follow.
  assert.deepEqual(Object.keys(input.trip), ['words', 'travelers', 'switched_on', 'near', 'budget', 'nights', 'prefs', 'wishes', 'arrive', 'cities']);
  assert.deepEqual(input.trip.cities, ['lisbon']);
  // Per plan: its key (alternatives, why lines), label, pre-formatted total, the flight and stay facts and its caveats.
  for (const p of input.plans) {
    assert.deepEqual(Object.keys(p).filter((k) => k !== 'cabin'), ['key', 'label', 'total', 'flight', 'stay', 'caveats']);
    assert.match(p.total, /^\$[\d,]+$/);
    assert.deepEqual(Object.keys(p.flight), ['airline', 'stops', 'out', 'back', 'longest_layover', 'overnight']);
    assert.deepEqual(Object.keys(p.stay), ['name', 'stars', 'walk', 'to_area', 'reviews', 'nights', 'free_cancellation']);
  }
  // Per hotel: an id for the reply, the name, where it is, its type and its own words; the first 12 shown.
  for (const [i, h] of input.hotels.entries()) {
    assert.deepEqual(Object.keys(h), ['id', 'name', 'area', 'type', 'about', 'shown']);
    assert.equal(h.id, `h${i + 1}`);
    assert.equal(h.shown, i < 12);
  }
  // Never raw provider data.
  assert.doesNotMatch(JSON.stringify(input), /https?:|price_total|hotel_id|booking|retrieved_at/);
  // The layout landed with every why line and every note, mapped back to the hotel names.
  const lay: any = events.find((e) => e.type === 'layout');
  assert.ok(lay, 'the layout event went out');
  assert.deepEqual(Object.keys(lay.layout.why_lines).sort(), input.plans.map((p: any) => p.key).sort(), 'every why line passed the number check (its numbers come from the input)');
  const shown = input.hotels.filter((h: any) => h.shown).map((h: any) => h.name);
  assert.deepEqual(Object.keys(lay.layout.area_notes).sort(), [...shown].sort());
  assert.deepEqual(Object.keys(lay.layout.transfer_notes).sort(), [...shown].sort());
  assert.deepEqual(Object.keys(lay.layout.stories).sort(), input.hotels.filter((h: any) => h.about).map((h: any) => h.name).sort());
  assert.deepEqual((run as any).layout.dropped || [], []);
  assert.deepEqual((run as any).layout.tokens, { in: 5800, out: 540, cache_read: 2255, cache_write: 0 });
});

test('LAYOUT-1: 2 cities: each stay and hotel names its own city; flights per leg; a full reply keeps every line and note', async () => {
  const { input, events, run } = await twoCity((i) => reply(fullReply(i)));
  assert.equal(input.multi, true);
  assert.deepEqual(input.trip.cities, ['lisbon', 'porto']);
  for (const p of input.plans) {
    assert.deepEqual(Object.keys(p), ['key', 'label', 'total', 'flights', 'stays', 'caveats']);
    assert.equal(p.flights.length, 3, 'out, between, back');
    assert.deepEqual(p.stays.map((s: any) => s.city), ['lisbon', 'porto']);
    for (const st of p.stays) assert.deepEqual(Object.keys(st), ['name', 'city', 'stars', 'to_area', 'reviews', 'nights', 'free_cancellation']);
  }
  assert.ok(input.hotels.length >= 4);
  for (const [i, h] of input.hotels.entries()) {
    assert.deepEqual(Object.keys(h), ['id', 'name', 'city', 'area', 'type', 'about', 'shown']);
    assert.equal(h.id, `h${i + 1}`);
    assert.ok(['lisbon', 'porto'].includes(h.city), `${h.name}: ${h.city}`);
  }
  assert.ok(new Set(input.hotels.map((h: any) => h.city)).size === 2, 'hotels from both cities');
  const lay: any = events.find((e) => e.type === 'layout');
  assert.deepEqual(Object.keys(lay.layout.why_lines).sort(), input.plans.map((p: any) => p.key).sort());
  assert.deepEqual(Object.keys(lay.layout.area_notes).sort(), input.hotels.filter((h: any) => h.shown).map((h: any) => h.name).sort());
  assert.equal(run!.layout!.source, 'ai');
});

// ---- Ids in the reply ------------------------------------------------------------------------
test('LAYOUT-1: the reply names hotels by id; a copied name still works; an unknown id is dropped; an id never allows a number', async () => {
  const input = { plans: [{ key: 'cheapest', total: '$900' }], hotels: [{ id: 'h1', name: 'Casa A', about: 'Old palace' }, { id: 'h2', name: 'Casa B' }, { id: 'h12', name: 'Casa C' }] };
  const raw = { area_notes: [
    { hotel: 'h1', words: 'old town', transfer: 'a taxi', story: 'former palace' },
    { hotel: 'Casa B', words: 'riverside', transfer: '', story: '' },
    { hotel: 'h9', words: 'nowhere', transfer: '', story: '' },
  ] };
  const mapped = withHotelNames(raw, input);
  assert.deepEqual(mapped.area_notes.map((a: any) => a.hotel), ['Casa A', 'Casa B', 'h9']);
  assert.equal(withHotelNames(null, input), null);
  assert.deepEqual(withHotelNames({ plans_page: [] }, input), { plans_page: [] });
  // Through the real call: "12 min walk" has a number that is only in an id (h12): the why line is dropped.
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const result = { plans: [{ key: 'cheapest', label: 'Lowest price', total: 900, flight: { directions: [], stops_max: 0, airline: 'X' }, stay: { name: 'Casa A', review: null, cancellation: { free: false } } }],
    hotels: Array.from({ length: 12 }, (_, i) => ({ name: `Casa ${i}`, total: 100, failures: [] })) };
  const f = fakeFetch([{ match: () => true, respond: () => reply({ ...LISTS, why_lines: [{ plan: 'cheapest', line: 'Only a 12 min walk', caveat: '' }], area_notes: [{ hotel: 'h12', words: 'quiet', transfer: '', story: '' }] }) }]);
  const out = await composeLayout(result, { text: 'x' }, { settings, budget, fetch: f.fn as any });
  assert.equal(out.log.source, 'ai');
  assert.deepEqual(out.layout.why_lines, {}, 'the 12 is not in the summary (h12 is an id, not a fact)');
  assert.ok(out.log.dropped!.includes('why_lines:cheapest'));
  assert.deepEqual(out.layout.area_notes, { 'Casa 10': 'Quiet' }, 'h12 is the 12th hotel: Casa A (the plan stay), then Casa 0…Casa 10');
  // checkLayout on its own still works by name (the page and older replies).
  assert.deepEqual(checkLayout({ area_notes: [{ hotel: 'Casa A', words: 'old town', transfer: '', story: '' }] }, { plans: [], hotels: [{ name: 'Casa A' }] }).layout!.area_notes, { 'Casa A': 'Old town' });
});

// ---- One timing line per call ------------------------------------------------------------------
test('LAYOUT-1: one timing line per layout call: ms, tokens in/out with the cache, usd, ok', async () => {
  const { out, logs } = await quiet(() => oneCity(() => reply(LISTS)));
  const lines = logs.filter((l) => / layout /.test(l));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[run run-1\] layout ai \d+ ms in=5800 cache_read=2255 cache_write=0 out=540 usd=0\.\d+ ok$/);
  // The cost is priced with the cache: reads at 0.1× the input price.
  const s = liveSettings();
  const usd = Math.round(llmUsdCached(USAGE, s) * 1e6) / 1e6;
  assert.equal(out.run!.layout!.usd, usd);
  assert.ok(usd < llmUsd({ input_tokens: 5800 + 2255, output_tokens: 540 }, s));
  assert.ok(lines[0].endsWith(`usd=${usd} ok`));
  assert.equal(llmUsdCached({ input_tokens: 1000, output_tokens: 0, cache_creation_input_tokens: 1000, cache_read_input_tokens: 1000 }, s), llmUsd({ input_tokens: 2350, output_tokens: 0 }, s));
  assert.equal(layoutLogLine('r', { source: 'default', plan: null, ms: 15002, usd: 0, reason: 'timeout' }), '[run r] layout default 15002 ms usd=0 timeout');
});

// ---- Fallback on a timeout -------------------------------------------------------------------
test('LAYOUT-1: a timeout → the plans stand as sent, no layout event, nothing billed, one line saying timeout', async () => {
  const abort = () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
  const { out, logs, warns } = await quiet(() => oneCity(() => abort()));
  const types = out.events.map((e) => e.type).filter((t) => t !== 'step' && t !== 'flights');
  assert.deepEqual(types, ['result'], 'the plans went out; no layout followed');
  assert.deepEqual([out.run!.layout!.source, out.run!.layout!.reason, out.run!.layout!.usd], ['default', 'timeout', 0]);
  assert.equal(out.run!.status, 'done');
  assert.equal((await out.budget.usage()).llm_usd_today, 0, 'the reservation was released');
  const lines = logs.filter((l) => / layout /.test(l));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[run run-1\] layout default \d+ ms usd=0 timeout$/);
  assert.equal(warns.filter((w) => /Anthropic HTTP 0/.test(w)).length, 0, 'no second line for a timeout');
  // A cut-off reply (the old failure with thinking eating the cap) still falls back.
  const cut = await quiet(() => oneCity(() => ({ body: { content: [{ type: 'text', text: '{"plans_page":[' }], usage: { input_tokens: 5800, output_tokens: 2000 }, stop_reason: 'max_tokens' } })));
  assert.deepEqual([cut.out.run!.layout!.source, cut.out.run!.layout!.reason], ['default', 'incomplete_output']);
  assert.ok(cut.out.run!.layout!.usd > 0, 'a cut-off reply was billed and is counted');
  assert.match(cut.logs.find((l) => / layout /.test(l))!, /layout default \d+ ms in=5800 cache_read=0 cache_write=0 out=2000 usd=0\.\d+ incomplete_output$/);
});
