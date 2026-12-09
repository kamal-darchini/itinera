// Code grader, dimension `tools`: did the right tools run, in order. Scores one case run.
import { type Grader, all, same } from '../types.ts';

export default {
  dimension: 'tools',
  about: 'the right tools ran, in order; a tool error reached the model when expected; at the bound only the reply tool',
  grade({ expect: e, run }) {
    const got = run.r.log.tools;
    return all([
      [same(got, e.tools), `ran ${JSON.stringify(got)}, expected ${JSON.stringify(e.tools)}`],
      [!e.tool_error || run.r.log.calls.some((x: any) => !x.ok), 'expected a tool error the model could relay'],
      [!e.final_round_no_tools || same(run.session.reqs.at(-1)?.tool_choice, { type: 'tool', name: 'reply' }), 'final round still offered tools'],
    ]);
  },
} satisfies Grader;
