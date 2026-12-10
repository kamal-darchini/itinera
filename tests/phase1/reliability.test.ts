// Roadmap #6, provider failures never look like "no trips" (docs/build-notes/reliability.md):
// Ignav gets one retry for a timeout or a 5xx inside the caps; if it still fails,
// the cached Travelpayouts fares stand in (labelled) or the failure names Ignav;
// a city whose stays fail is named; /api/health keeps the last failure per source;
// a run with a failed part is never saved for reuse. No network: stubs only.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { fetchJsonRetry, HttpError } from '../../lib/http.ts';
import { lastFailures, resetFailures, recordFailure } from '../../lib/provider-health.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { searchFailure, noteText } from '../../src/curation/present.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded } from './helpers.ts';

const BOOKING = { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' };
const IGNAV_RT = 'https://ignav.com/api/fares/round-trip';

/** A response that never comes: rejects like real fetch when the request is aborted. */
const hang = (_u: string, init: any) => new Promise((_, reject) => {
  init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
});

/** Replace the route for `url` with `respond(n)`, n = 1 for the first call to it. */
function withRoute(routes: any[], url: string, respond: (n: number, u: string, init: any) => any) {
  let n = 0;
  return routes.map((r) => (r.match(url, {}) ? { ...r, respond: (u: string, init: any) => respond(++n, u, init) || r.respond(u, init) } : r));
}

async function search(env: Record<string, string>, routes: any[], brief?: any) {
  const settings = liveSettings({ ITINERA_PROVIDER_TIMEOUT_MS: '60', ...env });
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes);
  const events: SearchEvent[] = [];
  let n = 0;
  await runSearch(brief || await lisbonBrief(), {}, {
    settings, budget, store, sources: chooseSources(settings, BOOKING), fetch: f.fn as any, data,
    now: () => NOW + (n++), newId: () => '00000000-0000-4000-8000-000000000001',
  }, (e) => events.push(e));
  const run = await store.getRun('00000000-0000-4000-8000-000000000001');
  return { events, calls: f.calls, store, budget, run, result: (events.find((e) => e.type === 'result') as any)?.result, last: events.at(-1) as any };
}
const ignavCalls = (calls: any[]) => calls.filter((c) => c.url.includes('ignav.com')).length;

beforeEach(() => resetFailures());

test('fetchJsonRetry: one retry for a timeout or a 5xx, none for a 4xx; the cost guard runs before each try', async () => {
  let tries = 0;
  const guard = async () => { tries += 1; };
  const seq = (statuses: number[]) => { let i = 0; return async () => { const s = statuses[i++]; return { ok: s === 200, status: s, json: async () => ({ s }), text: async () => '' }; }; };
  assert.deepEqual(await fetchJsonRetry(seq([503, 200]) as any, 'https://x.test/a', {}, 1000, { beforeTry: guard }), { s: 200 });
  assert.equal(tries, 2);
  await assert.rejects(fetchJsonRetry(seq([400, 200]) as any, 'https://x.test/a', {}, 1000), (e: any) => e instanceof HttpError && e.status === 400);
  await assert.rejects(fetchJsonRetry(seq([500, 502]) as any, 'https://x.test/a', {}, 1000), /HTTP 502/);
  // The guard refuses the retry (cap reached): the first failure is the error, and no second call is made.
  let calls = 0;
  const once = async () => { calls += 1; return { ok: false, status: 500, json: async () => ({}), text: async () => '' }; };
  let n = 0;
  await assert.rejects(fetchJsonRetry(once as any, 'https://x.test/a', {}, 1000, { beforeTry: async () => { if (++n > 1) throw new Error('cap'); } }), /HTTP 500/);
  assert.equal(calls, 1);
});

test('Ignav times out, then answers: one retry, plans as usual, 2 Ignav calls counted', async () => {
  const routes = withRoute(providerRoutes(), IGNAV_RT, (n, u, init) => (n === 1 ? hang(u, init) : null));
  const r = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, routes);
  assert.equal(ignavCalls(r.calls), 2);
  assert.equal((await r.budget.usage()).calls_today.ignav, 2);
  assert.ok(r.result.plans.length > 0, 'plans after the retry');
  assert.equal(r.run!.status, 'done');
  assert.ok(!r.run!.steps.some((s: any) => s.status === 'failed'));
});

/** An answer that comes after `ms` (rejects like real fetch if aborted first). */
const slow = (ms: number, body: any) => (_u: string, init: any) => new Promise((resolve, reject) => {
  const t = setTimeout(() => resolve({ body }), ms);
  init.signal.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
});

test('FLIGHT-RELY: Ignav search calls wait the flight timeout (25 s by default), longer than other providers; a slow answer inside it is one call', async () => {
  const d = liveSettings({});
  assert.deepEqual([d.timeouts.providerMs, d.timeouts.flightMs], [15000, 25000]);
  assert.equal(liveSettings({ ITINERA_PROVIDER_TIMEOUT_MS: '60' }).timeouts.flightMs, 60, 'one knob still shortens every call');
  // Ignav answers after 150 ms: past the 60 ms provider timeout, inside the 400 ms flight timeout → no retry, 1 call.
  const routes = withRoute(providerRoutes(), IGNAV_RT, (n, u, init) => (n === 1 ? slow(150, recorded('ignav-sea-lis.json'))(u, init) : null));
  const r = await search({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_FLIGHT_TIMEOUT_MS: '400' }, routes);
  assert.equal(ignavCalls(r.calls), 1);
  assert.equal((await r.budget.usage()).calls_today.ignav, 1);
  assert.ok(r.result.plans.length > 0);
  assert.equal(r.result.search_failed, undefined);
});

test('FLIGHT-RELY: Ignav times out twice → the cached fares stand in, labelled as cached with their age; 2 calls counted', async () => {
  const tp = recorded('travelpayouts-sea-lis.json');
  tp.data[0] = { ...tp.data[0], transfers: 0, return_transfers: 0, duration_to: 600, duration_back: 620 };
  const routes = withRoute(providerRoutes(), IGNAV_RT, (_n, u, init) => hang(u, init))
    .map((r) => (r.match('https://api.travelpayouts.com/aviasales/v3/prices_for_dates?x', {}) ? { ...r, respond: () => ({ body: tp }) } : r));
  const r = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, routes);
  assert.equal(ignavCalls(r.calls), 2, 'one try and one retry');
  assert.equal((await r.budget.usage()).calls_today.ignav, 2, 'the retry is counted');
  const flightRow = r.events.filter((e: any) => e.type === 'step' && e.step === 'flights' && e.note).at(-1) as any;
  assert.match(flightRow.note, /Cached fare, up to 48 h old; live check failed \(Ignav didn't respond\)/);
  assert.ok(r.result.plans.length > 0);
  assert.ok(r.result.plans.every((p: any) => p.flight.price_type === 'cached'), 'never shown as live');
});

test('Ignav fails twice with a Travelpayouts token: the cached fares stand in, labelled, and the run is not saved for reuse', async () => {
  // One cached fare made nonstop so it can pass F3 without a live check (SEA–LIS has none in the recording).
  const tp = recorded('travelpayouts-sea-lis.json');
  tp.data[0] = { ...tp.data[0], transfers: 0, return_transfers: 0, duration_to: 600, duration_back: 620 };
  const routes = withRoute(providerRoutes(), IGNAV_RT, () => ({ status: 500, body: {} }))
    .map((r) => (r.match('https://api.travelpayouts.com/aviasales/v3/prices_for_dates?x', {}) ? { ...r, respond: () => ({ body: tp }) } : r));
  const r = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, routes);
  assert.equal(ignavCalls(r.calls), 2, 'one try and one retry, no more');
  const steps = r.run!.steps.map((s: any) => [s.step, s.status]);
  assert.deepEqual(steps.filter(([s]: any) => s.startsWith('flights')), [['flights', 'failed'], ['flights_fallback', 'done']]);
  const flightRow = r.events.filter((e: any) => e.type === 'step' && e.step === 'flights' && e.note).at(-1) as any;
  assert.match(flightRow.note, /Cached fare, up to 48 h old; live check failed \(Ignav didn't respond\)/);
  assert.ok(r.result.plans.length > 0, 'plans from the cached fares (closest ones here, #65)');
  assert.ok(r.result.plans.every((p: any) => p.flight.source === 'Aviasales' && p.flight.price_type === 'cached'));
  const live = r.result.notes.find((n: any) => n.code === 'live_failed');
  assert.equal(noteText(live, r.result.brief || {}), "Built from saved prices; Ignav didn't respond.");
  assert.equal([...r.store.briefCache.values()].filter((e: any) => !e.picks).length, 0, 'a run with a failed part is never saved for reuse');
  assert.match(lastFailures().Ignav.message, /HTTP 500 from ignav\.com/);

  // The real recording (only 1-stop cached fares): no plan, but the reason is the unknown connections, not "no trips".
  const r2 = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, withRoute(providerRoutes(), IGNAV_RT, () => ({ status: 500, body: {} })));
  assert.equal(r2.result.plans.length, 0);
  assert.equal(r2.result.blocking.check, 'F3_unknown');
});

test('UX-2 follow-up: no plan because Ignav failed (saved fares with no times) is search_failed, never "No plans fit"; a search that worked has none; the same timeout and one retry for a version', async () => {
  // Live (UX-2): a version's Ignav timed out twice, the saved fares gave no stay window, and the tile said "No plans fit".
  const r = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, withRoute(providerRoutes(), IGNAV_RT, () => ({ status: 500, body: {} })));
  assert.equal(r.result.plans.length, 0);
  assert.deepEqual(r.result.search_failed, { what: 'flights', source: 'Ignav', reason: 'error', airport: { airport: 'LIS', city: 'Lisbon' }, options: [] }); // NOAIR-3: the airport and why
  const { searchFailedOf } = await import('../../src/ui/versions.js');
  assert.equal(searchFailedOf(r.result), "Ignav didn't respond");
  // A search that worked carries no such flag.
  const ok = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, providerRoutes());
  assert.ok(ok.result.plans.length > 0);
  assert.equal(ok.result.search_failed, undefined);
  assert.equal(searchFailedOf({ plans: [], blocking: { check: 'F3' } }), '', 'a real empty result stays "No plans fit"');
  // A version runs the same search: the same provider timeout and the same one retry (no extra paid call).
  const settings = liveSettings({});
  assert.equal(settings.timeouts.providerMs, 15000);
  const v = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, withRoute(providerRoutes(), IGNAV_RT, () => ({ status: 500, body: {} })), { ...(await lisbonBrief()) });
  assert.equal(ignavCalls(v.calls), 2, 'one try and one retry, as the main search');
});

test('Ignav fails twice and no Travelpayouts token: a named failure with Try again; both sources down names both', async () => {
  const down = withRoute(providerRoutes(), IGNAV_RT, (_n, u, init) => hang(u, init));
  const a = await search({ ITINERA_FLIGHT_SOURCE: 'ignav', TRAVELPAYOUTS_TOKEN: '' }, down);
  assert.equal(ignavCalls(a.calls), 2);
  assert.deepEqual([a.last.type, a.last.message], ['error', "Ignav didn't respond."]);
  const f = searchFailure({ message: a.last.message });
  assert.deepEqual([f.kind, f.retry, f.title], ['provider', true, "Part of this search didn't load."]);
  assert.match(lastFailures().Ignav.message, /^timeout after \d+ ms \(ignav\.com\)$/);

  const both = withRoute(down, 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates?x', () => ({ status: 502, body: {} }));
  const b = await search({ ITINERA_FLIGHT_SOURCE: 'ignav' }, both);
  assert.equal(b.last.message, "Ignav and Aviasales didn't respond.");
  assert.equal(searchFailure({ message: b.last.message }).retry, true);
  assert.deepEqual(Object.keys(lastFailures()).sort(), ['Aviasales', 'Ignav']);
});

test('A failure never goes past the caps: Ignav at its last call times out, no retry is made', async () => {
  const down = withRoute(providerRoutes(), IGNAV_RT, (_n, u, init) => hang(u, init));
  const r = await search({ ITINERA_FLIGHT_SOURCE: 'ignav', TRAVELPAYOUTS_TOKEN: '', ITINERA_IGNAV_CALLS_PER_DAY: '1' }, down);
  assert.equal(ignavCalls(r.calls), 1);
  assert.equal((await r.budget.usage()).calls_today.ignav, 1);
  assert.equal(r.last.message, "Ignav didn't respond.");
});

test('1-city: LiteAPI fails for every stay window → the city is named, with Try again; health has LiteAPI', async () => {
  const routes = withRoute(providerRoutes(), 'https://api.liteapi.travel/v3.0/hotels/rates', () => ({ status: 500, body: {} }));
  const r = await search({}, routes);
  assert.equal(r.last.type, 'error');
  assert.equal(r.last.message, "Hotels in Lisbon didn't load from LiteAPI. Please try again in a minute.");
  const f = searchFailure({ message: r.last.message });
  assert.deepEqual([f.kind, f.retry], ['provider', true]);
  assert.equal(r.run!.status, 'failed');
  assert.equal([...r.store.briefCache.values()].filter((e: any) => !e.picks).length, 0);
  assert.match(lastFailures().LiteAPI.message, /HTTP 500 from api\.liteapi\.travel/);
});

// ---- The 2-city path: the LiteAPI retry covers it ------------------------------------------

const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
const multiRoutes = (): any[] => [
  { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[`${b.origin}>${b.destination}`] || { itineraries: [] }) } };
  } },
  { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
];
const multiBrief = () => validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
const MULTI = { ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_PROVIDER_TIMEOUT_MS: '200' };

test('2-city: a LiteAPI rates timeout is retried once (same adapter) and the trip still has plans', async () => {
  const base = await search(MULTI, multiRoutes(), multiBrief());
  const routes = withRoute(multiRoutes(), 'https://api.liteapi.travel/v3.0/hotels/rates', (n, u, init) => (n === 1 ? hang(u, init) : null));
  const r = await search(MULTI, routes, multiBrief());
  assert.equal(r.result.multi, true);
  assert.equal(r.result.plans.length, base.result.plans.length);
  assert.equal(r.calls.length, base.calls.length + 1, 'exactly one extra call: the retry');
});

test('2-city: a city whose stays all fail is named (#66), and a failed leg names its route; both reach health', async () => {
  const routes = multiRoutes().map((r) => (r.match('https://api.liteapi.travel/v3.0/hotels/rates', {}) ? { ...r, respond: () => ({ status: 500, body: {} }) } : r));
  const r = await search(MULTI, routes, multiBrief());
  assert.match(r.last.message, /^Hotels in Lisbon( and Porto)? didn't load from LiteAPI/);
  assert.ok(lastFailures().LiteAPI);

  const legDown = multiRoutes().map((x) => (x.match('https://ignav.com/api/fares/one-way', {}) ? { ...x, respond: () => ({ status: 503, body: {} }) } : x));
  const l = await search(MULTI, legDown, multiBrief());
  assert.match(l.last.message, /^Ignav didn't respond for seattle → lisbon\.$/, 'the first leg in trip order is named');
  // SPEED-1: the legs are searched side by side, so each one in flight gets its own try and retry (no fee: Ignav
  // bills answered calls; each try counts against the daily cap); no hotel is searched and nothing follows the error.
  assert.equal(ignavCalls(l.calls), 6, 'every leg: one try and one retry, then stop');
  assert.equal(l.calls.filter((c: any) => c.url.includes('liteapi')).length, 0);
  assert.equal(l.events.at(-1)?.type, 'error');
  assert.equal(searchFailure({ message: l.last.message }).retry, true);
  // One at a time (ITINERA_PARALLEL_SEARCH=false), as before: the first leg's try and retry, then stop.
  const one = await search({ ...MULTI, ITINERA_PARALLEL_SEARCH: 'false' }, legDown, multiBrief());
  assert.equal(one.last.message, l.last.message);
  assert.equal(ignavCalls(one.calls), 2, 'the first leg: one try and one retry, then stop');
});

test('Health: the last failure per source, with time, message and a count; never a key', () => {
  recordFailure('Ignav', new Error('HTTP 500 from ignav.com'), NOW);
  recordFailure('Ignav', new Error('timeout after 15000 ms (ignav.com) api_key=sk-secret-123'), NOW + 1000);
  const f = lastFailures();
  assert.deepEqual(Object.keys(f), ['Ignav']);
  assert.equal(f.Ignav.at, new Date(NOW + 1000).toISOString());
  assert.equal(f.Ignav.count, 2);
  assert.doesNotMatch(f.Ignav.message, /sk-secret/);
  assert.match(f.Ignav.message, /^timeout after 15000 ms/);
});
