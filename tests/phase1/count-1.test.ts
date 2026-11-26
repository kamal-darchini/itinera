// COUNT-1 (Kamal: "some hotels still have only 1 image"), the server side: a details answer with fewer than 2 photos
// is kept 1 day (not 7) and then asked again; an answer cached before v3 is asked again once; one log line per answer
// with the photo counts only (no names), so "LiteAPI has one photo" can be told from a short or stale answer.
// Every provider answer is a stub: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hotelDetails, hotelCacheId, HOTEL_FEW_PHOTOS_TTL_MS, HOTEL_DETAILS_TTL_MS } from '../../lib/hotel-details.ts';
import { HOTEL_DETAILS_VERSION } from '../../lib/providers/liteapi.ts';
import { packJson } from '../../lib/trip.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { budgetFor, fakeFetch, data, NOW, liveSettings, providerRoutes, lisbonBrief } from './helpers.ts';

const DETAIL = 'https://api.liteapi.travel/v3.0/data/hotel?';
const ONE = { data: { id: 'lp1', name: 'Secret Name Hotel', main_photo: 'https://static.example/lp1/main.jpg' } };
const MANY = { data: { id: 'lp1', name: 'Secret Name Hotel', hotelImages: [1, 2, 3].map((i) => ({ url: `https://static.example/lp1/${i}.jpg`, order: i })) } };

async function setup(answer: () => any) {
  const settings = liveSettings({});
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([{ match: (u: string) => u.startsWith(DETAIL), respond: () => ({ body: answer() }) }, ...providerRoutes()]);
  let t = 0;
  const deps: any = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + (t++), newId: () => 'run-1', waitMs: 0 };
  await runSearch(await lisbonBrief(), {}, deps, () => {});
  const calls = () => f.calls.filter((c: any) => c.url.startsWith(DETAIL)).length;
  return { deps, store, calls };
}
function logs<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const was = console.log;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  return fn().then((out) => { console.log = was; return { out, lines }; }, (e) => { console.log = was; throw e; });
}

test('COUNT-1: an answer with 1 photo is kept a day, then asked again; one with several is kept 7 days', async () => {
  let answer: any = ONE;
  const x = await setup(() => answer);
  const first = await hotelDetails('run-1', 'lp1', x.deps);
  assert.equal(first.body.images.length, 1);
  assert.equal(first.body.images_sent, 0, 'LiteAPI sent no gallery');
  const hit = await hotelDetails('run-1', 'lp1', x.deps);
  assert.equal(hit.body.cached, true, 'within the day: the cache, 0 calls');
  assert.equal(x.calls(), 1);
  answer = MANY; // LiteAPI filled the gallery later
  const later = await hotelDetails('run-1', 'lp1', { ...x.deps, now: () => NOW + HOTEL_FEW_PHOTOS_TTL_MS + 60_000 });
  assert.equal(later.body.cached, undefined);
  assert.equal(later.body.images.length, 3);
  assert.equal(x.calls(), 2, 'asked again once after a day');
  const week = await hotelDetails('run-1', 'lp1', { ...x.deps, now: () => NOW + 3 * HOTEL_FEW_PHOTOS_TTL_MS });
  assert.equal(week.body.cached, true, 'several photos: kept as before');
  assert.equal(x.calls(), 2);
  assert.ok(HOTEL_DETAILS_TTL_MS > 3 * HOTEL_FEW_PHOTOS_TTL_MS);
});

test('COUNT-1: an answer cached before v3 (HOTEL-2\'s, inside its 7 days) is asked again once', async () => {
  const x = await setup(() => MANY);
  await x.store.saveResult({ run_id: hotelCacheId('lp1'), checked_at: new Date(NOW).toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify({ hotel_id: 'lp1', v: 2, images: [{ url: 'https://static.example/lp1/main.jpg' }] })) });
  const r = await hotelDetails('run-1', 'lp1', x.deps);
  assert.equal(r.body.v, HOTEL_DETAILS_VERSION);
  assert.equal(r.body.images.length, 3);
  const again = await hotelDetails('run-1', 'lp1', x.deps);
  assert.equal(again.body.cached, true);
  assert.equal(x.calls(), 1);
});

test('COUNT-1: one log line per details answer, counts only (no hotel name, no key)', async () => {
  const x = await setup(() => MANY);
  const a = await logs(() => hotelDetails('run-1', 'lp1', x.deps));
  const b = await logs(() => hotelDetails('run-1', 'lp1', x.deps));
  const line = (l: string[]) => l.filter((s) => /hotel details:/.test(s));
  assert.deepEqual(line(a.lines), ['[run run-1] hotel details: images=3 sent=3 rooms=0 cached=no']);
  assert.deepEqual(line(b.lines), ['[run run-1] hotel details: images=3 sent=3 rooms=0 cached=yes']);
  assert.doesNotMatch([...a.lines, ...b.lines].join('\n'), /Secret Name|test-la/);
});
