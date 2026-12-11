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

/** RL hooks (decision #54): which team configuration ran and how likely it was. Never drop propensity. */
export type RunRL = { team_config: string; propensity: number; policy: string };
/** What this run cost: provider calls by source, Anthropic $ (search + linked intake) and wall time. */
export type RunCost = { calls: Record<string, number>; llm_usd: number; intake_usd: number | null; ms: number };
/** A traveler's rating of the plan set (1–5), set later through POST /api/runs/:id/rating. */
export type RunRating = { value: number; plan_key: string | null; at: string };
/** One reading of the traveler's words (/api/trips): who read it and what it cost. */
export type IntakeRecord = { id: string; created_at: string; source: 'claude' | 'keywords'; usd: number; ms: number; reason?: string | null };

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
  /** MEM-1 (lib/run-alive.ts): the process and revision running it, and why a run left running was marked failed. */
  boot?: string;
  revision?: string | null;
  died?: 'process_gone' | 'past_limit';
  // L7-T2 run log (lib/run-log.ts): RL fields, cost, the rules used, the §6 summary.
  rl?: RunRL;
  cost?: RunCost;
  critic_score?: number | null;
  /** Roadmap #8: every part of the critic score (src/curation/critic.js), so it can be checked and re-weighted later. */
  critic?: { version: string; score: number; parts: Record<string, { value: number; weight: number; [k: string]: unknown }> } | null;
  rating?: RunRating | null;
  /** Roadmap #7: "Which would you book?": a plan key of this run, 'none' (None of these), or null (not answered). */
  chosen_plan?: string | null;
  thresholds?: unknown;
  summary?: unknown;
  intake?: IntakeRecord | null;
  /** Decision #59: the AI layout plan for this run, when one was asked for (lib/layout.ts). */
  layout?: { source: 'ai' | 'default'; plan: unknown; ms: number; usd: number; reason?: string; dropped?: string[]; tokens?: { in: number; out: number; cache_read: number; cache_write: number } };
  /** Roadmap #1: 'hit' = answered from a saved result (cache_of = that run), 'miss' = searched; brief_key is the cache key. */
  cache?: 'hit' | 'miss';
  cache_of?: string;
  brief_key?: string;
  fresh?: boolean;
  /** Polish 3: ms from the start of the run until the plans were sent (the layout follows as a second event). */
  result_ms?: number;
  /** Roadmap #27: a night moved between the cities of run `shift_of`; `split` = the new nights per city. */
  shift_of?: string;
  split?: number[];
  /** Compare plans (#97): this run is a version of the trip whose first run is `version_of` (lib/versions.ts). */
  version_of?: string;
  /** Compare plans (#97): the AI layout and arrangement wait until the version is first opened (POST /api/runs/:id/layout). */
  lazy_layout?: boolean;
  /** B4 (#127): the signed-in user who started this run, so "Delete my data" can find it. Absent on runs from before. */
  owner?: string;
};

/**
 * Share link: the result the traveler saw, as JSON, so #/trip/<run_id> can reopen
 * the Plans page with no new search. Kept apart from the run record (Firestore
 * caps a document at 1 MiB, and the trace reads stay small).
 */
export type ResultSnapshot = { run_id: string; checked_at: string; sample: boolean; relaxations: string[]; json: string; prices?: PriceRecord; picks?: PicksRecord; owner?: string };

/**
 * Same picks on a repeat search (lib/sticky.ts): each part's Recommended flight (airline + times)
 * and hotel (hotel_id), and the flights it offered, as short lines for "didn't come back".
 * Decision #86: each offered flight's airline, Ignav id and Google Flights search link (when known),
 * and the flight choices' keys and Ignav ids, so the next search can re-check a missing one by id.
 */
export type PickedFlight = { key: string; line: string; air?: string; ignav?: string; url?: string };
export type PicksRecord = {
  v: number;
  flights: Record<string, { rec: string; offered: PickedFlight[]; choices?: PickedFlight[] }>;
  hotels: Record<string, { rec: string; name: string }>;
};

/** One flight or stay of a stored plan: its id, its match key and its total. */
export type PricePart = { id: string; sig: string | null; total: number | null; name?: string };
export type PriceEntry = { key: string | null; f: PricePart[]; s: PricePart[]; total: number | null };
/**
 * Roadmap #23 (lib/price-watch.ts): the small price record a finished run keeps as a field
 * of its snapshot document. `change` is the compare with the run it re-checked, `history`
 * the checks of that one pair (newest last).
 */
export type PriceRecord = {
  v: number; run_id: string; checked_at: string; sample: boolean; brief_sig: string;
  plans: PriceEntry[]; pick: PriceEntry | null;
  history: { at: string; total: number | null; flight: number | null; hotel: number | null; gone: boolean }[];
  history_sig?: string;
  change: any;
};

/**
 * Roadmap #1 (lib/result-cache.ts): the same brief within 3 h reuses a run's
 * snapshot. Kept in `run_results` as `brief_<key>`, pointing at the run.
 */
export type BriefCacheEntry = { key: string; run_id: string; checked_at: string; picks?: PicksRecord };

/**
 * North-star #7 (lib/chat-thread.ts): one traveler's conversation about one trip, so reopening the
 * trip brings it back. One record per (run, owner): nobody else's thread is ever read. `json` is the
 * cleaned turns, gzipped like the snapshots; `at` is the browser's time of its last change (the newer
 * copy wins), `n` the number of turns.
 */
export type ChatRecord = { run_id: string; owner: string; at: number; updated_at: string; n: number; json: string };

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

  /** L7-T2: one intake reading, so a run can say who read the trip and what it cost. */
  recordIntake(rec: IntakeRecord): Promise<void>;
  getIntake(id: string): Promise<IntakeRecord | null>;

  /** Share link: the stored result of a finished run (lib/trip.ts). */
  saveResult(snap: ResultSnapshot): Promise<void>;
  getResult(runId: string): Promise<ResultSnapshot | null>;

  /** Roadmap #1: the newest finished run for a brief key (lib/result-cache.ts). */
  saveBriefCache(entry: BriefCacheEntry): Promise<void>;
  getBriefCache(key: string): Promise<BriefCacheEntry | null>;

  /** North-star #7: a traveler's conversation about a trip (lib/chat-thread.ts); one record per run and owner. */
  saveChat(rec: ChatRecord): Promise<void>;
  getChat(runId: string, owner: string): Promise<ChatRecord | null>;

  /**
   * B4 "Delete my data" (#127, lib/delete-data.ts). `ownedIds`: the runs and run_results records whose top-level
   * `owner` is this user (chats always had one; runs and the per-user records carry one from B4 on).
   */
  ownedIds(owner: string): Promise<{ runs: string[]; results: string[] }>;
  /** One run: its record, its steps and its stored result (the share link). */
  deleteRun(runId: string): Promise<void>;
  /** One run_results record by its id (prefs_<u>, stars_<u>, picks_…, versions_…, chat_…, askprop_…, brief_…). */
  deleteResult(id: string): Promise<void>;
  /** Every counter whose key starts with one of these prefixes; returns how many went. */
  deleteCounters(prefixes: string[]): Promise<number>;

  /** Roadmap #8 (npm run rl:report): the newest runs, without their steps. Read-only. */
  listRuns?(limit: number): Promise<RunRecord[]>;
}
