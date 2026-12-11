// In-memory store: tests, local development without Firestore.
// Counters and runs vanish on restart, so caps reset too: fine locally,
// never used on Cloud Run (settings pick Firestore there).

import type { Store, RunRecord, RunStep, CounterResult, IntakeRecord, ResultSnapshot, BriefCacheEntry, ChatRecord } from './types.ts';

export class MemoryStore implements Store {
  counters = new Map<string, number>();
  runs = new Map<string, RunRecord>();
  intakes = new Map<string, IntakeRecord>();
  results = new Map<string, ResultSnapshot>();
  briefCache = new Map<string, BriefCacheEntry>();
  chats = new Map<string, ChatRecord>();

  async saveChat(rec: ChatRecord): Promise<void> {
    this.chats.set(`${rec.run_id}_${rec.owner}`, structuredClone(rec));
  }

  async getChat(runId: string, owner: string): Promise<ChatRecord | null> {
    const r = this.chats.get(`${runId}_${owner}`);
    return r ? structuredClone(r) : null;
  }

  async ownedIds(owner: string): Promise<{ runs: string[]; results: string[] }> {
    const runs = [...this.runs.values()].filter((r) => r.owner === owner).map((r) => r.id);
    const results = [...this.results.values()].filter((r) => r.owner === owner).map((r) => r.run_id);
    for (const c of this.chats.values()) if (c.owner === owner) results.push(`chat_${c.run_id}_${c.owner}`);
    return { runs, results };
  }

  async deleteRun(runId: string): Promise<void> {
    this.runs.delete(runId);
    this.results.delete(runId);
  }

  async deleteResult(id: string): Promise<void> {
    this.results.delete(id);
    if (id.startsWith('chat_')) this.chats.delete(id.slice(5));
    if (id.startsWith('brief_')) this.briefCache.delete(id.slice(6));
  }

  async deleteCounters(prefixes: string[]): Promise<number> {
    let n = 0;
    for (const k of [...this.counters.keys()]) if (prefixes.some((p) => p && k.startsWith(p))) { this.counters.delete(k); n++; }
    return n;
  }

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

  async listRuns(limit: number): Promise<RunRecord[]> {
    return [...this.runs.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map((r) => structuredClone(r));
  }

  async getRun(runId: string): Promise<RunRecord | null> {
    const r = this.runs.get(runId);
    return r ? structuredClone(r) : null;
  }

  async recordIntake(rec: IntakeRecord): Promise<void> {
    this.intakes.set(rec.id, structuredClone(rec));
  }

  async getIntake(id: string): Promise<IntakeRecord | null> {
    const r = this.intakes.get(id);
    return r ? structuredClone(r) : null;
  }

  async saveResult(snap: ResultSnapshot): Promise<void> {
    this.results.set(snap.run_id, structuredClone(snap));
  }

  async getResult(runId: string): Promise<ResultSnapshot | null> {
    const r = this.results.get(runId);
    return r ? structuredClone(r) : null;
  }

  async saveBriefCache(entry: BriefCacheEntry): Promise<void> {
    this.briefCache.set(entry.key, structuredClone(entry));
  }

  async getBriefCache(key: string): Promise<BriefCacheEntry | null> {
    const r = this.briefCache.get(key);
    return r ? structuredClone(r) : null;
  }
}
