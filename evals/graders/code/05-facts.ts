// Code grader, dimension `facts`: did the facts guard drop exactly what it should, with no stray price or time. Scores one case run.
import { LEFT_OUT_TEXT } from '../../../lib/ask/guard.ts';
import { type Grader, all } from '../types.ts';

export default {
  dimension: 'facts',
  about: 'the facts guard dropped exactly the parts it should, and no price or time survives where none may',
  grade({ expect: e, run }) {
    const dropped = run.r.log.dropped_parts;
    const figure = (run.r.body.parts || []).find((p: any) => /\$\s?\d|\d:\d\d/.test(p.text.replace(LEFT_OUT_TEXT, '')));
    return all([
      [dropped === e.dropped, `dropped ${dropped}, expected ${e.dropped}`],
      [!e.no_figures || !figure, `a figure survived: "${figure?.text}"`],
    ]);
  },
} satisfies Grader;
