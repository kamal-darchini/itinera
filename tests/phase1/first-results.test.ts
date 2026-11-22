// North-star #6, part 2 (approved backlog item 1): the first results while a search runs.
// The orchestrator sends the flights that fit as soon as they are in, before any hotel search, judged
// by the same code the plans use (no call, no model). Recorded provider replies only: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { previewFlights, runCuration } from '../../src/curation/engine.js';
import { searchSample } from '../../src/search/sample-adapter.js';
import { firstFlights } from '../../src/curation/rank.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

test('1 city: the first flights go out once the flights are in and before any hotel call, judged as the plans judge them; no extra call', async () => {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(providerRoutes());
  const order: string[] = [];
  const events: any[] = [];
  const fetchFn = async (u: string, init: any) => { order.push(`call ${new URL(u).host}`); return f.fn(u, init); };
  await runSearch(await lisbonBrief(), {}, {
    settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: fetchFn as any, data,
    now: () => NOW, newId: () => 'run-f1',
  }, (e: any) => { events.push(e); order.push(`ev ${e.type}${e.step ? `:${e.step}:${e.status}` : ''}`); });
  const early = events.find((e) => e.type === 'flights');
  const result = events.find((e) => e.type === 'result').result;
  assert.ok(early, 'a first-results event');
  assert.equal(early.part, 'trip');
  assert.equal(early.run_id, 'run-f1');
  // Before the first hotel call, right after the flights' own "done".
  const at = order.indexOf('ev flights');
  assert.ok(at > order.indexOf('ev step:flights:done'), 'after the flights are counted');
  assert.ok(at < order.findIndex((x) => x === 'call api.liteapi.travel'), 'before any hotel call');
  // The same flights the Flights step lists: each pick is one of the result's flights, with the same price and checks.
  assert.ok(early.picks.length >= 1 && early.picks.length <= 3);
  for (const p of early.picks) {
    const same = result.flights.find((x: any) => x.id === p.offer.id);
    assert.ok(same, `${p.offer.id} is in the result`);
    assert.equal(p.offer.total, same.total, 'the same price, from the source');
    assert.deepEqual(p.offer.failures, same.failures);
    assert.ok(p.labels.length >= 1);
  }
  assert.equal(early.looked, result.counts.flights.looked);
  assert.equal(early.passed, result.flights.filter((x: any) => !x.failures.length).length);
  // The flights row carries the fit count now (the chat says it), and no model is asked for any of it.
  const done = events.find((e) => e.type === 'step' && e.step === 'flights' && e.status === 'done');
  assert.equal(done.passed, early.passed);
  assert.equal(f.calls.filter((c) => c.url.includes('anthropic')).length, 0);
});

test('2 cities: each leg\'s first flights go out as it lands, with its fit count, before the hotels', async () => {
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true' });
  const { budget, store } = budgetFor(settings);
  const sources: any = { ...chooseSources(readSettings({}), {}), sample: false };
  const f = fakeFetch([]);
  const brief = validateBrief(setBriefField(setBriefField(parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  await runSearch(brief, {}, { settings, budget, store, sources, fetch: f.fn as any, data, now: () => NOW, newId: () => 'mc-f' }, (e) => events.push(e));
  const early = events.filter((e) => e.type === 'flights');
  assert.deepEqual(early.map((e) => e.part), ['leg:out', 'leg:between', 'leg:home']);
  // SPEED-1: a city's hotels start once its own leg is in (Lisbon after the out leg, Porto after the hop), so each
  // leg's first flights go out before the hotels that wait on it; the legs' first flights in trip order.
  const cityRuns = (city: string) => events.findIndex((e) => e.type === 'step' && e.step === 'part' && e.part === `city:${city}` && e.status === 'running');
  assert.ok(events.indexOf(early[0]) < cityRuns('lisbon'), 'the out leg before the Lisbon hotels');
  assert.ok(events.indexOf(early[1]) < cityRuns('porto'), 'the hop before the Porto hotels');
  for (const e of early) {
    const done = events.find((x) => x.type === 'step' && x.step === 'part' && x.part === e.part && x.status === 'done');
    assert.equal(done.passed, e.passed, `${e.part}: the row's fit count`);
    assert.ok(e.picks.length >= 1);
  }
  const result = events.find((e) => e.type === 'result').result;
  const outIds = new Set(result.legs[0].flights.map((x: any) => x.id));
  for (const p of early[0].picks) assert.ok(outIds.has(p.offer.id), 'a leg pick is one of that leg\'s flights');
});

test('previewFlights: the same flights pass as in the plans; a soft wish that rules out every flight is set aside (R22)', async () => {
  const b = await lisbonBrief();
  const raws = searchSample(b, data.offers, data.airports, NOW).flights;
  const result = runCuration({ brief: b, flights: raws, stays: [], searchStays: () => [], config: data.config, airports: data.airports, now: NOW });
  const pv = previewFlights({ brief: b, config: data.config, airports: data.airports, now: NOW, flights: raws });
  assert.deepEqual(pv.good.map((f: any) => f.id).sort(), result.flights.filter((f: any) => !f.failures.length).map((f: any) => f.id).sort());
  // Nonstop if possible, where no flight is nonstop: set aside, so flights still pass (as runCuration does).
  const soft = { ...b, toggles: { ...b.toggles, nonstop_only: { on: true, strength: 'soft', mark: 'read' } } };
  const none = raws.every((r: any) => (r.segments_out || r.out || []).length !== 1);
  const pv2 = previewFlights({ brief: soft, config: data.config, airports: data.airports, now: NOW, flights: raws });
  if (none) assert.ok(pv2.good.length > 0, 'the soft wish is set aside');
  const ff = firstFlights(pv2, soft, data.config);
  assert.equal(ff.looked, pv2.flights.length);
  assert.equal(ff.passed, pv2.good.length);
  assert.ok(ff.picks.length >= 1 && ff.picks.every((p: any) => p.offer && Array.isArray(p.labels)));
});
