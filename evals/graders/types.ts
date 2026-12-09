// What a grader is: it scores one dimension of one case run. Add a dimension: drop a new NN-name.ts file in
// graders/code/ whose default export is a Grader (run.ts loads every file there, in name order).
import type { CaseRun } from '../harness/chat.ts';

/** score 0–1 (1 = pass), reason short and human. null = this case doesn't test the dimension. */
export type Grade = { score: number; reason: string } | null;
export type GradeCtx = { c: any; expect: any; run: CaseRun };
export type Grader = { dimension: string; about: string; grade: (x: GradeCtx) => Grade };

export const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
export const pass = (reason = 'ok'): Grade => ({ score: 1, reason });
export const fail = (reason: string): Grade => ({ score: 0, reason });
/** All checks must hold; the reason names the first that didn't. */
export function all(checks: [boolean, string][]): Grade {
  const bad = checks.find(([ok]) => !ok);
  return bad ? fail(bad[1]) : pass();
}
