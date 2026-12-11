// DEMO-1 (#111): instant sample trips for a guest, opened from Home with no search.
//
// data/demo/samples.json (DEMO-2, decision #112: a made-up trip captured by scripts/capture-samples.mjs with the
// in-memory store and built by scripts/build-samples.mjs: prices as the providers answered them, each with its check
// date) holds a 2-city Lisbon + Porto trip with a date version and a premium economy version (one flight checked), its
// picks (a filled plan) and starred hotels, the places it looked up, and one Discover board. They are stored like normal
// runs (runs/<id> and run_results/<id>), owned by the demo user, the first time an instance starts: a sample opens
// through the same GET /api/runs/:id/trip as any trip, 0 provider calls. Its versions and picks are the demo user's
// records, shown to anyone who has none of their own for that trip (a guest's own changes are then kept as theirs);
// a guest with no stars of their own starts from the sample's (copied on their first star or unstar).

import samples from '../data/demo/samples.json' with { type: 'json' };
import type { Store, RunRecord, ResultSnapshot } from './store/types.ts';
import type { VersionsRecord } from './versions.ts';
import type { Star } from './stars.ts';
import type { Picks } from './picks.ts';
import { mergeLearned } from './places-learned.ts';

export const SAMPLE_OWNER = 'itinera-demo';
const S = samples as any;

export const SAMPLE_TRIP: string = S.trip;
export const SAMPLE_IDS: Set<string> = new Set((S.runs as any[]).map((r) => r.id));
export const isSample = (id: unknown) => typeof id === 'string' && SAMPLE_IDS.has(id);

/** A sample's recorded cabin fares (the key: run, cabin, leg), with their check date: 0 calls. null otherwise. */
export function sampleCabin(run: string, cabin: string, leg: unknown): any | null {
  return (S.cabins && S.cabins[`${run}:${cabin}:${leg || ''}`]) || null;
}

/** "Nov 22" from an ISO time (UTC), for "prices checked Nov 22". */
export function checkedDay(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
}

/** What Home shows a guest: the sample trip, and the sample board (ideas: 0 calls to open, kept in the page). */
export function sampleHome(): { trip: { id: string; title: string; sub: string; checked: string }; ideas: any | null } {
  return { trip: { id: S.trip, title: S.title, sub: S.sub, checked: `Prices checked ${checkedDay(S.checked)}` }, ideas: S.ideas || null };
}

export function sampleVersions(trip: string): VersionsRecord | null {
  return trip === S.trip ? { trip, owner: SAMPLE_OWNER, at: Date.parse(S.checked) || 0, chosen: S.versions.chosen, versions: S.versions.versions } : null;
}
export function samplePicks(run: string): Picks | null {
  return isSample(run) && S.picks[run] ? S.picks[run] : null;
}
export function sampleStars(): Star[] {
  return (S.stars as Star[]).map((s) => ({ ...s }));
}

/** The places the samples use, known on every instance (in memory only). */
export function sampleLearned(data: { places: any; airports: any }): void {
  if (S.learned) mergeLearned(data, S.learned);
}

/** Store the sample runs in `store` (a run already there is left as is). Roadmap 8: also the visitor page's memory store. */
export async function storeSamples(store: Store): Promise<void> {
  for (const run of S.runs as RunRecord[]) {
    // PLACE-1: a sample edited since it was stored (sample_rev) is stored again; otherwise it is left as is.
    const had = (await store.getRun(run.id)) as any;
    if (had && (had.sample_rev || 1) >= ((run as any).sample_rev || 1)) continue;
    const snap = (S.results as ResultSnapshot[]).find((x) => x.run_id === run.id);
    if (!snap) continue;
    await store.saveResult({ ...snap });
    await store.createRun({ ...run, owner: SAMPLE_OWNER } as any);
  }
}

let seeded: Promise<void> | null = null;
/** Store the sample runs once per instance (a run already there is left as is). Never throws. */
export function ensureSamples(store: Store): Promise<void> {
  if (!seeded) {
    seeded = storeSamples(store).catch((e: any) => { console.warn(`[samples] not stored: ${e?.message || e}`); seeded = null; });
  }
  return seeded;
}
