// Store: where runs, their steps (the trace) and the cost counters live.
// Firestore in production and against the emulator; memory in tests and when
// no Firestore is configured. Both implement this interface.

export type RunStep = {
  step: string; // intake | flights | stays | plans | live_check | error
  status: 'done' | 'failed' | 'skipped';
  ms: number;
  source?: string;
  looked?: number;
  passed?: number;
  calls?: number;
  usd?: number;
  note?: string;
  details?: unknown; // e.g. per-stay-window counts
  at: string; // ISO time
};

export type RunRecord = {
  id: string;
  created_at: string;
  text?: string;
  brief?: unknown;
  config_version?: string;
  status: 'running' | 'done' | 'failed' | 'blocked';
  sample: boolean;
  steps: RunStep[];
  usd: number;
  ms?: number;
  plans?: unknown;
  error?: string;
};

export type CounterResult = { ok: boolean; value: number };

export interface Store {
  /**
   * Atomically add `by` to counter `key` only if the result stays ≤ `limit`.
   * This is what makes every cap a hard cap: two requests at once can't both
   * slip under it.
   */
  incrementIfBelow(key: string, by: number, limit: number): Promise<CounterResult>;
  /** Unconditional add (for recording actual spend after a call). */
  increment(key: string, by: number): Promise<number>;
  getCounter(key: string): Promise<number>;

  createRun(run: RunRecord): Promise<void>;
  addStep(runId: string, step: RunStep): Promise<void>;
  finishRun(runId: string, patch: Partial<RunRecord>): Promise<void>;
  getRun(runId: string): Promise<RunRecord | null>;
}
