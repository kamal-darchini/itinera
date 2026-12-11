// Roadmap 8 (#127): what /sample hands the page for a signed-out visitor: the two stored samples (data/demo, decision
// #112) exactly as GET /api/runs/<id>/trip would serve them, with their versions, picks, stars and recorded cabin
// fares. Built from the sample file into a memory store (never Firestore, never a provider), once per instance.
// The page then runs on src/ui/backend-visitor.js, which makes no network call at all.

import samples from '../data/demo/samples.json' with { type: 'json' };
import { MemoryStore } from './store/memory.ts';
import { storeSamples, sampleHome, sampleVersions, samplePicks, sampleStars, SAMPLE_IDS, SAMPLE_TRIP } from './samples.ts';
import { readTrip } from './trip.ts';

export type VisitorSamples = {
  home: ReturnType<typeof sampleHome>;
  runs: Record<string, any>;
  versions: any;
  picks: Record<string, any>;
  stars: any[];
  cabins: Record<string, any>;
};

let built: Promise<VisitorSamples> | null = null;

export function visitorSamples(places: any): Promise<VisitorSamples> {
  if (!built) {
    built = (async () => {
      const store = new MemoryStore();
      await storeSamples(store);
      const runs: Record<string, any> = {};
      const picks: Record<string, any> = {};
      for (const id of SAMPLE_IDS) {
        const r = await readTrip(store, id, { places });
        if (r.status === 200) runs[id] = JSON.parse(JSON.stringify(r.body));
        const p = samplePicks(id);
        if (p) picks[id] = p;
      }
      return { home: sampleHome(), runs, versions: sampleVersions(SAMPLE_TRIP), picks, stars: sampleStars(), cabins: (samples as any).cabins || {} };
    })().catch((e) => { built = null; throw e; });
  }
  return built;
}
