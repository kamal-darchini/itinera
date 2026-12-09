// The chat harness: runs one message (or one eval case) through the real Ask loop (lib/ask/loop.ts)
// on the Seattle → Lisbon sample search in a memory store. Shared by evals/run.ts and tests/phase1/ask.test.ts.
// Fake keys and a fetch that only answers the model session's route: any other URL throws, so no provider is called.

import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { packJson, snapshotResult } from '../../lib/trip.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings, json } from '../../tests/phase1/helpers.ts';

export const ID = '11111111-2222-4333-8444-555555555555';
export const DAY = new Date(NOW).toISOString().slice(0, 10);
export const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
export const DATASET = 'evals/datasets/chat.json';

/** A fakeFetch route for the Anthropic URL that plays the model for one askItinera call. */
export type Session = {
  match: (url: string, init: any) => boolean;
  respond: (url: string, init: any) => Promise<{ status?: number; body?: any }>;
  /** Every request the loop sent and every response it got, in order. */
  reqs: any[];
  responses: any[];
};
/** What answers the loop's model call. disabled: why this mode can't run yet (the runner stops before any case). */
export type ModelAdapter = { mode: string; disabled?: string; session: (script: any[]) => Session };

export const loadDataset = () => json(DATASET);

/** A finished Seattle → Lisbon search (sample data, 0 calls) kept in a memory store under ID. */
export async function storedRun(o: { live?: boolean; liteapiStay?: string } = {}) {
  const store = new MemoryStore();
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const events: any[] = [];
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW + (n++), newId: () => ID }, (e) => events.push(e));
  if (o.live || o.liteapiStay) store.runs.get(ID)!.sample = false;
  if (o.liteapiStay) {
    // One stay as a live LiteAPI hotel, so get_hotel reaches the listing (lib/hotel-details.ts).
    const snap = (await store.getResult(ID))!;
    const r = snapshotResult(snap);
    for (const list of Object.values<any>(r.stays_by_window)) for (const s of list) if (s.id === o.liteapiStay) { s.source = 'LiteAPI'; s.hotel_id = 'lp1'; }
    await store.saveResult({ ...snap, json: packJson(JSON.stringify(r)) });
  }
  const result = events.find((e) => e.type === 'result').result;
  return { store, brief, result };
}

export type AskOpts = { screen: string; message: string; env?: Record<string, string>; store?: MemoryStore; brief?: any; picked?: any; changes?: any[]; extra?: any[]; roundMs?: number; withRun?: boolean; page?: any; turns?: any[]; last_proposal_id?: string; now?: number };

/** One chat message through askItinera. The model is `session`; `extra` routes may answer other URLs (e.g. LiteAPI). */
export async function askChat(session: Session, o: AskOpts) {
  const settings = liveSettings(o.env || {});
  const store = o.store || (await storedRun()).store;
  const { budget } = budgetFor(settings, store);
  const f = fakeFetch([...(o.extra || []), session]);
  const withRun = o.withRun ?? (o.screen === 'plans' || o.screen === 'plan');
  const r = await askItinera({ screen: o.screen, message: o.message, run_id: withRun ? ID : undefined, brief: o.brief, picked: o.picked, changes: o.changes, page: o.page, turns: o.turns, last_proposal_id: o.last_proposal_id, today: '2026-11-16' },
    { settings, budget, store, fetch: f.fn as any, sources: { sample: false }, data, env: o.env || {}, now: () => o.now ?? NOW, roundMs: o.roundMs });
  return { r, session, calls: f.calls, settings, store, budget };
}

export type CaseRun = {
  r: Awaited<ReturnType<typeof askItinera>>;
  /** The graded message's model session (the `before` message's is in `sessions`). */
  session: Session;
  sessions: Session[];
  /** Network calls of both messages (the `before` one first). */
  calls: { url: string }[];
  store: MemoryStore;
  searchesBefore: number;
  searchesAfter: number;
  result: any;
  settings: ReturnType<typeof liveSettings>;
};

/** One dataset case, once. A `before` message (a reply that proposed a search) runs first in the same store. */
export async function runCase(c: any, adapter: ModelAdapter, pages: Record<string, any>): Promise<CaseRun> {
  const { store, brief, result } = await storedRun({ live: c.id === 12 });
  const searchesBefore = await store.getCounter(`searches_${DAY}`);
  const opts: AskOpts = { screen: c.screen, message: c.message, store, brief: c.screen === 'trip' || c.screen === 'home' ? brief : undefined, picked: { ...(c.picked || {}), ...(c.plan_key ? { plan_key: c.plan_key } : {}) }, changes: c.changes, page: c.page ? pages[c.page] : undefined, withRun: c.screen === 'plans' || c.screen === 'plan' };
  const sessions: Session[] = [];
  const calls: { url: string }[] = [];
  if (c.before) {
    const one = await askChat(adapter.session(c.before.script), { screen: c.screen, message: c.before.message, store, withRun: opts.withRun });
    sessions.push(one.session);
    calls.push(...one.calls);
    opts.turns = [{ role: 'traveler', text: c.before.message }, { role: 'itinera', text: one.r.body.parts.map((p: any) => p.text).join(' ') }];
    opts.last_proposal_id = one.r.body.proposal?.id || '';
  }
  const two = await askChat(adapter.session(c.script), opts);
  sessions.push(two.session);
  calls.push(...two.calls);
  return { r: two.r, session: two.session, sessions, calls, store, searchesBefore, searchesAfter: await store.getCounter(`searches_${DAY}`), result, settings: two.settings };
}
