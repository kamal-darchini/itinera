// In-memory store: tests, local development without Firestore.
// Counters and runs vanish on restart, so caps reset too: fine locally,
// never used on Cloud Run (settings pick Firestore there).

import type { Store, RunRecord, RunStep, CounterResult } from './types.ts';

export class MemoryStore implements Store {
  counters = new Map<string, number>();
  runs = new Map<string, RunRecord>();

  async incrementIfBelow(key: string, by: number, limit: number): Promise<CounterResult> {
    const now = this.counters.get(key) || 0;
    if (now + by > limit) return { ok: false, value: now };
    this.counters.set(key, now + by);
    return { ok: true, value: now + by };
  }

  async increment(key: string, by: number): Promise<number> {
    const v = (this.counters.get(key) || 0) + by;
    this.counters.set(key, v);
    return v;
  }

  async getCounter(key: string): Promise<number> {
    return this.counters.get(key) || 0;
  }

  async createRun(run: RunRecord): Promise<void> {
    this.runs.set(run.id, structuredClone(run));
  }

  async addStep(runId: string, step: RunStep): Promise<void> {
    const r = this.runs.get(runId);
    if (r) r.steps.push(step);
  }

  async finishRun(runId: string, patch: Partial<RunRecord>): Promise<void> {
    const r = this.runs.get(runId);
    if (r) Object.assign(r, structuredClone(patch));
  }

  async getRun(runId: string): Promise<RunRecord | null> {
    const r = this.runs.get(runId);
    return r ? structuredClone(r) : null;
  }
}
