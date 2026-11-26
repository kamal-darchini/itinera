// MEM-1: a search at real size, with no network. LiteAPI's rates answer for a Lisbon trip (2 stay
// windows × 200 hotels × ~50 rates, every rate in LiteAPI's full shape with ids as long as real ones)
// and 30 Ignav itineraries, served the way a real fetch serves them: a body read as a byte stream
// (made as it is read, never held whole by the stub), or whole by res.json() like undici's.
// Used by tests/phase1/mem-1.test.ts (in a child process under a heap limit) and runnable by hand:
//   node --expose-gc --max-old-space-size=150 tests/phase1/stubs/heavy-search.ts [searches] [ratesPerHotel]
import v8 from 'node:v8';
import { runSearch } from '../../../lib/orchestrator.ts';
import { chooseSources } from '../../../lib/providers/index.ts';
import { data, NOW, liveSettings, budgetFor, recorded, lisbonBrief } from '../helpers.ts';

const enc = new TextEncoder();
const pad = (seed: string, n: number) => (seed + 'Q'.repeat(n)).slice(0, n);
const BASE_HOTEL = recorded('real-liteapi-hotels.json').data[0];
const BASE_RT = recorded('real-liteapi-rates.json').data[0].roomTypes[0];
const DESCRIPTION = '<p>' + 'A calm hotel in the old town, a short walk from the river. '.repeat(30) + '</p>';

/** One hotel's rates in LiteAPI's shape: `n` room types, one rate each, ids at real length (rateId ~300, offerId ~1,200 chars). */
function hotelRates(id: string, n: number, salt: number) {
  const roomTypes = Array.from({ length: n }, (_, k) => {
    const rt = structuredClone(BASE_RT);
    const amount = 400 + ((Number(id.slice(1)) * 37 + k * 11 + salt) % 60) * 25;
    rt.roomTypeId = pad(`${id}${k}RT`, 80);
    rt.offerId = pad(`${id}-${k}-${salt}-offer`, 1200);
    rt.offerRetailRate = { amount, currency: 'USD' };
    rt.rates = rt.rates.slice(0, 1).map((r: any) => ({
      ...r,
      rateId: pad(`${id}-${k}-rate`, 300),
      name: k % 3 === 0 ? 'Deluxe Double Room, City View' : k % 3 === 1 ? 'Superior Twin Room' : 'Classic Room, 1 King Bed',
      maxOccupancy: k % 7 === 0 ? 0 : 2, // STAY-1: some rates don't state what they sleep
      remarks: 'Check-in from 15:00. Photo ID and a credit card are required at check-in. '.repeat(6),
      retailRate: { ...r.retailRate, total: [{ amount, currency: 'USD' }], initialPrice: [{ amount, currency: 'USD' }] },
      cancellationPolicies: k % 2
        ? { cancelPolicyInfos: [{ cancelTime: '2027-10-01 23:59:00', amount, currency: 'USD', type: 'amount', timezone: 'GMT' }], hotelRemarks: ['Free cancellation until 3 days before arrival.'], refundableTag: 'RFN' }
        : { cancelPolicyInfos: [], hotelRemarks: [], refundableTag: 'NRFN' },
    }));
    return rt;
  });
  return { hotelId: id, roomTypes };
}

/** 200 hotels around the asked point, nearest first by id. */
function hotelsBody(url: string, n = 200) {
  const q = new URL(url).searchParams;
  const lat0 = Number(q.get('latitude') || 38.711);
  const lng0 = Number(q.get('longitude') || -9.1425);
  return { data: Array.from({ length: n }, (_, i) => ({
    ...BASE_HOTEL, id: `h${String(i + 1).padStart(3, '0')}`, name: `Hotel ${i + 1}`, hotelType: 'Hotel', hotelTypeId: undefined,
    latitude: lat0 + (i + 1) * 0.0001, longitude: lng0, rating: 7.5 + (i % 25) / 10, reviewCount: 120 + i, hotelDescription: DESCRIPTION,
  })) };
}

/** 30 round trips: 15 copies of each recorded itinerary; half come home a day early, so there are 2 stay windows. */
function ignavBody() {
  const base = recorded('ignav-sea-lis.json');
  const shift = (s: any, days: number) => {
    const move = (t: string) => new Date(Date.parse(t.endsWith('Z') ? t : t + 'Z') - days * 86400000).toISOString().slice(0, 19) + (t.endsWith('Z') ? 'Z' : '');
    return { ...s, departure_time_local: move(s.departure_time_local), departure_time_utc: move(s.departure_time_utc), arrival_time_local: move(s.arrival_time_local), arrival_time_utc: move(s.arrival_time_utc) };
  };
  const itineraries = Array.from({ length: 30 }, (_, i) => {
    const it = structuredClone(base.itineraries[i % base.itineraries.length]);
    it.ignav_id = `${it.ignav_id}-${i}`;
    it.price = { ...it.price, amount: it.price.amount + i * 7 };
    if (i % 2) it.inbound = { ...it.inbound, segments: it.inbound.segments.map((s: any) => shift(s, 1)) };
    return it;
  });
  return { ...base, itineraries };
}

/** A response whose body is made as it is read: `{"data":[` + one hotel at a time + `]}`. json() reads it whole (undici-like). */
function ratesResponse(ids: string[], perHotel: number, salt: number) {
  const parts = function* () {
    yield '{"data":[';
    for (let i = 0; i < ids.length; i++) yield (i ? ',' : '') + JSON.stringify(hotelRates(ids[i], perHotel, salt));
    yield '],"guestLevel":0,"sandbox":false}';
  };
  let used = false;
  let stream: ReadableStream<Uint8Array> | null = null;
  const once = () => { if (used) throw new TypeError('Body is unusable'); used = true; };
  return {
    ok: true, status: 200, headers: { get: (h: string) => (h.toLowerCase() === 'content-type' ? 'application/json' : null) },
    get body() {
      if (stream) return stream;
      const it = parts();
      stream = new ReadableStream<Uint8Array>({
        start() { once(); },
        pull(c) { const n = it.next(); if (n.done) c.close(); else c.enqueue(enc.encode(n.value)); },
      });
      return stream;
    },
    async json() { once(); const chunks: Buffer[] = []; for (const p of parts()) chunks.push(Buffer.from(p)); return JSON.parse(Buffer.concat(chunks).toString('utf8')); },
    async text() { once(); return [...parts()].join(''); },
  };
}

const plain = (body: any, status = 200) => ({ ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => JSON.parse(JSON.stringify(body)), text: async () => JSON.stringify(body) });

export type HeavyOpts = { perHotel?: number; hotels?: number };
export function heavyFetch(o: HeavyOpts = {}) {
  const perHotel = o.perHotel ?? 50;
  const counts = { rates_calls: 0, other: 0 };
  let salt = 0;
  const fn = async (url: string, init: any = {}) => {
    if (url.startsWith('https://api.liteapi.travel/v3.0/data/hotels?')) return plain(hotelsBody(url, o.hotels ?? 200));
    if (url === 'https://api.liteapi.travel/v3.0/hotels/rates') { counts.rates_calls++; return ratesResponse(JSON.parse(init.body).hotelIds, perHotel, salt++); }
    if (url === 'https://ignav.com/api/fares/round-trip') return plain(ignavBody());
    if (url === 'https://ignav.com/api/fares/booking-links') return plain(recorded('ignav-booking-links.json'));
    if (url.startsWith('https://api.travelpayouts.com/')) return plain(recorded('travelpayouts-sea-lis.json'));
    counts.other++;
    return plain({ error: { type: 'not_stubbed', message: 'not stubbed' } }, 404);
  };
  return { fn, counts };
}

const mb = (n: number) => Math.round(n / 1048576);

/** n searches in a row in this process; heap after each stage and live heap (after a full GC) after each search. */
export async function heavySearches(n: number, o: HeavyOpts = {}) {
  const settings = liveSettings({ ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}', ITINERA_RESULT_CACHE_MIN: '0' });
  const brief = await lisbonBrief();
  const gc = (globalThis as any).gc as (() => void) | undefined;
  const runs: any[] = [];
  let peak = 0;
  const sample = () => { const h = process.memoryUsage().heapUsed; if (h > peak) peak = h; return h; };
  const timer = setInterval(sample, 5);
  try {
    for (let i = 0; i < n; i++) {
      const { budget, store } = budgetFor(settings);
      const f = heavyFetch(o);
      const stages: Record<string, number> = {};
      let result: any = null;
      let error: string | null = null;
      peak = 0;
      stages.start = mb(sample());
      const sources = chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' });
      await runSearch(brief, {}, { settings, budget, store, sources, fetch: f.fn as any, data, now: () => NOW, newId: () => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }, (e: any) => {
        if (e.type === 'step') stages[`${e.step}_${e.status}`] = Math.max(stages[`${e.step}_${e.status}`] || 0, mb(sample()));
        if (e.type === 'result') { result = e.result; stages.result = mb(sample()); }
        if (e.type === 'error') error = e.message;
      });
      const run = await store.getRun(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
      const counts = (run?.steps.find((s: any) => s.step === 'stays')?.details as any)?.counts || [];
      const out = {
        search: i + 1, error, status: run?.status, peak_mb: mb(peak), stages,
        windows: counts.length, rate_entries: counts.reduce((t: number, c: any) => t + c.rate_entries, 0), stays: counts.reduce((t: number, c: any) => t + c.stays, 0),
        plans: result?.plans?.length ?? 0, hotels_shown: result?.hotels?.length ?? 0, rates_calls: f.counts.rates_calls,
        stays_by_window: result ? Object.values(result.stays_by_window || {}).reduce((t: number, l: any) => t + l.length, 0) : 0,
        live_mb: 0,
      };
      result = null;
      if (gc) { gc(); gc(); }
      out.live_mb = mb(process.memoryUsage().heapUsed);
      runs.push(out);
    }
  } finally { clearInterval(timer); }
  return runs;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] || 1);
  const perHotel = Number(process.argv[3] || 50);
  heavySearches(n, { perHotel }).then((r) => console.log(JSON.stringify({ heap_limit_mb: mb(v8.getHeapStatistics().heap_size_limit), runs: r })));
}
