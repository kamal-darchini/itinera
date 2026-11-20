// Loop 6a: PM-10 (Ignav returned 1 itinerary for T3 with a child, 19 without)
// and PM-11 (one retry for a LiteAPI call that times out). Stubs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignavRequest, ignavFlights, CHILDREN_AS_ADULTS } from '../../lib/providers/ignav.ts';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { planWarnings, CHILD_AS_ADULT_TEXT } from '../../src/curation/present.js';
import { parseTrip } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const T3 = 'Boston to Osaka, Apr 10 – 20, 2 adults and a 9 year old';

test('PM-10: the Ignav request body searches every traveler with a seat as an adult; no `children` field is sent', () => {
  assert.equal(CHILDREN_AS_ADULTS, true);
  const brief = parseTrip(T3, data.places, TODAY);
  const body = JSON.parse(JSON.stringify(ignavRequest(brief, data.places)));
  assert.deepEqual(body, {
    origin: 'BOS', destination: 'OSA', departure_date: '2027-04-10', return_date: '2027-04-20',
    adults: 3, max_stops: 1, cabin_class: 'economy',
  });
  // A teenager and a baby with a seat are seats too.
  const fam = parseTrip('Boston to Osaka, Apr 10 – 20, 2 adults and 2 kids (14 and 1)', data.places, TODAY);
  assert.equal(ignavRequest(fam, data.places).adults, 4);
  // Adults only: unchanged.
  assert.equal(ignavRequest(parseTrip('Boston to Osaka, Apr 10 – 20, 2 adults', data.places, TODAY), data.places).adults, 2);
});

test('PM-10: a party with a child gets flights priced per seat, flagged, and the plan says the child is priced at the adult fare', async () => {
  const brief = parseTrip(T3, data.places, TODAY);
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: (u: string) => u === 'https://ignav.com/api/fares/round-trip', respond: () => ({ body: recorded('ignav-sea-lis.json') }) }]);
  const flights = await ignavFlights('k').search(brief, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data } } as any);
  assert.ok(flights.length > 0);
  assert.ok(flights.every((x: any) => x.children_priced_as_adults === true && x.fare.child === x.fare.adult));
  const n = normalizeFlight(flights[0], brief, data.config, data.airports);
  assert.equal(n.children_as_adults, true);
  const plan = { flight: n, stay: { fees_known: true, cancellation: { free: true }, price_type: 'live_quote', unconfirmed: [] } };
  assert.ok(planWarnings(plan as any).includes(CHILD_AS_ADULT_TEXT));
  // No child: no flag, no line.
  const adults = parseTrip('Boston to Osaka, Apr 10 – 20, 2 adults', data.places, TODAY);
  const g = await ignavFlights('k').search(adults, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data } } as any);
  assert.ok(g.every((x: any) => x.children_priced_as_adults === false));
});

// ---- PM-11 ---------------------------------------------------------------------------

const WIN = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };
/** A call that never answers until fetchJson's timeout aborts it, like a real fetch. */
const hang = (init: any) => new Promise((_, reject) => {
  init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
});

async function staysWith(ratesRespond: (n: number, init: any) => any) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  let n = 0;
  const f = fakeFetch([
    { match: (u: string) => u.includes('/data/hotels?latitude='), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: (_u: string, init: any) => ratesRespond(++n, init) },
  ]);
  const stats: any[] = [];
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const run = liteapiStays('k', null, true).search(brief, WIN, { budget, fetch: f.fn as any, timeoutMs: 400, now: NOW, data: { ...data, hotelsPerCall: 50 }, onStats: (s) => stats.push(s) });
  return { run, calls: f.calls, stats, budget };
}

test('PM-11: a LiteAPI rates call that times out is retried once; stays come back; the retry is counted and goes through the cost guard', async () => {
  const { run, calls, stats, budget } = await staysWith((n, init) => (n === 1 ? hang(init) : { body: recorded('real-liteapi-rates.json') }));
  const stays = await run;
  assert.ok(stays.length >= 3);
  assert.equal(calls.filter((c) => c.url.endsWith('/hotels/rates')).length, 2);
  assert.equal(stats[0].retries, 1);
  assert.equal((await budget.usage()).calls_today.liteapi, 4); // hotels, types, rates, rates again
});

test('PM-11: two timeouts → the error names LiteAPI; a non-timeout error is not retried', async () => {
  const twice = await staysWith((_n, init) => hang(init));
  await assert.rejects(twice.run, /LiteAPI timed out twice \(rates\)/);
  assert.equal(twice.calls.filter((c) => c.url.endsWith('/hotels/rates')).length, 2);
  const http500 = await staysWith(() => ({ status: 500, body: {} }));
  await assert.rejects(http500.run, /HTTP 500/);
  assert.equal(http500.calls.filter((c) => c.url.endsWith('/hotels/rates')).length, 1);
});
