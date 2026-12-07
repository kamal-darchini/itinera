// Roadmap #27 "Shift a night, keep the flights": POST /api/split on a finished 2-city run.
// Fixtures and stubs only (tests/recorded): no paid call. The Ignav one-way stub answers
// any date for Lisbon → Porto by moving its times to the asked day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { shiftSplit } from '../../lib/split-shift.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField, multiCityDates } from '../../src/intake/parse.js';
import { currentSplit, searchedSplit } from '../../src/curation/split.js';
import { readSettings } from '../../lib/settings.ts';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
const HOP_DAY = '2027-03-07'; // the stub's Lisbon → Porto day

function routes() {
  return [
    { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      const key = `${b.origin}>${b.destination}`;
      let body: any = { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[key] || { itineraries: [] }) };
      if (key === 'LIS>OPO') body = JSON.parse(JSON.stringify(body).split(HOP_DAY).join(b.departure_date));
      return { body };
    } },
    { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ];
}

/** A finished live 2-city search (run "mc1"), then the same deps for /api/split. */
async function afterSearch(mode: 'flight' | 'ground' | 'self' = 'flight', extra: Record<string, string> = {}) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ...extra });
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes());
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', mode, data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  let n = 0;
  const ids = ['mc1', 'sh1', 'sh2', 'sh3', 'sh4'];
  const deps = { settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data, now: () => NOW + (n++), newId: () => ids.shift()!, waitMs: 0 };
  await runSearch(brief, {}, deps, (e) => events.push(e));
  const result = events.find((e) => e.type === 'result').result;
  return { deps, calls: f.calls, budget, store, result, brief, mark: f.calls.length };
}
const ignavCalls = (calls: any[]) => calls.filter((c) => c.url.includes('ignav.com')).map((c) => JSON.parse(c.init.body));
const ratesCalls = (calls: any[]) => calls.filter((c) => c.url.endsWith('/hotels/rates')).map((c) => JSON.parse(c.init.body));

test('#27: 5 · 2 makes exactly 1 Ignav call (the hop on the new day) and the LiteAPI windows for the new dates; out and home unchanged', async () => {
  const { deps, calls, budget, result, mark, store } = await afterSearch();
  const before = (await budget.usage()).calls_today;
  const outId = result.legs[0].flights[0].id;
  const r = await shiftSplit({ run_id: 'mc1', nights: [5, 2], keep: { f: [outId] } }, deps);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const after = calls.slice(mark);
  assert.deepEqual(ignavCalls(after).map((b) => [b.origin, b.destination, b.departure_date]), [['LIS', 'OPO', '2027-03-08']], 'one Ignav call: the hop, on the new day');
  assert.deepEqual(ratesCalls(after).map((b) => [b.checkin, b.checkout]), [['2027-03-04', '2027-03-08'], ['2027-03-08', '2027-03-10']], 'Lisbon to the new day, Porto from it');
  const usage = (await budget.usage()).calls_today;
  assert.equal(usage.ignav - before.ignav, 1);
  assert.equal(usage.liteapi - before.liteapi, after.filter((c) => c.url.includes('liteapi')).length);
  // The new run: its brief, its dates, its flights.
  const b = r.body;
  assert.equal(b.run_id, 'sh1');
  assert.equal(b.of_run, 'mc1');
  assert.deepEqual(currentSplit(b.brief), [5, 2]);
  assert.deepEqual(searchedSplit(b.brief), [4, 3], "the search's split stays on the brief");
  // The searched split's own mark is kept (here 'set': the test answered the nights question).
  assert.deepEqual(b.brief.cities.map((c: any) => [c.mark, c.base_mark]), [['set', 'set'], ['set', 'set']]);
  assert.deepEqual(multiCityDates(b.brief), { start: '2027-03-03', change: '2027-03-08', changes: ['2027-03-08'], end: '2027-03-10' });
  assert.deepEqual([b.brief.dates.start, b.brief.dates.end, b.brief.dates.nights], ['2027-03-03', '2027-03-10', 7]);
  const ids = (res: any, k: string) => res.legs.find((l: any) => l.key === k).flights.map((f: any) => f.id).sort();
  assert.deepEqual(ids(b.result, 'out'), ids(result, 'out'), 'flights out are the same offers');
  assert.deepEqual(ids(b.result, 'home'), ids(result, 'home'), 'flights home are the same offers');
  for (const k of ['out', 'home']) {
    const total = (res: any) => res.legs.find((l: any) => l.key === k).flights.map((f: any) => f.total);
    assert.deepEqual(total(b.result), total(result), `${k}: same prices`);
  }
  assert.ok(b.result.legs.find((l: any) => l.key === 'between').flights.every((f: any) => f.directions[0].dep.startsWith('2027-03-08')));
  assert.deepEqual(b.result.cities.map((c: any) => c.windows.map((w: any) => w.key)), [['2027-03-04>2027-03-08'], ['2027-03-08>2027-03-10']]);
  // The record: a run of its own with the split_shift step and its calls.
  const run: any = await store.getRun('sh1');
  assert.deepEqual([run.status, run.shift_of, run.split], ['done', 'mc1', [5, 2]]);
  const step = run.steps.find((s: any) => s.step === 'split_shift');
  assert.equal(step.status, 'done');
  assert.equal(step.details.calls.ignav, 1);
  assert.equal(step.calls, step.details.calls.ignav + step.details.calls.liteapi);
  assert.deepEqual([step.details.from, step.details.to], [[4, 3], [5, 2]]);
  assert.ok(await store.getResult('sh1'), 'kept for its share link');
});

test('#27: the same split again within 3 h is answered from the cache: 0 provider calls', async () => {
  const { deps, calls } = await afterSearch();
  const first = await shiftSplit({ run_id: 'mc1', nights: [5, 2] }, deps);
  const mark = calls.length;
  const again = await shiftSplit({ run_id: 'mc1', nights: [5, 2] }, deps);
  assert.equal(again.status, 200);
  assert.equal(calls.length, mark, 'no call on a hit');
  assert.equal(again.body.run_id, first.body.run_id);
  assert.ok(again.body.cached);
  // From the shifted run too: each shift starts from the search, so its cache is the same.
  const fromShift = await shiftSplit({ run_id: first.body.run_id, nights: [5, 2] }, deps);
  assert.equal(calls.length, mark);
  assert.equal(fromShift.body.run_id, first.body.run_id);
});

test('#27: back to the searched split answers with the searched run: 0 calls', async () => {
  const { deps, calls } = await afterSearch();
  const shifted = await shiftSplit({ run_id: 'mc1', nights: [3, 4] }, deps);
  const mark = calls.length;
  const back = await shiftSplit({ run_id: shifted.body.run_id, nights: [4, 3] }, deps);
  assert.equal(back.status, 200);
  assert.equal(calls.length, mark);
  assert.deepEqual([back.body.run_id, back.body.same], ['mc1', true]);
  assert.deepEqual(currentSplit(back.body.brief), [4, 3]);
});

test('#27: train/bus or "on my own" between the cities: 0 Ignav calls, only the stays', async () => {
  for (const mode of ['ground', 'self'] as const) {
    const { deps, calls, mark } = await afterSearch(mode);
    const r = await shiftSplit({ run_id: 'mc1', nights: [3, 4] }, deps);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const after = calls.slice(mark);
    assert.equal(ignavCalls(after).length, 0, `${mode}: no flight call`);
    assert.deepEqual(ratesCalls(after).map((b) => [b.checkin, b.checkout]), [['2027-03-04', '2027-03-06'], ['2027-03-06', '2027-03-10']]);
    assert.equal(r.body.result.legs.length, 2);
    assert.equal(r.body.calls.ignav, 0);
  }
});

test('#27: refused before any call: kill switch, bad splits, Ignav cap, not a 2-city run', async () => {
  const { deps, calls, mark } = await afterSearch();
  const off = await shiftSplit({ run_id: 'mc1', nights: [5, 2] }, { ...deps, settings: { ...deps.settings, searchEnabled: false } });
  assert.deepEqual([off.status, off.body.reason], [503, 'kill_switch']);
  for (const nights of [[7, 0], [0, 7], [4, 4], [2.5, 4.5], 'x']) {
    const r = await shiftSplit({ run_id: 'mc1', nights }, deps);
    assert.equal(r.status, 400, String(nights));
  }
  assert.equal((await shiftSplit({ run_id: 'nope', nights: [5, 2] }, deps)).status, 404);
  assert.equal(calls.length, mark, 'no call for any refusal');
  const capped = await afterSearch('flight', { ITINERA_IGNAV_CALLS_PER_DAY: '3' });
  const c = await shiftSplit({ run_id: 'mc1', nights: [5, 2] }, capped.deps);
  assert.deepEqual([c.status, c.body.reason], [429, 'provider_cap']);
  assert.equal(capped.calls.length, capped.mark);
});

test('#27: a hop flight that fails says so plainly, logs the step, and makes no stay call', async () => {
  const { deps, calls, mark, store } = await afterSearch();
  const broken = { ...deps, fetch: (async (u: string, init: any) => {
    if (u === 'https://ignav.com/api/fares/one-way') { calls.push({ url: u, init }); return { ok: false, status: 500, json: async () => ({}), text: async () => '' }; }
    return deps.fetch(u, init);
  }) as any };
  const r = await shiftSplit({ run_id: 'mc1', nights: [5, 2] }, broken);
  assert.equal(r.status, 502);
  assert.match(r.body.message, /flight from Lisbon to Porto/);
  assert.equal(ratesCalls(calls.slice(mark)).length, 0);
  const run: any = await store.getRun('sh1');
  assert.equal(run.status, 'failed');
  assert.equal(run.steps.find((s: any) => s.step === 'split_shift').status, 'failed');
});

// ---- Plans from the sample offers (they pass the checks), every provider call counted ----------

/** The sample flights and stays treated as live, each search counted (no network at all). */
async function sampleAfterSearch(mode: 'flight' | 'ground' = 'flight') {
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true' });
  const { budget, store } = budgetFor(settings);
  const fx: any = chooseSources(readSettings({}), {});
  const count = { oneWay: [] as string[], stays: [] as string[] };
  const sources: any = { ...fx, sample: false,
    flights: { ...fx.flights, searchOneWay: (b: any, leg: any, ctx: any) => { count.oneWay.push(`${leg.from}>${leg.to} ${leg.date}`); return fx.flights.searchOneWay(b, leg, ctx); } },
    stays: { ...fx.stays, search: (b: any, w: any, ctx: any) => { count.stays.push(`${b.destination.value} ${w.key}`); return fx.stays.search(b, w, ctx); } } };
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', mode, data.places), data.places, TODAY, { multiCity: true });
  const ids = ['mc9', 's1', 's2'];
  let n = 0;
  const deps = { settings, budget, store, sources, fetch: fakeFetch([]).fn as any, data, now: () => NOW + (n++), newId: () => ids.shift()!, waitMs: 0 };
  const events: any[] = [];
  await runSearch(brief, {}, deps, (e) => events.push(e));
  count.oneWay.length = 0;
  count.stays.length = 0;
  return { deps, count, result: events.find((e) => e.type === 'result').result };
}

test('#27: the new plans keep the flights out and home, the dates add up, and each city has at least 1 night', async () => {
  const { deps, count, result } = await sampleAfterSearch();
  assert.ok(result.plans.length >= 1, 'the sample search has plans');
  const chosenOut = result.legs[0].flights[result.legs[0].flights.length - 1].id;
  const r = await shiftSplit({ run_id: 'mc9', nights: [5, 2], keep: { f: [chosenOut] } }, deps);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(count.oneWay, ['lisbon>porto 2027-03-08'], 'exactly one flight search: the hop');
  assert.ok(count.stays.length >= 2 && count.stays.length <= 4, 'the windows each city needs (≤ 2 each)');
  assert.ok(count.stays.some((s) => s.startsWith('lisbon ') && s.endsWith('>2027-03-08')));
  assert.ok(count.stays.some((s) => s.startsWith('porto ') && s.endsWith('>2027-03-10')));
  const res = r.body.result;
  assert.ok(res.plans.length >= 1);
  const outIds = new Set(result.legs[0].flights.map((f: any) => f.id));
  const homeIds = new Set(result.legs[2].flights.map((f: any) => f.id));
  for (const p of res.plans) {
    assert.equal(p.flights.length, 3);
    assert.ok(outIds.has(p.flights[0].id) && homeIds.has(p.flights[2].id), 'out and home are offers of the first search');
    const [s1, s2] = p.stays;
    assert.equal(s1.check_out_date, '2027-03-08');
    assert.equal(s2.check_in_date, '2027-03-08');
    assert.equal(s2.check_out_date, '2027-03-10');
    assert.ok(s1.nights >= 1 && s2.nights >= 1);
    assert.equal(p.flights[1].directions[0].dep.slice(0, 10), '2027-03-08');
  }
  // The kept flight out's landing day has its Lisbon window searched first.
  const landing = (f: any) => f.directions[f.directions.length - 1].arr.slice(0, 10);
  const kept = res.legs[0].flights.find((f: any) => f.id === chosenOut);
  assert.equal(res.cities[0].windows[0].check_in, landing(kept));
  // 1 · 6 works too; 0 nights in a city never does.
  const edge = await shiftSplit({ run_id: 'mc9', nights: [1, 6] }, deps);
  assert.equal(edge.status, 200);
  assert.ok(edge.body.result.plans.every((p: any) => p.stays.every((s: any) => s.nights >= 1)));
  assert.equal((await shiftSplit({ run_id: 'mc9', nights: [7, 0] }, deps)).status, 400);
});

test('#27: ground between the cities: 0 flight searches, Porto from the new change day', async () => {
  const { deps, count } = await sampleAfterSearch('ground');
  const r = await shiftSplit({ run_id: 'mc9', nights: [3, 4] }, deps);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(count.oneWay, []);
  assert.ok(count.stays.includes('porto 2027-03-06>2027-03-10'));
  assert.ok(r.body.result.plans.every((p: any) => p.flights.length === 2 && p.stays[1].check_in_date === '2027-03-06'));
});
