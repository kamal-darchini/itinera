// Code grader, dimension `actions`: do the page actions match, and nothing searches unasked. Scores one case run.
import { type Grader, all, same } from '../types.ts';

export default {
  dimension: 'actions',
  about: 'the page actions the tools made match, and nothing searches unless the case expects it',
  grade({ expect: e, run }) {
    const got = (run.r.body.actions || []).map((a: any) => a.type);
    return all([
      [same(got, e.actions), `actions ${JSON.stringify(got)}, expected ${JSON.stringify(e.actions)}`],
      [e.actions.includes('search') || !got.includes('search'), 'a search action nobody asked for'],
    ]);
  },
} satisfies Grader;
