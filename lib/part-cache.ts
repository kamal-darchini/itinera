// Roadmap #14, re-search only what changed.
//
// An edited trip ("a day later", "3 of us", "a quieter hotel") searches again, but only the provider
// calls whose own inputs changed are made; the others reuse their answer from a recent search.
// There is no table of edit types → affected parts. Each provider call (one flight search, one leg,
// one hotel window) is run once with the brief behind a read-tracer, which records every field the
// call actually read and its value. The part is kept under a key built from those (path, value) pairs
// plus the call's own arguments (the leg, the stay window, the hotel pool size). On the next search the
// same paths are read from the new brief: same values → same key → the kept answer; anything the call
// read that changed → a new key → the call runs. The AI's reading of the edit decides what changed in the
// brief; code only compares the inputs each call really used.
//
// Honest prices:
//   - a kept part is reused only within ITINERA_PART_CACHE_MIN (by default ITINERA_RESULT_CACHE_MIN, 180 min: the
//     same window as a repeated search, roadmap #1; 0 turns reuse off); every offer keeps its own retrieved_at, so its "checked" label stays true;
//   - the fare check by id (B5, lib/fare-check.ts), the live check, the re-check by id and the cached-fare
//     fallback are never reused: they run on every search, so "Not confirmed by the airline" is unchanged;
//   - "Check prices again" (fresh: true) reuses nothing; sample data is never kept;
//   - a call that failed, or reported trouble (a timeout, a failed retry), is never kept.
// The run's "Prices checked" time is the oldest reused part's (partCacheFor().checkedAt).
//
// Stored in run_results (no new collection): `part_<key>` (the answer, gzipped) and `parts_<call>` (the
// last few path sets that call read, so a lookup knows which fields to compare). Never throws: a store
// error is a miss.

import { createHash } from 'node:crypto';
import { NOT_SEARCH, stable } from './result-cache.ts';
import { packJson, snapshotResult, MAX_SNAPSHOT_BYTES } from './trip.ts';
import type { Store } from './store/types.ts';
import type { Sources } from './providers/index.ts';
import type { FlightSource, StaySource, SourceContext } from './providers/types.ts';

/** Bump when a kept part's shape or meaning changes in code. */
export const PART_CACHE_VERSION = 1;
/** How many different path sets a call's index remembers (a call reads more fields on some trips). */
const PATH_SETS = 6;

type Trace = Map<string, string>;
type Replay = { name: string; args: any[] }[];

/** A plain object or array: traced field by field (a copy of the brief then records only what is read). */
const isPlain = (v: any) => v !== null && typeof v === 'object' && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
/** A read value as the key sees it: an object or array only by being there (its fields are read one by one). */
const rep = (v: any) => (isPlain(v) ? (Array.isArray(v) ? '[]' : '{}') : stable(v));
const keysOf = (o: any, root: boolean) => Object.keys(o).filter((k) => o[k] !== undefined && !(root && NOT_SEARCH.has(k))).sort();
const hash = (v: any) => createHash('sha256').update(stable(v)).digest('hex');

/** The brief behind a tracer: every field read (and every key list taken) goes into `trace`. */
export function traced<T extends object>(obj: T, trace: Trace, live: { on: boolean }, path: string[] = []): T {
  const at = (k: string) => JSON.stringify([...path, k]);
  const skip = (k: string | symbol) => typeof k === 'symbol' || !live.on || (path.length === 0 && NOT_SEARCH.has(k));
  return new Proxy(obj, {
    get(t, k, r) {
      const v = Reflect.get(t, k, r);
      if (skip(k)) return v;
      const d = Reflect.getOwnPropertyDescriptor(t, k);
      if (isPlain(v) && !(d && !d.configurable && !d.writable)) {
        trace.set(at(k as string), rep(v));
        return traced(v as any, trace, live, [...path, k as string]);
      }
      trace.set(at(k as string), stable(v));
      return v;
    },
    has(t, k) {
      if (!skip(k)) trace.set(at(k as string), rep((t as any)[k]));
      return Reflect.has(t, k);
    },
    ownKeys(t) {
      if (live.on) trace.set(JSON.stringify([...path, '#keys']), stable(keysOf(t, path.length === 0)));
      return Reflect.ownKeys(t);
    },
  });
}

/** What the brief holds at a recorded path, as the tracer would have recorded it. */
function repAt(brief: any, p: string): string {
  const path: string[] = JSON.parse(p);
  let v = brief;
  for (let i = 0; i < path.length; i++) {
    if (path[i] === '#keys' && i === path.length - 1) return stable(v && typeof v === 'object' ? keysOf(v, i === 0) : []);
    v = v == null ? undefined : v[path[i]];
  }
  return rep(v);
}

const partKey = (call: string, slot: string, pairs: [string, string][]) =>
  hash({ v: PART_CACHE_VERSION, call, slot, rev: process.env.K_REVISION || '', reads: [...pairs].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) });
const indexId = (call: string) => `parts_${hash({ v: PART_CACHE_VERSION, call, rev: process.env.K_REVISION || '' }).slice(0, 40)}`;

/** Answers this run took from a kept part (the source returned it), so a step can log 0 calls. */
const reusedLists = new WeakSet<object>();
export const reusedPart = (raws: any) => Boolean(raws && typeof raws === 'object' && reusedLists.has(raws));

export type PartUse = { call: string; slot: string; age_min: number; at: number };
export type PartCache = {
  sources: Sources;
  /** The parts reused so far, and how many calls ran instead. */
  reused: PartUse[];
  ran: number;
  /** "Prices checked": the oldest reused part's time when one was reused, else `nowMs`. */
  checkedAt(nowMs: number): number;
};

/** `at`: the run's start, the one clock reading the cache uses (a part's age, and a kept part's time: the earlier, the more honest). */
export type PartCacheOpts = { store: Store; ttlMs: number; at: number; fresh?: boolean; runId?: string };

/**
 * The run's sources with flight and hotel searches going through the part cache. Off (the sources as they
 * are) on sample data or with no cache time.
 */
export function partCacheFor(sources: Sources, o: PartCacheOpts): PartCache {
  const me: PartCache = {
    sources, reused: [], ran: 0,
    checkedAt(nowMs: number) {
      const oldest = Math.min(...me.reused.map((u) => u.at));
      return Number.isFinite(oldest) && oldest < nowMs ? oldest : nowMs;
    },
  };
  if (sources.sample || !(o.ttlMs > 0)) return me;

  /** The newest kept part for this call whose recorded reads match the brief now, or null. */
  async function find(call: string, slot: string, brief: any): Promise<{ raws: any[]; replay: Replay; at: number } | null> {
    if (o.fresh) return null;
    try {
      const idx = await o.store.getResult(indexId(call));
      const sets: string[][] = idx ? snapshotResult(idx) : [];
      const hits = await Promise.all(sets.map(async (paths) => {
        const key = partKey(call, slot, paths.map((p) => [p, repAt(brief, p)]));
        const snap = await o.store.getResult(`part_${key}`);
        if (!snap || snap.sample) return null;
        const at = Date.parse(snap.checked_at);
        const age = o.at - at;
        if (!Number.isFinite(age) || age < 0 || age >= o.ttlMs) return null;
        const body = snapshotResult(snap);
        return Array.isArray(body?.raws) ? { raws: body.raws, replay: Array.isArray(body.replay) ? body.replay : [], at } : null;
      }));
      return hits.filter(Boolean).sort((a, b) => b!.at - a!.at)[0] || null;
    } catch (e: any) {
      console.warn(`part cache lookup failed: ${e?.message || e}`);
      return null;
    }
  }

  async function keep(call: string, slot: string, trace: Trace, raws: any[], replay: Replay, at: number) {
    try {
      const pairs = [...trace.entries()];
      const key = partKey(call, slot, pairs);
      const json = packJson(JSON.stringify({ raws, replay }));
      if (Buffer.byteLength(json, 'utf8') > MAX_SNAPSHOT_BYTES) return;
      await o.store.saveResult({ run_id: `part_${key}`, checked_at: new Date(at).toISOString(), sample: false, relaxations: [], json });
      const paths = pairs.map(([p]) => p).sort();
      const idx = await o.store.getResult(indexId(call)).catch(() => null);
      const sets: string[][] = idx ? snapshotResult(idx) : [];
      const same = (s: string[]) => s.length === paths.length && s.every((p, i) => p === paths[i]);
      if (sets.length && same(sets[0])) return;
      const next = [paths, ...sets.filter((s) => !same(s))].slice(0, PATH_SETS);
      await o.store.saveResult({ run_id: indexId(call), checked_at: new Date(at).toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify(next)) });
    } catch (e: any) {
      console.warn(`${o.runId ? `[run ${o.runId}] ` : ''}part not kept: ${e?.message || e}`);
    }
  }

  /**
   * One provider call through the cache. `hooks` are the call's callbacks (the cabin fallback, trouble, the
   * hotel window's stats): recorded on a miss and told again on a hit, so the run reads the same facts.
   */
  async function through<R>(call: string, slot: string, brief: any, hooks: Record<string, any>, run: (b: any, h: Record<string, any>) => Promise<R>): Promise<R> {
    const hit = await find(call, slot, brief);
    if (hit) {
      for (const r of hit.replay) { try { hooks[r.name]?.(...r.args); } catch { /* a hook's own trouble isn't the part's */ } }
      const raws = hit.raws as any;
      reusedLists.add(raws);
      me.reused.push({ call, slot, age_min: Math.round((o.at - hit.at) / 60000), at: hit.at });
      return raws as R;
    }
    me.ran += 1;
    const trace: Trace = new Map();
    const live = { on: true };
    const replay: Replay = [];
    let trouble = false;
    const wrapped: Record<string, any> = {};
    for (const [name, fn] of Object.entries(hooks)) {
      if (typeof fn !== 'function') continue;
      wrapped[name] = (...args: any[]) => {
        if (name === 'onTrouble') trouble = true;
        try { replay.push({ name, args: JSON.parse(JSON.stringify(args)) }); } catch { trouble = true; }
        return fn(...args);
      };
    }
    let raws: R;
    try {
      raws = await run(traced(brief, trace, live), wrapped);
    } catch (e: any) {
      live.on = false;
      // The tracer can't be cloned; such a call runs as it always did, and isn't kept.
      if (e?.name === 'DataCloneError') return run(brief, hooks);
      throw e;
    }
    live.on = false;
    if (!trouble && Array.isArray(raws)) await keep(call, slot, trace, raws, replay, o.at);
    return raws;
  }

  const flightsOf = (f: FlightSource): FlightSource => ({
    ...f,
    name: f.name, sample: f.sample,
    search: (brief, ctx, opts) => through(`${f.name}|search`, '', brief, { ...(opts || {}) },
      (b, h) => f.search(b, ctx, opts ? h : undefined)),
    ...(f.searchOneWay ? {
      searchOneWay: (brief: any, leg: any, ctx: SourceContext, opts: any) => through(`${f.name}|one_way`, stable(leg), brief, { ...(opts || {}) },
        (b, h) => f.searchOneWay!(b, leg, ctx, opts ? h : undefined)),
    } : {}),
  });
  const staysOf = (s: StaySource): StaySource => ({
    ...s,
    name: s.name, sample: s.sample,
    search: (brief, win, ctx) => through(`${s.name}|stays`, stable({ win, per_call: ctx.data.hotelsPerCall ?? null, per_search: ctx.data.hotelsPerSearch ?? null }), brief,
      { ...(ctx.onStats ? { onStats: ctx.onStats } : {}) },
      (b, h) => s.search(b, win, h.onStats ? { ...ctx, onStats: h.onStats } : ctx)),
  });

  const flights = flightsOf(sources.flights);
  me.sources = {
    ...sources,
    flights,
    stays: staysOf(sources.stays),
    // Decision #65's better-cabin search is the same source with another cabin: it shares the flights' parts.
    ...(sources.upgrade ? { upgrade: sources.upgrade === sources.flights ? flights : flightsOf(sources.upgrade) } : {}),
  };
  return me;
}

/** One log line: what was reused and how old (counts and ages only, no place or date). */
export function partLogLine(runId: string, pc: PartCache): string {
  return `[run ${runId}] parts: reused=${pc.reused.length} ran=${pc.ran}${pc.reused.length ? ` ages_min=${pc.reused.map((u) => u.age_min).join(',')}` : ''}`;
}
