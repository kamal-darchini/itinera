// Roadmap "Now" #2: Home's example places from the AI, not hard-coded. When the traveler has no recent trips to
// offer as "where to" chips, Home shows a few places that are good to visit around now, picked by Claude Haiku.
//
// GET /api/home-picks → { month: 'YYYY-MM', places: [{ name, country, why }], cached? }
//
// Never a call per page load: one call per calendar month for everyone (global, nothing personal goes in),
// kept in run_results as `home_picks_<YYYY-MM>` and in memory; a request already in flight is shared.
// Same pattern as lib/city-guide.ts:
//   - template (#58)     a small JSON schema whose field descriptions carry the meaning; Haiku fills it
//   - kill switch        ITINERA_SEARCH_ENABLED off, sample mode or no Anthropic key → { places: [] }, no call
//   - cost guard         reserve the worst case, settle the real usage; at the $ caps → { places: [] }, no call
//   - checked in code    names and country codes only, sizes, no prices, times, ratings or links
// The page keeps a fixed set only for when neither recent trips nor these picks are there (src/ui/app.js).

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { packJson, snapshotResult } from './trip.ts';
import type { Store } from './store/types.ts';
import { hasUnvouchedFact } from './city-guide.ts';

export const PICKS_MAX = 6;
export const PICKS_MAX_TOKENS = 500;
export const PICKS_TIMEOUT_MS = 12_000;
/** After a failed call, this instance doesn't ask again for this long (never a call per page load). */
export const PICKS_RETRY_MS = 3600_000;

export type PicksAnswer = { status: number; body: any };
export type PicksDeps = {
  settings: Settings; budget: Budget; store: Store; fetch: FetchLike;
  sources?: { sample?: boolean }; now?: () => number; timeoutMs?: number;
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** '2026-12' for a time (UTC). */
export const picksMonth = (t: number) => new Date(t).toISOString().slice(0, 7);
export const picksCacheId = (month: string) => `home_picks_${month}`;

const memo = new Map<string, any>(); // month → answer (this instance)
const inFlight = new Map<string, Promise<PicksAnswer>>();
const failedAt = new Map<string, number>(); // month → when the last call failed (this instance)
/** Tests only. */
export function resetHomePicks() { memo.clear(); inFlight.clear(); failedAt.clear(); }

/** The template the model fills (#58). No unions, every field required. */
export function picksSchema() {
  return {
    type: 'object', additionalProperties: false,
    required: ['places'],
    properties: {
      places: {
        type: 'array',
        description: `${PICKS_MAX} places that are especially good to visit in the given month (weather, season, festivals), varied in region and kind (cities, coasts, islands), each one a place travelers fly to and stay in. The best fit for the month first.`,
        items: {
          type: 'object', additionalProperties: false, required: ['name', 'country_code', 'why'],
          properties: {
            name: { type: 'string', description: 'The place as a traveler would type it ("Lisbon", "Kyoto", "Cape Town"), never with the country.' },
            country_code: { type: 'string', description: 'The ISO 3166-1 alpha-2 code of its country, upper case ("PT").' },
            why: { type: 'string', description: 'Under 60 characters: why this month suits it, in plain words.' },
          },
        },
      },
    },
  };
}

export function picksSystemPrompt() {
  return [
    'You suggest a few trip ideas for a travel planner\'s first page. You know places and seasons in general terms; you never state facts that can change.',
    'Pick well-known places with a commercial airport nearby, for travelers from anywhere. No exclamation marks, no emoji, no prices, dates or ratings.',
  ].join('\n');
}

export function buildPicksRequest(month: string, s: Settings) {
  const i = Number(month.slice(5, 7)) - 1;
  return {
    model: s.llm.model,
    max_tokens: PICKS_MAX_TOKENS,
    system: [{ type: 'text', text: picksSystemPrompt() }],
    messages: [{ role: 'user', content: JSON.stringify({ month: MONTHS[i] || '', year: Number(month.slice(0, 4)) }) }],
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: picksSchema() } },
  };
}

/** Check the model's reply: types, sizes, the fact filter, no repeats. → up to PICKS_MAX places. */
export function checkPicks(raw: any): { name: string; country: string; why: string }[] {
  const out: { name: string; country: string; why: string }[] = [];
  for (const p of raw && Array.isArray(raw.places) ? raw.places : []) {
    const name = typeof p?.name === 'string' ? p.name.replace(/\s+/g, ' ').trim() : '';
    const country = typeof p?.country_code === 'string' ? p.country_code.trim().toUpperCase() : '';
    const why = typeof p?.why === 'string' ? p.why.replace(/\s+/g, ' ').trim() : '';
    if (!name || name.length > 40 || /[0-9<>"{}]/.test(name) || hasUnvouchedFact(name)) continue;
    if (!/^[A-Z]{2}$/.test(country)) continue;
    if (out.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({ name, country, why: why && why.length <= 90 && !hasUnvouchedFact(why) ? why : '' });
    if (out.length >= PICKS_MAX) break;
  }
  return out;
}

const none = (month: string, reason: string): PicksAnswer => ({ status: 200, body: { month, places: [], reason } });

/** GET /api/home-picks as a plain function. Never throws. */
export async function homePicks(deps: PicksDeps): Promise<PicksAnswer> {
  const now = deps.now || Date.now;
  const s = deps.settings;
  const month = picksMonth(now());
  const kept = memo.get(month);
  if (kept) return { status: 200, body: { ...kept, cached: true } };
  // Kill switch first: no read, no paid call.
  if (!s.searchEnabled || deps.sources?.sample) return none(month, 'kill_switch');
  if (!s.keys.anthropic) return none(month, 'no_source');

  const cacheId = picksCacheId(month);
  try {
    const snap = await deps.store.getResult(cacheId);
    const cached = snap ? snapshotResult(snap) : null;
    if (cached && cached.month === month && Array.isArray(cached.places) && cached.places.length) {
      memo.set(month, cached);
      return { status: 200, body: { ...cached, cached: true } };
    }
  } catch (e: any) {
    console.warn(`home picks ${cacheId} cache read failed: ${e?.message || e}`);
  }

  const pending = inFlight.get(month);
  if (pending) return pending;
  const failed = failedAt.get(month);
  if (failed !== undefined && now() - failed < PICKS_RETRY_MS) return none(month, 'llm');
  const work = (async (): Promise<PicksAnswer> => {
    const req = buildPicksRequest(month, s);
    const estIn = Math.ceil(JSON.stringify(req).length / 3);
    const worst = llmUsd({ input_tokens: estIn, output_tokens: PICKS_MAX_TOKENS }, s);
    const res = await deps.budget.reserveLlm(worst);
    if (!res.ok) return none(month, res.reason === 'kill_switch' ? 'kill_switch' : 'llm_cap');
    const started = now();
    let body: any;
    try {
      body = await fetchAnthropic(deps.fetch, {
        method: 'POST',
        headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify(req),
      }, deps.timeoutMs ?? PICKS_TIMEOUT_MS, 'home_picks');
    } catch (e: any) {
      await deps.budget.settleLlm(res.reserved!, 0);
      const why = e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
      logAnthropicError('home_picks', e);
      console.log(llmLogLine('home_picks', month, now() - started, undefined, 0, why));
      failedAt.set(month, now());
      return none(month, 'llm');
    }
    const usd = body.usage ? llmUsdCached(body.usage, s) : worst;
    await deps.budget.settleLlm(res.reserved!, usd);
    const text = (body.content || []).find((b: any) => b.type === 'text');
    let raw: any = null;
    if (body.stop_reason !== 'max_tokens' && text) { try { raw = JSON.parse(text.text); } catch { raw = null; } }
    const places = checkPicks(raw);
    console.log(llmLogLine('home_picks', month, now() - started, tokensOf(body.usage), usd, places.length ? 'ok' : raw ? 'empty_after_check' : body.stop_reason === 'max_tokens' ? 'cut_off' : 'invalid_output'));
    if (!places.length) { failedAt.set(month, now()); return none(month, 'llm'); }
    const checkedAt = new Date(now()).toISOString();
    const answer = { month, places, checked_at: checkedAt };
    memo.set(month, answer);
    try {
      await deps.store.saveResult({ run_id: cacheId, checked_at: checkedAt, sample: false, relaxations: [], json: packJson(JSON.stringify(answer)) });
    } catch (e: any) {
      console.warn(`home picks ${cacheId} not cached: ${e?.message || e}`);
    }
    return { status: 200, body: answer };
  })();
  inFlight.set(month, work);
  try { return await work; } finally { inFlight.delete(month); }
}
