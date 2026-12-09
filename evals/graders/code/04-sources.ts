// Code grader, dimension `sources`: is each reply part labelled with the right source. Scores one case run.
import { type Grader, all, same } from '../types.ts';

export default {
  dimension: 'sources',
  about: 'each reply part is labelled with the right source (our_data, general, trip, missing…)',
  grade({ expect: e, run }) {
    const got = [...new Set((run.r.body.parts || []).map((p: any) => p.source))].sort();
    const want = [...e.sources].sort();
    return all([[same(got, want), `sources ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`]]);
  },
} satisfies Grader;
