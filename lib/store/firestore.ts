// Firestore store (production, or local against the Firestore emulator).
//
// Layout:
//   counters/{key}            { value }            e.g. counters/searches_2026-11-16
//   runs/{runId}              run record without steps
//   runs/{runId}/steps/{n}    one document per step (the trace)
//   run_results/{runId}       the result the traveler saw, as one JSON string (share link)
//   run_results/brief_{key}   { key, run_id, checked_at }: the same brief within 3 h reuses that run (roadmap #1)
//   run_results/chat_{runId}_{owner}   one traveler's conversation about that trip (north-star #7)
//
// B4 (#127): runs and the per-user run_results records carry a top-level `owner` (the signed-in user), so "Delete my
// data" finds them with one equality query each (single-field indexes are automatic: no new index, no new resource).
//
// Counters use a transaction, so a cap can't be overshot by two requests at
// once. Firestore free tier: 50k reads / 20k writes a day; one search writes
// about 8 documents.

import type { Store, RunRecord, RunStep, CounterResult, IntakeRecord, ResultSnapshot, BriefCacheEntry, ChatRecord } from './types.ts';

/**
 * DEMO-2 (decision #112): the first sample trips (DEMO-1) are retired: their documents may still be stored, and the app
 * never reads or serves them.
 */
export const RETIRED_RUN = /^5a3b1e00-0000-4000-8000-00000000000[1-4]$/;

/** A chat record's document id: the run and its owner (both checked: a uuid and a sign-in username). */
const CHAT_ID_RE = /^[0-9a-f-]{36}_[a-z0-9._-]{1,40}$/;

const OWNER_RE = /^[a-z0-9._-]{1,40}$/;
const RUN_ID_RE = /^[0-9a-f-]{36}$/;
/** A document id we may delete by name: no slash, nothing odd. */
const RESULT_ID_RE = /^[A-Za-z0-9._:|-]{1,200}$/;

/** The small slice of the Firestore client this store uses (lets tests pass a fake). */
export type FirestoreLike = {
  collection(path: string): any;
  doc(path: string): any;
  runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T>;
};

export class FirestoreStore implements Store {
  db: FirestoreLike;
  constructor(db: FirestoreLike) {
    this.db = db;
  }

  async incrementIfBelow(key: string, by: number, limit: number): Promise<CounterResult> {
    const ref = this.db.doc(`counters/${key}`);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = snap.exists ? Number(snap.data().value) || 0 : 0;
      if (now + by > limit) return { ok: false, value: now };
      tx.set(ref, { value: now + by, updated_at: new Date().toISOString() });
      return { ok: true, value: now + by };
    });
  }

  async increment(key: string, by: number): Promise<number> {
    const ref = this.db.doc(`counters/${key}`);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const v = (snap.exists ? Number(snap.data().value) || 0 : 0) + by;
      tx.set(ref, { value: v, updated_at: new Date().toISOString() });
      return v;
    });
  }

  async getCounter(key: string): Promise<number> {
    const snap = await this.db.doc(`counters/${key}`).get();
    return snap.exists ? Number(snap.data().value) || 0 : 0;
  }

  async createRun(run: RunRecord): Promise<void> {
    const { steps, ...rest } = run;
    await this.db.doc(`runs/${run.id}`).set(clean(rest));
    for (const s of steps) await this.addStep(run.id, s);
  }

  async addStep(runId: string, step: RunStep): Promise<void> {
    await this.db.collection(`runs/${runId}/steps`).add(clean(step));
  }

  async finishRun(runId: string, patch: Partial<RunRecord>): Promise<void> {
    const { steps, ...rest } = patch;
    await this.db.doc(`runs/${runId}`).set(clean(rest), { merge: true });
  }

  async getRun(runId: string): Promise<RunRecord | null> {
    if (RETIRED_RUN.test(runId)) return null;
    const snap = await this.db.doc(`runs/${runId}`).get();
    if (!snap.exists) return null;
    const steps = await this.db.collection(`runs/${runId}/steps`).orderBy('at').get();
    return { ...(snap.data() as RunRecord), steps: steps.docs.map((d: any) => d.data() as RunStep) };
  }

  // B4: what this user owns (ids only: select() reads no fields).
  async ownedIds(owner: string): Promise<{ runs: string[]; results: string[] }> {
    if (!OWNER_RE.test(owner)) return { runs: [], results: [] };
    const [runs, results] = await Promise.all([
      this.db.collection('runs').where('owner', '==', owner).select().get(),
      this.db.collection('run_results').where('owner', '==', owner).select().get(),
    ]);
    return { runs: runs.docs.map((d: any) => d.id), results: results.docs.map((d: any) => d.id) };
  }

  async deleteRun(runId: string): Promise<void> {
    if (!RUN_ID_RE.test(runId)) return;
    const steps = await this.db.collection(`runs/${runId}/steps`).get();
    for (const d of steps.docs) await d.ref.delete();
    await this.db.doc(`runs/${runId}`).delete();
    await this.db.doc(`run_results/${runId}`).delete();
  }

  async deleteResult(id: string): Promise<void> {
    if (!RESULT_ID_RE.test(id)) return;
    await this.db.doc(`run_results/${id}`).delete();
  }

  // Counters by key prefix: a range on the document id (no index needed).
  async deleteCounters(prefixes: string[]): Promise<number> {
    let n = 0;
    for (const p of prefixes) {
      if (!p || !RESULT_ID_RE.test(p)) continue;
      const snap = await this.db.collection('counters').where('__name__', '>=', p).where('__name__', '<', `${p}\uf8ff`).select().get();
      for (const d of snap.docs) { await d.ref.delete(); n++; }
    }
    return n;
  }

  // Roadmap #8: the newest runs for the report (one read per run, no steps; the single-field index is automatic).
  async listRuns(limit: number): Promise<RunRecord[]> {
    const snap = await this.db.collection('runs').orderBy('created_at', 'desc').limit(limit).get();
    return snap.docs.map((d: any) => ({ ...(d.data() as RunRecord), steps: [] }));
  }

  // L7-T2: intake readings in their own collection (intakes/{id}); the run links to one.
  async recordIntake(rec: IntakeRecord): Promise<void> {
    await this.db.doc(`intakes/${rec.id}`).set(clean(rec));
  }

  async getIntake(id: string): Promise<IntakeRecord | null> {
    const snap = await this.db.doc(`intakes/${id}`).get();
    return snap.exists ? (snap.data() as IntakeRecord) : null;
  }

  // Share link: one document per finished run; lib/trip.ts keeps it under the 1 MiB limit.
  async saveResult(snap: ResultSnapshot): Promise<void> {
    await this.db.doc(`run_results/${snap.run_id}`).set(clean(snap));
  }

  async getResult(runId: string): Promise<ResultSnapshot | null> {
    if (RETIRED_RUN.test(runId)) return null;
    const snap = await this.db.doc(`run_results/${runId}`).get();
    return snap.exists ? (snap.data() as ResultSnapshot) : null;
  }

  // Roadmap #1: a pointer per brief key, in the same collection (no new resource, no index).
  async saveBriefCache(entry: BriefCacheEntry): Promise<void> {
    await this.db.doc(`run_results/brief_${entry.key}`).set(clean(entry));
  }

  async getBriefCache(key: string): Promise<BriefCacheEntry | null> {
    if (!/^[0-9a-f]{64}$/.test(key)) return null;
    const snap = await this.db.doc(`run_results/brief_${key}`).get();
    return snap.exists ? (snap.data() as BriefCacheEntry) : null;
  }

  // North-star #7: one small document per trip and traveler, in the same collection (no new resource, no index).
  async saveChat(rec: ChatRecord): Promise<void> {
    const id = `${rec.run_id}_${rec.owner}`;
    if (!CHAT_ID_RE.test(id)) throw new Error('bad chat id');
    await this.db.doc(`run_results/chat_${id}`).set(clean(rec));
  }

  async getChat(runId: string, owner: string): Promise<ChatRecord | null> {
    const id = `${runId}_${owner}`;
    if (!CHAT_ID_RE.test(id)) return null;
    const snap = await this.db.doc(`run_results/chat_${id}`).get();
    return snap.exists ? (snap.data() as ChatRecord) : null;
  }
}

/** Firestore rejects `undefined`; drop those fields. */
function clean<T>(o: T): T {
  return JSON.parse(JSON.stringify(o));
}
