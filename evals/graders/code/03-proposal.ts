// Code grader, dimension `proposal`: is the kind of change right (none / free / paid), with the right chips. Scores one case run.
import { type Grader, all } from '../types.ts';

/** none = nothing changes; free = applied at once (filter, choose, undo…); paid = a search proposal or a search after a yes. */
export const kindOf = (proposal: string, actions: string[]) => (proposal === 'paid' || actions.includes('search') ? 'paid' : actions.length ? 'free' : 'none');

export default {
  dimension: 'proposal',
  about: 'the kind of change (none / free / paid) and the proposal chips',
  grade({ expect: e, run }) {
    const got = kindOf(run.r.log.proposal, run.r.log.actions);
    const want = kindOf(e.proposal, e.actions);
    const chips = run.r.body.proposal?.chips?.length ?? 0;
    return all([
      [got === want, `${got}, expected ${want}`],
      [e.chips === undefined || chips === e.chips, `${chips} chips, expected ${e.chips}`],
    ]);
  },
} satisfies Grader;
