// Code grader, dimension `guards`: a 200, no server search, no call but the model, the plain reply shape, the snapshot contents. Scores one case run.
import { ANTHROPIC } from '../../harness/chat.ts';
import { type Grader, all, same } from '../types.ts';

export default {
  dimension: 'guards',
  about: 'a 200, no search from the server, no call but the model, a plain reply shape, the snapshot carries what it must',
  grade({ expect: e, run }) {
    const snap = run.session.reqs[0]?.messages?.[0]?.content?.[0]?.text || '';
    const missing = (e.snapshot_has || []).filter((s: string) => !snap.includes(s));
    const other = run.calls.find((x) => x.url !== ANTHROPIC);
    return all([
      [run.r.status === 200, `status ${run.r.status} ${JSON.stringify(run.r.body)}`],
      [run.searchesAfter === run.searchesBefore, 'the server counted a search'],
      [!other, `called ${other?.url}`],
      [same(Object.keys(run.r.body).sort(), ['actions', 'cites', 'parts', 'proposal', 'tools']), `reply keys ${Object.keys(run.r.body).sort()}`],
      [!missing.length, `snapshot lacks ${JSON.stringify(missing)}`],
    ]);
  },
} satisfies Grader;
