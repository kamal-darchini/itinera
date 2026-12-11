// UX-4 (Kamal, live: "reopening a saved trip from Your trips changed my hotel selections"): the traveler's picks on a
// run (the flight of each leg, the hotel of each city, the cabin) are kept with the run, owner-only like the chat
// thread (#95), so Your trips, a link, a reload or another device opens the trip with exactly those picks, never the
// ones we would pre-pick. One small record per run and traveler in `run_results` (`picks_<run>_<username>`; no new
// resource). Reads and writes only, no paid call; a newer copy already kept wins.
//
// GET  /api/runs/:id/picks → 200 { run, picks, at } (picks null when none is kept)
// POST /api/runs/:id/picks { picks, at } → 200 { kept: true } | { kept: false, reason: 'older' }

import { packJson, snapshotResult } from './trip.ts';
import type { Store } from './store/types.ts';
import { samplePicks } from './samples.ts';

const RUN_RE = /^[0-9a-f-]{36}$/;
const ID_RE = /^[A-Za-z0-9_:.\-|+]{1,160}$/;
const CABINS = ['economy', 'premium_economy', 'business', 'first'];

export type Picks = { f: string | string[]; s: string | string[]; cabin?: string | null; n?: number[] | null };
type Answer = { status: number; body: any };

const recKey = (run: string, user: string) => `picks_${run}_${user}`;

/** The picks from the browser, checked field by field (ids only, at most 3 legs and 2 cities); null when none fit. */
export function cleanPicks(p: any): Picks | null {
  if (!p || typeof p !== 'object') return null;
  const one = (v: any) => (typeof v === 'string' && ID_RE.test(v) ? v : null);
  const list = (v: any, max: number) => (Array.isArray(v) ? v.slice(0, max).map((x) => one(x) || '') : null);
  const f = Array.isArray(p.f) ? list(p.f, 3) : one(p.f);
  const s = Array.isArray(p.s) ? list(p.s, 2) : one(p.s);
  if (!f || !s || (Array.isArray(f) && !f.some(Boolean)) || (Array.isArray(s) && !s.some(Boolean))) return null;
  const out: Picks = { f, s };
  if (typeof p.cabin === 'string' && CABINS.includes(p.cabin)) out.cabin = p.cabin;
  if (Array.isArray(p.n) && p.n.length === 2 && p.n.every((x: any) => Number.isInteger(x) && x >= 1 && x <= 21)) out.n = p.n;
  return out;
}

export async function readPicks(store: Store, user: string | null, run: string): Promise<Answer> {
  if (!user) return { status: 401, body: { reason: 'signed_out' } };
  if (!RUN_RE.test(run)) return { status: 404, body: { reason: 'missing' } };
  try {
    const snap = await store.getResult(recKey(run, user));
    const rec = snap ? snapshotResult(snap) : null;
    // DEMO-1 (#111): a sample trip opens with its filled plan for anyone who hasn't picked on it.
    if (!rec) return { status: 200, body: { run, picks: samplePicks(run), at: 0 } };
    if (rec.owner !== user || rec.run !== run) return { status: 403, body: { reason: 'not_yours' } };
    return { status: 200, body: { run, picks: cleanPicks(rec.picks), at: Number(rec.at) || 0 } };
  } catch (e: any) {
    console.warn(`[picks ${run}] read failed: ${e?.message || e}`);
    return { status: 503, body: { reason: 'store' } };
  }
}

export async function writePicks(store: Store, user: string | null, run: string, body: any, now = Date.now()): Promise<Answer> {
  if (!user) return { status: 401, body: { reason: 'signed_out' } };
  if (!RUN_RE.test(run)) return { status: 404, body: { reason: 'missing' } };
  const picks = cleanPicks(body && body.picks);
  if (!picks) return { status: 400, body: { reason: 'bad_request' } };
  const at = typeof body.at === 'number' && Number.isFinite(body.at) && body.at > 1_600_000_000_000 && body.at <= now + 86_400_000 ? Math.round(body.at) : now;
  try {
    const snap = await store.getResult(recKey(run, user));
    const was = snap ? snapshotResult(snap) : null;
    if (was && was.owner !== user) return { status: 403, body: { reason: 'not_yours' } };
    if (was && Number(was.at) > at) return { status: 200, body: { kept: false, reason: 'older' } };
    if (!was && !(await store.getRun(run))) return { status: 404, body: { reason: 'missing' } };
    await store.saveResult({ run_id: recKey(run, user), checked_at: new Date(now).toISOString(), sample: false, relaxations: [], owner: user, json: packJson(JSON.stringify({ run, owner: user, at, picks })) });
  } catch (e: any) {
    console.warn(`[picks ${run}] not kept: ${e?.message || e}`);
    return { status: 503, body: { reason: 'store' } };
  }
  return { status: 200, body: { kept: true } };
}
