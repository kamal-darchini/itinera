// Decision #78 (Kamal): a hotel's check-in and check-out times and bed types, from
// LiteAPI's per-hotel details call (GET /data/hotel), fetched only on demand.
//
// GET /api/hotel/<run_id>/<hotel_id> → { hotel_id, v, check_in?, check_out?, rooms?, bed_types?, images?, checked_at }
// Asked for when a traveler opens "Photos and details" for a hotel, once when the Plan page
// opens for its stay, and (HOTEL-2) for the hotel cards that come into view: the same answer
// carries the hotel's photos and room sizes. The page merges it into the stay (src/ui/app.js).
//
// Cost (#64, #76): at most ONE LiteAPI call per hotel, and only on a miss:
//   - kill switch        ITINERA_SEARCH_ENABLED off → refused, no read and no call
//   - LiteAPI daily cap  the call goes through the cost guard (ITINERA_LITEAPI_CALLS_PER_DAY)
//   - cache              per hotel for 7 days (hotel content rarely changes), in
//                        run_results as `hotel_<id>` (no new resource): 0 calls on a hit
//   - same tap twice     a request already in flight for that hotel is shared
// The hotel must be one of the run's own LiteAPI stays, so the endpoint can't be used
// to look up any hotel. The key is only ever sent in the X-API-Key header; never logged.

import { packJson, snapshotResult } from './trip.ts';
import { fetchJson } from './http.ts';
import { liteapiHotelUrl, mapHotelDetails, HOTEL_DETAILS_VERSION } from './providers/liteapi.ts';
import type { SearchDeps } from './orchestrator.ts';

export const HOTEL_DETAILS_TTL_MS = 7 * 24 * 3600 * 1000;
/**
 * COUNT-1 (Kamal: "some hotels still have only 1 image"): an answer with fewer than 2 photos is kept 1 day, not 7, then
 * asked again (LiteAPI may fill a hotel's gallery later; a short answer never sticks for a week). Same caps.
 */
export const HOTEL_FEW_PHOTOS_TTL_MS = 24 * 3600 * 1000;
const photoCount = (a: any) => (Array.isArray(a?.images) ? a.images.length : 0);
/** One log line per details answer: counts only (no hotel or room names). */
function logAnswer(runId: string, a: any, cached: boolean) {
  console.log(`[run ${runId}] hotel details: images=${photoCount(a)} sent=${Number.isFinite(a?.images_sent) ? a.images_sent : 'n/a'} rooms=${Array.isArray(a?.rooms) ? a.rooms.length : 0} cached=${cached ? 'yes' : 'no'}`);
}
/** How long a request waits for a run that is still finishing (as /api/cabin). */
export const HOTEL_WAIT_MS = 20_000;

export type HotelAnswer = { status: number; body: any };

const inFlight = new Map<string, Promise<HotelAnswer>>();
const refuse = (status: number, reason: string): HotelAnswer => ({ status, body: { reason } });
export const hotelCacheId = (hotelId: string) => `hotel_${hotelId}`;

/** Does this run's result list this hotel as a stay (any window, any city)? */
function runHasHotel(result: any, hotelId: string): boolean {
  const seen = new Set<any>();
  const walk = (v: any, depth: number): boolean => {
    if (!v || typeof v !== 'object' || depth > 8 || seen.has(v)) return false;
    seen.add(v);
    if (!Array.isArray(v) && v.kind === 'stay' && String(v.hotel_id) === hotelId && v.source === 'LiteAPI') return true;
    for (const x of Array.isArray(v) ? v : Object.values(v)) if (walk(x, depth + 1)) return true;
    return false;
  };
  return walk(result, 0);
}

/** GET /api/hotel/<run_id>/<hotel_id> as a plain function (the route only reads the path). Never throws. */
export async function hotelDetails(runId: string, hotelId: string, deps: SearchDeps & { waitMs?: number }): Promise<HotelAnswer> {
  const now = deps.now || Date.now;
  if (typeof runId !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(runId)) return refuse(400, 'bad_run');
  if (typeof hotelId !== 'string' || !/^[A-Za-z0-9-]{1,40}$/.test(hotelId)) return refuse(400, 'bad_hotel');
  // Kill switch first: no read, no paid call.
  if (!deps.settings.searchEnabled || deps.sources.sample) return refuse(503, 'kill_switch');
  const key = deps.settings.keys.liteapi;
  if (!key) return refuse(503, 'no_source');

  // A hit: 0 calls.
  try {
    const snap = await deps.store.getResult(hotelCacheId(hotelId));
    const age = snap ? now() - Date.parse(snap.checked_at) : NaN;
    if (snap && Number.isFinite(age) && age >= 0 && age < HOTEL_DETAILS_TTL_MS) {
      const cached = snapshotResult(snap);
      // HOTEL-2: an answer cached before photos were read is fetched again once (then kept 7 days like any other).
      // COUNT-1: one with fewer than 2 photos only for a day.
      const fresh = photoCount(cached) >= 2 || age < HOTEL_FEW_PHOTOS_TTL_MS;
      if (cached && cached.hotel_id === hotelId && (Number(cached.v) || 1) >= HOTEL_DETAILS_VERSION && fresh) {
        logAnswer(runId, cached, true);
        return { status: 200, body: { ...cached, cached: true } };
      }
    }
  } catch (e: any) {
    console.warn(`hotel ${hotelId} cache read failed: ${e?.message || e}`);
  }

  const flightKey = `${runId}|${hotelId}`;
  const pending = inFlight.get(flightKey);
  if (pending) return pending;
  const work = (async (): Promise<HotelAnswer> => {
    // Only a hotel of this run's own stays.
    let run;
    try { run = await deps.store.getRun(runId); } catch { return refuse(502, 'store'); }
    const waitUntil = Date.now() + (deps.waitMs ?? HOTEL_WAIT_MS);
    while (run && run.status === 'running' && Date.now() < waitUntil) {
      await new Promise((r) => setTimeout(r, 750));
      try { run = await deps.store.getRun(runId); } catch { return refuse(502, 'store'); }
    }
    if (!run || run.status !== 'done' || run.sample) return refuse(404, 'missing');
    let result: any = null;
    try { const snap = await deps.store.getResult(runId); result = snap ? snapshotResult(snap) : null; } catch { result = null; }
    if (!result || !runHasHotel(result, hotelId)) return refuse(404, 'missing');

    const ok = await deps.budget.allowCall('liteapi');
    if (!ok.ok) return refuse(ok.reason === 'kill_switch' ? 503 : 429, ok.reason === 'kill_switch' ? 'kill_switch' : 'provider_cap');
    const started = now();
    const step = async (status: 'done' | 'failed', note?: string) => {
      try { await deps.store.addStep(runId, { step: 'hotel_details', status, ms: now() - started, source: 'LiteAPI', calls: 1, details: { hotel_id: hotelId }, at: new Date(now()).toISOString(), ...(note ? { note } : {}) }); } catch { /* best effort */ }
    };
    let body: any;
    try {
      body = await fetchJson(deps.fetch, liteapiHotelUrl(hotelId), { headers: { 'X-API-Key': key, Accept: 'application/json' } }, deps.settings.timeouts.providerMs);
    } catch (e: any) {
      const msg = String(e?.message || e).slice(0, 120); // HttpError messages name the host and status, never the key
      await step('failed', msg);
      console.warn(`[run ${runId}] hotel ${hotelId} details failed: ${msg}`);
      return refuse(502, 'provider');
    }
    const checkedAt = new Date(now()).toISOString();
    const answer = { ...mapHotelDetails(hotelId, body), checked_at: checkedAt };
    logAnswer(runId, answer, false);
    await step('done');
    try {
      await deps.store.saveResult({ run_id: hotelCacheId(hotelId), checked_at: checkedAt, sample: false, relaxations: [], json: packJson(JSON.stringify(answer)) });
    } catch (e: any) {
      console.warn(`hotel ${hotelId} details not cached: ${e?.message || e}`);
    }
    return { status: 200, body: answer };
  })();
  inFlight.set(flightKey, work);
  try { return await work; } finally { inFlight.delete(flightKey); }
}
