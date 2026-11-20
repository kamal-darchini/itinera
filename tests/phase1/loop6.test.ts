// Loop 6 (R43, PM-9, AC90f): the real LiteAPI recording maps every stay with
// its hotel_id, and a hotel with both a non-refundable and a refundable offer
// gives the same-hotel fact. No new provider call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { normalizeStay } from '../../src/curation/normalize.js';
import { refundableAtSameHotel } from '../../src/curation/present.js';
import { parseTrip } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const WIN = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };

test('AC90f: real LiteAPI recording → every stay carries hotel_id; NRFN + RFN at one hotel gives the fact; the same 3 calls as before', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([
    { match: (u: string) => u.includes('/data/hotels?latitude='), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ]);
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const raw = await liteapiStays('k', null, true).search(brief, WIN, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 }, onStats: () => {} });
  assert.ok(raw.length > 0);
  for (const s of raw) assert.ok(s.hotel_id && s.id === `la-${s.hotel_id}-${s.id.endsWith('rfn') ? 'rfn' : 'low'}`, s.id);
  assert.equal(f.calls.length, 3); // hotels, types, rates: unchanged, no new call
  const stays = raw.map((s: any) => normalizeStay(s, brief, WIN));
  const pair = stays.find((s: any) => !s.cancellation.free && stays.some((o: any) => o.hotel_id === s.hotel_id && o.cancellation.free));
  // This recording has no hotel with both kinds (two hotels are NRFN only, one RFN only), so no fact.
  assert.equal(pair, undefined);
  for (const s of stays.filter((x: any) => !x.cancellation.free)) assert.equal(refundableAtSameHotel({ stay: s, flight: {} } as any, () => stays), null);
  // A hotel that has both (mapLiteapiHotel keeps the cheapest and the cheapest refundable): the fact appears.
  const low = stays.find((x: any) => !x.cancellation.free)!;
  const rfn = { ...low, id: low.id.replace(/low$/, 'rfn'), cancellation: { free: true, deadline: '2027-02-20' }, total: Math.round(low.total) + 50 };
  assert.deepEqual(refundableAtSameHotel({ stay: low, flight: {} } as any, () => [low, rfn]), { extra: 50, deadline: '2027-02-20' });
});
