// HOTEL-1 (Kamal: "Historic & unique flaky (Pestana Vintage Porto)"): whether a hotel is historic or one of a kind
// is decided ONCE per hotel and kept, so the category holds the same hotels on every search.
//
//   judgeStories(stays, deps) → { stories: { [hotel name]: story | '' }, log }
//
// Same pattern as the other Claude calls (decision #58) and the learned cities (lib/places-learned.ts):
//   - template           a JSON schema whose field descriptions carry the meaning; Haiku fills it from each hotel's
//                        name and its own description ("World Heritage Site", a former palace or convent …)
//   - batched            the hotels not judged before go in at most STORY_CALLS calls side by side (STORY_BATCH each)
//                        on the first search of a city; later searches cost nothing
//   - cost guard         reserve the worst case, settle the real usage; the $ caps refuse with 0 calls
//   - checked in code    ids from the list only, a short phrase with no digits or markup
//   - kept               one document in run_results (`hotel_stories`), by the source's hotel id; a judged hotel
//                        (historic or not) is never asked about again
// Never throws: any failure leaves the hotels not judged (the layout's own guess, if any, still shows).

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { packJson, snapshotResult } from './trip.ts';
import type { Store } from './store/types.ts';
import { aboutText } from './layout.ts';

export const STORIES_DOC = 'hotel_stories';
/** New hotels judged per call, and calls side by side per search (a city's pool of ~130 in one search). */
export const STORY_BATCH = 70;
export const STORY_CALLS = 2;
/** The description excerpt each hotel is judged on (its name carries most of it: "… & World Heritage Site"). */
export const STORY_ABOUT_CHARS = 160;
export const STORY_MAX_CHARS = 50;
export const STORIES_MAX_TOKENS = 3000;
export const STORIES_TIMEOUT_MS = 12_000;
/** Hotels kept in the document (the oldest judgments go first). */
export const STORIES_KEEP = 3000;
export const STORIES_REFRESH_MS = 30_000;

export type Judged = { n: string; s: string; at: string };
export type StoriesDeps = { settings: Settings; budget: Budget; fetch: FetchLike; store?: Store | null; now?: () => number; timeoutMs?: number };
export type StoriesLog = { judged: number; asked: number; usd: number; ms: number; reason?: string };

/** The key a judgment is kept under: the source and its own hotel id (a hotel without one isn't kept). */
export function storyKey(s: any): string | null {
  const id = s && s.hotel_id;
  if (id === undefined || id === null || id === '' || id === 'missing') return null;
  return `${String(s.source || 'x').toLowerCase()}|${String(id)}`.slice(0, 80);
}

export function storiesSchema(ids: string[]) {
  return {
    type: 'object', additionalProperties: false, required: ['hotels'],
    properties: {
      hotels: {
        type: 'array', description: 'One item for every hotel in the list, in any order.',
        items: {
          type: 'object', additionalProperties: false, required: ['hotel', 'historic', 'story'],
          properties: {
            hotel: { type: 'string', enum: ids, description: 'The hotel\'s id from the list (e.g. "h3").' },
            historic: { type: 'boolean', description: 'true when the stay itself is historic or one of a kind, as its name, its own description or what you reliably know says: a historic building, a restored old place (a former palace, convent, monastery, manor, factory, station), a landmark, a hotel that is itself a World Heritage Site or inside a UNESCO-listed building, or a truly unusual stay. false for an ordinary or modern hotel, or one only near old sights. Never guess.' },
            story: { type: 'string', description: `Only when historic is true, else "": under ${STORY_MAX_CHARS} characters, what makes it so (e.g. "restored former convent", "World Heritage Site building"). No numbers.` },
          },
        },
      },
    },
  };
}

export function storiesSystemPrompt(): string {
  return [
    'You decide, for a trip planner, which hotels are historic or one of a kind, so travelers who love character can find them.',
    'Each hotel comes with its name and an excerpt of its own description. Judge each one once; your answer is kept for that hotel.',
    'A name or description that says the building is a World Heritage Site, a former palace, convent or monastery, a restored historic building or a landmark is historic. Being in an old town or near monuments is not enough on its own.',
  ].join('\n');
}

export function buildStoriesRequest(list: { id: string; name: string; type: string | null; about: string | null }[], s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: STORIES_MAX_TOKENS,
    system: [{ type: 'text', text: storiesSystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify({ hotels: list }) }],
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: storiesSchema(list.map((h) => h.id)) } },
  };
}

/** The model's reply → { [id]: story | '' } for the ids asked; anything else is dropped. */
export function checkStories(raw: any, ids: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || !Array.isArray(raw.hotels)) return out;
  for (const h of raw.hotels) {
    if (!h || typeof h.hotel !== 'string' || !ids.includes(h.hotel) || h.hotel in out || typeof h.historic !== 'boolean') continue;
    const story = typeof h.story === 'string' ? h.story.replace(/\s+/g, ' ').trim() : '';
    if (!h.historic) { out[h.hotel] = ''; continue; }
    // A historic hotel whose phrase fails the check is still historic: a plain phrase stands in.
    out[h.hotel] = story && story.length <= STORY_MAX_CHARS && !/[\d<>{}]/.test(story) ? story : 'Historic or one of a kind';
  }
  return out;
}

// ---- The kept judgments -------------------------------------------------------------
let kept: Record<string, Judged> | null = null;
let keptAt = 0;
export function resetStoriesForTests() { kept = null; keptAt = 0; }

async function loadKept(store: Store | null | undefined, now: number): Promise<Record<string, Judged>> {
  if (kept && now - keptAt <= STORIES_REFRESH_MS) return kept;
  if (!store) { kept = kept || {}; keptAt = now; return kept; }
  try {
    const snap = await store.getResult(STORIES_DOC);
    const doc = snap ? snapshotResult(snap) : null;
    kept = { ...(doc && doc.hotels && typeof doc.hotels === 'object' ? doc.hotels : {}), ...(kept || {}) };
    keptAt = now;
  } catch (e: any) {
    console.warn(`[stories] not loaded: ${e?.message || e}`);
    kept = kept || {};
  }
  return kept || {};
}

async function saveKept(store: Store | null | undefined, all: Record<string, Judged>) {
  if (!store) return;
  const entries = Object.entries(all).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at))).slice(0, STORIES_KEEP);
  try {
    await store.saveResult({ run_id: STORIES_DOC, checked_at: new Date().toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify({ hotels: Object.fromEntries(entries) })) });
  } catch (e: any) {
    console.warn(`[stories] not kept: ${e?.message || e}`);
  }
}

/**
 * Every hotel of `stays` that was ever judged → its story ('' = judged not historic), by name (what the page's
 * categories read). Hotels never judged go in one batched call first (paid calls on, within the caps).
 */
export async function judgeStories(stays: any[], deps: StoriesDeps): Promise<{ stories: Record<string, string>; log: StoriesLog }> {
  const now = deps.now || Date.now;
  const started = now();
  const s = deps.settings;
  let usd = 0;
  const all = await loadKept(deps.store, started);
  const byKey = new Map<string, any>();
  for (const h of stays || []) { const k = storyKey(h); if (k && h.name && !byKey.has(k)) byKey.set(k, h); }
  const fresh = [...byKey.entries()].filter(([k]) => !all[k]).slice(0, STORY_BATCH * STORY_CALLS);
  const reasons: string[] = [];
  const done = () => {
    const stories: Record<string, string> = {};
    for (const [k, h] of byKey) if (all[k]) stories[h.name] = all[k].s;
    const reason = reasons.length ? [...new Set(reasons)].join(',') : undefined;
    return { stories, log: { judged: Object.keys(stories).length, asked: fresh.length, usd: Math.round(usd * 1e6) / 1e6, ms: now() - started, ...(reason ? { reason } : {}) } };
  };
  if (!fresh.length) return done();
  if (!s.searchEnabled || !s.keys.anthropic) { reasons.push('paid_calls_off'); return done(); }
  // The new hotels in up to STORY_CALLS batches side by side (a city's whole pool in one search, a few seconds).
  const batches: [string, any][][] = [];
  for (let i = 0; i < fresh.length; i += STORY_BATCH) batches.push(fresh.slice(i, i + STORY_BATCH));
  const at = new Date(now()).toISOString();
  let got = 0;
  await Promise.all(batches.map(async (batch) => {
    const r = await judgeBatch(batch, deps);
    usd += r.usd;
    if (r.reason) reasons.push(r.reason);
    for (const [k, story] of Object.entries(r.judged)) { all[k] = { n: String(byKey.get(k).name).slice(0, 60), s: story, at }; got += 1; }
  }));
  if (got) await saveKept(deps.store, all);
  return done();
}

/** One call for one batch → { judged: { key: story | '' }, usd, reason? }. Never throws. */
async function judgeBatch(batch: [string, any][], deps: StoriesDeps): Promise<{ judged: Record<string, string>; usd: number; reason?: string }> {
  const s = deps.settings;
  const started = Date.now();
  const list = batch.map(([, h], i) => {
    const t = typeof h.type === 'string' && h.type.trim() && h.type !== 'missing' ? h.type.trim().slice(0, 30) : null;
    const about = aboutText(h.description);
    return { id: `h${i + 1}`, name: String(h.name).slice(0, 90), type: t, about: about ? about.slice(0, STORY_ABOUT_CHARS) : null };
  });
  const req = buildStoriesRequest(list, s);
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  const res = await deps.budget.reserveLlm(llmUsd({ input_tokens: estIn, output_tokens: STORIES_MAX_TOKENS }, s));
  if (!res.ok) return { judged: {}, usd: 0, reason: res.reason || 'budget' };
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, deps.timeoutMs ?? STORIES_TIMEOUT_MS, 'stories');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0);
    if (e instanceof HttpError && e.status !== 0) logAnthropicError('stories', e);
    return { judged: {}, usd: 0, reason: e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error' };
  }
  const u = body.usage;
  const usd = u ? llmUsdCached(u, s) : llmUsd({ input_tokens: estIn, output_tokens: STORIES_MAX_TOKENS }, s);
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  const judged: Record<string, string> = {};
  let reason: string | undefined;
  if (body.stop_reason === 'max_tokens' || !text) reason = 'incomplete_output';
  else {
    let raw: any = null;
    try { raw = JSON.parse(text.text); } catch { reason = 'invalid_json'; }
    const got = checkStories(raw, list.map((h) => h.id));
    list.forEach((h, i) => { if (h.id in got) judged[batch[i][0]] = got[h.id]; });
    if (!Object.keys(got).length) reason = reason || 'empty';
  }
  console.log(llmLogLine('stories', `${batch.length} new`, Date.now() - started, tokensOf(u), usd, reason || 'ok'));
  return { judged, usd, ...(reason ? { reason } : {}) };
}

/** The stories the page shows: each judged hotel's own judgment wins; the layout's guess only for hotels never judged. */
export function mergeStories(layoutStories: Record<string, string> | null | undefined, judged: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, story] of Object.entries(layoutStories || {})) if (!(name in judged) && story) out[name] = story;
  for (const [name, story] of Object.entries(judged)) if (story) out[name] = story;
  return out;
}
