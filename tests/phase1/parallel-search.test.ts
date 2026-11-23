// SPEED-1: a 2-city search runs its independent parts side by side (the flight legs at once, each city's
// hotels as soon as its dates are known, at most 2 hotel searches in flight), with the same paid calls as
// one part at a time. Every provider here is a stub with fake timings (1 ms here ≈ 100 ms live: Ignav one-way
// ≈ 4 s, LiteAPI hotel list ≈ 1.5 s and rates ≈ 6 s per 50 hotels, Haiku ≈ 3.5 s): no network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { limiter } from '../../lib/concurrency.ts';
import { liteapiStays, LITEAPI_BUSY_PAUSE_MS } from '../../lib/providers/liteapi.ts';
import { readSettings } from '../../lib/settings.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField, multiCityDates } from '../../src/intake/parse.js';
import { multiSearchRows } from '../../src/curation/present-multi.js';
import { searchChatLines } from '../../src/curation/present.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const BL = 'https://ignav.com/api/fares/booking-links';
const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');

/** An itinerary of the stub with other times (each segment [departure, arrival] in UTC) and its own id. */
const retimed = (it: any, id: string, times: [string, string][], price = it.price.amount) => ({
  ...it, ignav_id: id, price: { ...it.price, amount: price },
  outbound: { ...it.outbound, segments: it.outbound.segments.map((s: any, i: number) => ({ ...s, departure_time_utc: times[i][0], arrival_time_utc: times[i][1] })) },
});
// Two landing days for Lisbon (Mar 4, Mar 5) and for Porto (Mar 7, just after midnight Mar 8): 2 stay windows each,
// as live 2-city runs search (LiteAPI 13 calls = 4 windows × (list + 2 rates) + the types lookup).
const LIS2 = retimed(STUB['SEA>LIS'].itineraries[0], 'ow-ua-sea-lis-2', [['2027-03-04T07:05:00Z', '2027-03-04T12:30:00Z'], ['2027-03-04T16:45:00Z', '2027-03-05T00:15:00Z']], 990);
const OPO2 = retimed(STUB['LIS>OPO'].itineraries[0], 'ow-tp-lis-opo-2', [['2027-03-07T22:30:00Z', '2027-03-08T00:20:00Z']], 150);
const ITS: Record<string, any[]> = { 'SEA>LIS': [STUB['SEA>LIS'].itineraries[0], LIS2], 'LIS>OPO': [STUB['LIS>OPO'].itineraries[0], OPO2], 'OPO>SEA': STUB['OPO>SEA'].itineraries };

/** 100 hotels around the anchor the list call asks about (2 rates calls of 50 each), from the 3 recorded ones. */
function hotelsNear(u: string) {
  const body = recorded('real-liteapi-hotels.json');
  const q = new URL(u).searchParams;
  const lat = Number(q.get('latitude'));
  const lng = Number(q.get('longitude'));
  const city = lat > 40 ? 'opo' : 'lis';
  return { ...body, data: Array.from({ length: 100 }, (_, i) => {
    const h = body.data[i % body.data.length];
    return { ...h, id: `lp-${city}-${i}`, name: `${h.name} ${i}`, latitude: lat + ((i % 10) - 5) * 0.0012, longitude: lng + (Math.floor(i / 10) - 5) * 0.0012 };
  }) };
}
function ratesFor(init: any) {
  const rec = recorded('real-liteapi-rates.json');
  const ids: string[] = JSON.parse(init.body).hotelIds;
  return { ...rec, data: ids.map((id, i) => ({ ...rec.data[i % rec.data.length], hotelId: id })) };
}
const isArrange = (u: string, init: any) => u === ANTHROPIC && String(init?.body || '').includes('You arrange the cards');
const reply = (body: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(body) }], usage: { input_tokens: 1400, output_tokens: 180, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, stop_reason: 'end_turn' } });
const LAYOUT = { plans_page: ['lead', 'compare_table', 'notes', 'how_we_picked'], compare_rows: ['total', 'prices'], plan_page: ['why', 'journey', 'flight_timeline', 'stays', 'breakdown', 'book'], emphasis: [], alternatives: [], why_lines: [], area_notes: [] };

type Opts = { mode?: 'flight' | 'ground'; env?: Record<string, string>; ms?: Partial<Record<string, number>>; legMs?: Record<string, number>; ignav?: (key: string, n: number) => any; rates?: (init: any, n: number) => any; its?: Record<string, any[]>; bl?: (init: any) => any; shared?: ReturnType<typeof budgetFor>; id?: string };

/** The provider stubs: each answers after its fake time; spans and the most calls in flight per provider are kept. */
function providers(o: Opts) {
  const ms = { ignav: 40, list: 15, rates: 60, types: 4, anthropic: 35, bl: 20, ...o.ms };
  const its = o.its || ITS;
  let ig = 0;
  let rt = 0;
  const f = fakeFetch([
    { match: (u) => u === 'https://ignav.com/api/fares/one-way', respond: (_u, init) => {
      const b = JSON.parse(init.body);
      const key = `${b.origin}>${b.destination}`;
      const special = o.ignav ? o.ignav(key, ++ig) : null;
      return special || { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, itineraries: its[key] || [] } };
    } },
    { match: (u) => u === BL, respond: (_u, init) => (o.bl ? o.bl(init) : { status: 500, body: {} }) },
    { match: (u) => u.includes('/data/hotels?'), respond: (u) => ({ body: hotelsNear(u) }) },
    { match: (u) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u) => u.endsWith('/hotels/rates'), respond: (_u, init) => (o.rates && o.rates(init, ++rt)) || { body: ratesFor(init) } },
    { match: isArrange, respond: () => reply({ steps: [] }) },
    { match: (u) => u === ANTHROPIC, respond: () => reply(LAYOUT) },
  ]);
  const kind = (u: string) => (u.includes('ignav') ? 'ignav' : u.includes('liteapi') ? 'liteapi' : 'anthropic');
  const route = (init: any) => { const b = JSON.parse(init.body); return `${b.origin}>${b.destination}`; };
  const wait = (u: string, init: any) => (u.includes('/one-way') ? (o.legMs && o.legMs[route(init)]) ?? ms.ignav : u === BL ? ms.bl : u.includes('/data/hotels?') ? ms.list : u.endsWith('/hotels/rates') ? ms.rates : u.endsWith('/hotelTypes') ? ms.types : ms.anthropic);
  const t0 = performance.now();
  const spans: { kind: string; url: string; body: string; start: number; end: number }[] = [];
  const inflight: Record<string, number> = {};
  const peak: Record<string, number> = {};
  const fn = async (u: string, init: any = {}) => {
    const k = kind(u);
    const span = { kind: k, url: u, body: String(init.body || ''), start: performance.now() - t0, end: -1 };
    spans.push(span);
    inflight[k] = (inflight[k] || 0) + 1;
    peak[k] = Math.max(peak[k] || 0, inflight[k]);
    try {
      await new Promise((r) => setTimeout(r, wait(u, init)));
      return await f.fn(u, init);
    } finally {
      inflight[k] -= 1;
      span.end = performance.now() - t0;
    }
  };
  return { fn, spans, peak, t0 };
}

const brief = (mode: 'flight' | 'ground') => validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', mode, data.places), data.places, TODAY, { multiCity: true });

async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const { log, error, warn } = console;
  console.log = console.error = console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, { log, error, warn }); }
}

/** One 2-city search on the stubs, on the one page with the AI layout on (the arrangement calls run too). */
async function search(o: Opts = {}) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_AI_LAYOUT: 'true', ITINERA_RESULT_CACHE_MIN: '0', ...o.env });
  const { budget, store } = o.shared || budgetFor(settings);
  const p = providers(o);
  const events: any[] = [];
  const at: number[] = [];
  const id = o.id || 'sp-1';
  await quiet(() => runSearch(brief(o.mode || 'flight'), {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: p.fn as any, data, now: () => NOW, newId: () => id, env: { ITINERA_ONE_PAGE: 'true' } },
    (e) => { events.push(e); at.push(performance.now() - p.t0); }));
  const ix = (pred: (e: any) => boolean) => events.findIndex(pred);
  const time = (pred: (e: any) => boolean) => at[ix(pred)];
  return { events, at, ix, time, ...p, budget, store, run: await store.getRun(id), result: events.find((e) => e.type === 'result')?.result, last: events.at(-1) };
}
const seq = { ITINERA_PARALLEL_SEARCH: 'false' };
const sig = (s: { kind: string; url: string; body: string }) => `${s.kind} ${s.url} ${s.body}`;
const count = (spans: any[], k: string) => spans.filter((s) => s.kind === k).length;

// ---- The same calls -----------------------------------------------------------------------------

test('Same paid calls side by side as one at a time: every request identical (flight and train between), the same plans, the same run log', async () => {
  for (const mode of ['flight', 'ground'] as const) {
    const one = await search({ mode, env: seq });
    const par = await search({ mode });
    assert.equal(one.result.multi, true);
    assert.ok(one.result.plans.length >= 1, `${mode}: plans`);
    for (const k of ['ignav', 'liteapi', 'anthropic']) assert.equal(count(par.spans, k), count(one.spans, k), `${mode}: ${k} calls`);
    assert.deepEqual(par.spans.map(sig).sort(), one.spans.map(sig).sort(), `${mode}: the same requests, bodies included`);
    assert.deepEqual((await par.budget.usage()).calls_today, (await one.budget.usage()).calls_today);
    assert.deepEqual(par.run!.cost!.calls, one.run!.cost!.calls);
    assert.deepEqual(par.result, one.result, `${mode}: the same result`);
    assert.deepEqual(par.run!.steps.map((s: any) => s.step), one.run!.steps.map((s: any) => s.step));
    assert.deepEqual(par.run!.steps.filter((s: any) => s.step === 'stays_city').map((s: any) => s.details), one.run!.steps.filter((s: any) => s.step === 'stays_city').map((s: any) => s.details));
    if (mode === 'flight') {
      // 3 legs; 4 windows × (list + 2 rates) + one hotel-types lookup (shared by the windows searched together); 3 Haiku calls
      // + HOTEL-1's 2 calls side by side judging the hotels never judged before (historic or not).
      assert.deepEqual([count(par.spans, 'ignav'), count(par.spans, 'liteapi'), count(par.spans, 'anthropic')], [3, 13, 5]);
      assert.equal(par.spans.filter((s) => s.url.endsWith('/hotelTypes')).length, 1);
      assert.deepEqual(par.run!.steps.filter((s: any) => s.step === 'stays_city').map((s: any) => s.details.windows), [['2027-03-04>2027-03-07', '2027-03-05>2027-03-07'], ['2027-03-07>2027-03-10', '2027-03-08>2027-03-10']]);
    } else assert.deepEqual([count(par.spans, 'ignav'), count(par.spans, 'liteapi')], [2, 10]);
  }
});

test('A repeat search whose out leg lost a flight: the re-check (1 call) still feeds Lisbon\'s stay windows; the same calls either way', async () => {
  // The first search offers United landing Mar 4; this time Ignav lists only the later one (landing Mar 5).
  const lost = { ...ITS, 'SEA>LIS': [LIS2] };
  const back = () => ({ body: { itinerary: (({ ignav_id, ...it }: any) => it)(STUB['SEA>LIS'].itineraries[0]), booking_options: [] } });
  const repeat = async (env: Record<string, string>) => {
    const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_AI_LAYOUT: 'true', ITINERA_RESULT_CACHE_MIN: '0', ...env });
    const shared = budgetFor(settings);
    await search({ env, shared, id: '00000000-0000-4000-8000-000000000001' });
    return search({ env, shared, its: lost, bl: back, id: '00000000-0000-4000-8000-000000000002' });
  };
  const one = await repeat(seq);
  const par = await repeat({});
  for (const r of [one, par]) {
    assert.equal(r.spans.filter((s) => s.url === BL).length, 1, 'one re-check');
    const lisbon = r.run!.steps.find((s: any) => s.step === 'stays_city' && s.details.city === 'lisbon') as any;
    assert.deepEqual(lisbon.details.windows, ['2027-03-04>2027-03-07', '2027-03-05>2027-03-07'], 'the re-checked flight\'s landing day is searched');
  }
  assert.deepEqual(par.spans.map(sig).sort(), one.spans.map(sig).sort());
  assert.deepEqual(par.result, one.result);
  // Lisbon's hotels waited for the re-check (it could add to the out leg); Porto's didn't.
  const rc = par.spans.find((s) => s.url === BL)!;
  const lisList = par.spans.find((s) => s.url.includes('/data/hotels?') && s.url.includes('latitude=38.'))!;
  const opoList = par.spans.find((s) => s.url.includes('/data/hotels?') && s.url.includes('latitude=41.'))!;
  assert.ok(lisList.start >= rc.end - 1, 'Lisbon after the re-check');
  assert.ok(opoList.start < rc.end, 'Porto alongside it');
});

// ---- Faster --------------------------------------------------------------------------------------

test('Faster: the plans land in about half the time (flight between: 3 legs + 4 hotel windows), and sooner with a train between', async (t) => {
  for (const mode of ['flight', 'ground'] as const) {
    const one = await search({ mode, env: seq });
    const par = await search({ mode });
    const plans = (r: any) => r.time((e: any) => e.type === 'result');
    t.diagnostic(`${mode}: plans at ${Math.round(plans(one))} → ${Math.round(plans(par))} (×100 ≈ live ms)`);
    assert.ok(plans(par) < 0.6 * plans(one), `${mode}: ${Math.round(plans(par))} vs ${Math.round(plans(one))}`);
  }
});

// ---- Order and honest lines ----------------------------------------------------------------------

/** Replays the stream into the page's own rows and chat lines (as app.js does), after every event. */
function replay(events: any[], mode: 'flight' | 'ground') {
  const b = brief(mode);
  const dates = multiCityDates(b);
  const words = { legs: { out: { from: 'Seattle', to: 'Lisbon' }, between: { from: 'Lisbon', to: 'Porto' }, home: { from: 'Porto', to: 'Seattle' } }, cities: { lisbon: { name: 'Lisbon', anchor: 'Chiado' }, porto: { name: 'Porto', anchor: 'Ribeira' } } };
  const progress: Record<string, any> = {};
  const seen: { lines: any[]; own: Record<string, string> }[] = [];
  for (const ev of events) {
    if (ev.type !== 'step') continue;
    const pk = ev.step === 'part' ? ev.part : ev.step;
    progress[pk] = { ...(progress[pk] || {}), ...ev };
    const rows = multiSearchRows(b, data.places, dates, progress, null);
    const own = Object.fromEntries(Object.entries(progress).filter(([k]) => k.includes(':')).map(([k, v]: any) => [k, v.status]));
    seen.push({ lines: searchChatLines(rows, words), own });
    // Honest: a part with its own events shows working only while the latest says running; one with none only as
    // the page's stand-in for a stage that runs with no part's own event yet (the first not started).
    for (const r of rows) {
      if (!r.key.includes(':') || r.state !== 'now') continue;
      if (own[r.key] !== undefined) assert.equal(own[r.key], 'running', `${r.key} working only on its own event`);
      else assert.ok(!rows.some((x: any) => x.key !== r.key && x.key.slice(0, 4) === r.key.slice(0, 4) && own[x.key] === 'running'), `${r.key} stands in only when no part of its kind runs`);
    }
  }
  return seen;
}

test('Stages overlap honestly: Lisbon\'s hotels start once its flight is in while the other legs fly; each line says what works now', async () => {
  const r = await search({ legMs: { 'SEA>LIS': 10, 'LIS>OPO': 70, 'OPO>SEA': 90 } });
  const ev = (part: string, status: string) => r.ix((e: any) => e.type === 'step' && e.step === 'part' && e.part === part && e.status === status);
  // The legs all start at once; each part runs before it is done.
  for (const k of ['leg:out', 'leg:between', 'leg:home']) assert.ok(ev(k, 'running') < ev('leg:out', 'done'), `${k} started with the others`);
  for (const k of ['leg:out', 'leg:between', 'leg:home', 'city:lisbon', 'city:porto']) assert.ok(ev(k, 'running') >= 0 && ev(k, 'running') < ev(k, 'done'), k);
  assert.ok(ev('city:lisbon', 'running') < ev('leg:between', 'done'), 'Lisbon\'s hotels while the hop still flies');
  assert.ok(ev('city:porto', 'running') > ev('leg:between', 'done'), 'Porto\'s once its flight is in');
  assert.ok(r.ix((e: any) => e.type === 'step' && e.step === 'stays' && e.status === 'running') <= ev('city:lisbon', 'running'));
  const seen = replay(r.events, 'flight');
  const texts = seen.map((x) => x.lines.map((l: any) => `${l.key}:${l.text}`).join(' | '));
  assert.ok(texts.includes('flights:Looking at flights for all 3 legs…'), texts.join('\n'));
  assert.ok(texts.includes('flights:Looking at flights for 2 more legs… | stays:Checking hotels in Lisbon, near Chiado…'), 'both lines working at once');
  assert.ok(texts.some((t) => t.startsWith('flights:Looking at flights from Porto to Seattle…')));
  assert.ok(texts.some((t) => t.includes('stays:Checking hotels in Lisbon and Porto…')), 'both cities at once');
  assert.match(texts.at(-1)!, /^flights:Found \d+ flights across 3 legs; \d+ fit your trip\. \| stays:Found \d+ places to stay in Lisbon and Porto/);
});

test('First results in trip order even when the flight home lands first; each before the hotels that wait on it', async () => {
  const r = await search({ legMs: { 'SEA>LIS': 80, 'LIS>OPO': 30, 'OPO>SEA': 5 } });
  const firsts = r.events.filter((e: any) => e.type === 'flights');
  assert.deepEqual(firsts.map((e: any) => e.part), ['leg:out', 'leg:between', 'leg:home']);
  const done = (k: string) => r.ix((e: any) => e.type === 'step' && e.step === 'part' && e.part === k && e.status === 'done');
  assert.ok(done('leg:home') < done('leg:between') && done('leg:between') < done('leg:out'), 'the rows say done as each leg lands');
  const first = (k: string) => r.ix((e: any) => e.type === 'flights' && e.part === k);
  const runs = (c: string) => r.ix((e: any) => e.type === 'step' && e.step === 'part' && e.part === `city:${c}` && e.status === 'running');
  assert.ok(first('leg:out') < runs('lisbon') && first('leg:between') < runs('porto'));
  assert.ok(first('leg:out') > done('leg:out'), 'a leg\'s first flights after its own row');
  // Both cities ready together (the hop landed first): their hotels go in trip order, Lisbon's windows first (live, the
  // first local run took Porto first and Lisbon waited for a free slot).
  assert.ok(runs('lisbon') < runs('porto'));
  const lists = r.spans.filter((s) => s.url.includes('/data/hotels?')).map((s) => (s.url.includes('latitude=38.') ? 'lisbon' : 'porto'));
  assert.deepEqual(lists, ['lisbon', 'lisbon', 'porto', 'porto']);
  // A train between: Porto's dates are the change day, so its hotels start at once, before any flight lands.
  const g = await search({ mode: 'ground', legMs: { 'SEA>LIS': 40, 'OPO>SEA': 40 } });
  assert.ok(g.ix((e: any) => e.part === 'city:porto' && e.status === 'running') < g.ix((e: any) => e.part === 'leg:out' && e.status === 'done'));
  assert.deepEqual(g.events.filter((e: any) => e.type === 'flights').map((e: any) => e.part), ['leg:out', 'leg:home']);
  replay(g.events, 'ground');
});

// ---- Limits ----------------------------------------------------------------------------------------

test('Concurrency cap: at most 2 hotel searches in flight (1 with ITINERA_STAYS_CONCURRENCY=1); the 3 legs at once', async () => {
  const par = await search();
  assert.deepEqual([par.peak.liteapi, par.peak.ignav], [2, 3]);
  const one = await search({ env: { ITINERA_STAYS_CONCURRENCY: '1' } });
  assert.equal(one.peak.liteapi, 1);
  assert.equal(count(one.spans, 'liteapi'), count(par.spans, 'liteapi'));
  const off = await search({ env: seq });
  assert.deepEqual([off.peak.liteapi, off.peak.ignav], [1, 1]);
  assert.deepEqual([readSettings({}).limits.staysConcurrency, readSettings({}).parallelSearch], [2, true]);
  assert.deepEqual([readSettings({ ITINERA_STAYS_CONCURRENCY: '0' }).limits.staysConcurrency, readSettings({ ITINERA_PARALLEL_SEARCH: 'false' }).parallelSearch], [1, false]);
});

test('limiter: at most n at once, started in the order asked; a failing task frees its slot', async () => {
  const run = limiter(2);
  let busy = 0;
  let peak = 0;
  const order: number[] = [];
  const task = (i: number, ms: number, fail = false) => run(async () => {
    order.push(i);
    busy += 1;
    peak = Math.max(peak, busy);
    await new Promise((r) => setTimeout(r, ms));
    busy -= 1;
    if (fail) throw new Error(`t${i}`);
    return i;
  });
  const out = await Promise.allSettled([task(1, 20, true), task(2, 5), task(3, 5), task(4, 1)]);
  assert.deepEqual(out.map((x) => (x.status === 'fulfilled' ? x.value : (x.reason as Error).message)), ['t1', 2, 3, 4]);
  assert.deepEqual(order, [1, 2, 3, 4]);
  assert.equal(peak, 2);
});

test('LiteAPI 429 (too many requests): one retry after a short pause, counted by the cost guard; a second 429 fails the window', async () => {
  const win = { check_in: '2027-03-04', check_out: '2027-03-07', nights: 3, key: '2027-03-04>2027-03-07' };
  const run = (answers: number[]) => {
    const settings = liveSettings();
    const { budget } = budgetFor(settings);
    let n = 0;
    const at: number[] = [];
    const f = fakeFetch([
      { match: (u) => u.includes('/data/hotels?'), respond: (u) => ({ body: hotelsNear(u) }) },
      { match: (u) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
      { match: (u) => u.endsWith('/hotels/rates'), respond: (_u, init) => { at.push(performance.now()); const s = answers[n++] ?? 200; return s === 200 ? { body: ratesFor(init) } : { status: s, body: {} }; } },
    ]);
    const stats: any[] = [];
    const b = parseTrip('Lisbon from Seattle, Mar 4 – 7, 2 adults', data.places, TODAY);
    const p = quiet(() => liteapiStays('k', null, true).search(b, win, { budget, fetch: f.fn as any, timeoutMs: 2000, now: NOW, data: { ...data, hotelsPerCall: 50, hotelsPerSearch: 100 }, onStats: (x) => stats.push(x) }));
    return { p, at, stats, budget, calls: f.calls };
  };
  const ok = run([429]);
  const stays = await ok.p;
  assert.ok(stays.length > 0);
  assert.equal(ok.stats[0].retries, 1);
  assert.equal(ok.calls.filter((c) => c.url.endsWith('/hotels/rates')).length, 3, '2 batches, the first retried');
  assert.ok(ok.at[1] - ok.at[0] >= LITEAPI_BUSY_PAUSE_MS - 5, 'after the pause');
  assert.equal((await ok.budget.usage()).calls_today.liteapi, 5, 'list, types, rates, its retry, rates');
  const twice = run([429, 429]);
  await assert.rejects(twice.p, /HTTP 429/);
  assert.equal(twice.calls.filter((c) => c.url.endsWith('/hotels/rates')).length, 2);
});

// ---- A branch fails -------------------------------------------------------------------------------

test('One leg fails while Lisbon\'s hotels run: the run names that leg, as before; nothing is sent after the error and no new call starts', async () => {
  const down = (key: string) => (key === 'LIS>OPO' ? { status: 503, body: {} } : null);
  const par = await search({ ignav: down, legMs: { 'SEA>LIS': 5, 'LIS>OPO': 40, 'OPO>SEA': 20 } });
  const one = await search({ ignav: down, env: seq });
  for (const r of [par, one]) {
    assert.equal(r.last.type, 'error');
    assert.equal(r.last.message, 'Ignav didn\'t respond for lisbon → porto.');
    assert.equal(r.run!.status, 'failed');
  }
  const errAt = par.time((e: any) => e.type === 'error');
  assert.ok(par.spans.some((s) => s.kind === 'liteapi' && s.start < errAt), 'Lisbon\'s hotels had started');
  assert.ok(!par.spans.some((s) => s.url.includes('latitude=41.')), 'Porto never searched');
  await new Promise((r) => setTimeout(r, 250)); // the calls in flight finish quietly
  assert.equal(par.events.at(-1).type, 'error', 'nothing after the error');
  assert.ok(par.spans.filter((s) => s.kind === 'liteapi').every((s) => s.start <= errAt + 1), 'no hotel call starts after the error');
  assert.equal(count(one.spans, 'liteapi'), 0, 'one at a time: no hotel searched, as before');
});

test('One city\'s hotels all fail: that city is named, as before; the same calls either way; one window failing keeps the plans', async () => {
  const porto = (init: any) => (JSON.parse(init.body).checkin >= '2027-03-07' ? { status: 500, body: {} } : null);
  const par = await search({ rates: porto });
  const one = await search({ rates: porto, env: seq });
  for (const r of [par, one]) assert.equal(r.last.message, 'Hotels in Porto didn\'t load from LiteAPI. Please try again in a minute.');
  assert.deepEqual(par.spans.map(sig).sort(), one.spans.map(sig).sort());
  assert.ok(par.events.some((e: any) => e.part === 'city:porto' && e.status === 'failed'));
  assert.ok(par.events.some((e: any) => e.part === 'city:lisbon' && e.status === 'done'));
  // One window of a city fails: the plans still come, with that check-in date named on its row (as before).
  const once = (init: any) => (JSON.parse(init.body).checkin === '2027-03-08' ? { status: 500, body: {} } : null);
  const w = await search({ rates: once });
  assert.notEqual(w.last.type, 'error');
  assert.ok(w.result.plans.length >= 1);
  const row = w.events.filter((e: any) => e.part === 'city:porto' && e.status === 'done').at(-1);
  assert.equal(row.note, "LiteAPI didn't respond for 1 check-in date.");
  assert.deepEqual((w.run!.steps.find((s: any) => s.step === 'stays_city' && s.details.city === 'porto') as any).details.failed, ['2027-03-08>2027-03-10']);
});

test('The run time limit stops a run whose hotels are still in flight: the error, nothing after it, no new call', async () => {
  const r = await search({ env: { ITINERA_RUN_TIMEOUT_MS: '120' } });
  assert.equal(r.last.type, 'error');
  assert.match(r.last.message, /^The search took longer than/);
  const errAt = r.time((e: any) => e.type === 'error');
  await new Promise((res) => setTimeout(res, 300));
  assert.equal(r.events.at(-1).type, 'error', 'nothing after the error');
  assert.ok(r.spans.every((s) => s.start <= errAt + 1), 'no call starts after the error');
  assert.ok(count(r.spans, 'liteapi') < 13, 'the calls not yet made are never made');
  assert.equal(r.run!.status, 'failed');
});

