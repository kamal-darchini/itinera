// Roadmap #25: "A feel for the city, on tap". A short About <city> card on the Plan page:
// a few neighbourhoods, the usual weather in the trip's month, first-day ideas and how
// people get around, steered by the traveler's own words. Labelled AI on the page.
//
// GET /api/guide/<run_id>/<city> → { city, name, month, neighbourhoods, weather, first_day, getting_around, checked_at }
// Asked for only when the traveler opens the card (src/ui/app.js).
//
// Same pattern as the layout call (lib/layout.ts) and on-demand hotel details (lib/hotel-details.ts):
//   - template (#58)     a compact JSON schema whose field descriptions carry the meaning; Haiku fills it
//   - kill switch        ITINERA_SEARCH_ENABLED off (or no Anthropic key) → refused, no read and no call
//   - cost guard         reserve the worst case, settle the real usage; the daily/monthly $ caps refuse with 0 calls
//   - cache              per run and city for 30 days, in run_results as `guide_<run>_<city>`: 0 calls on a hit
//   - same open twice    a request already in flight for that run and city is shared
//   - scope              only a city of that run's own brief
// The reply is checked in code: a field with a price, a clock time, a phone number, a
// rating or a URL is dropped (facts we can't vouch for stay out, #57 keeps the meaning in the prompt).

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError, fetchJson } from './http.ts';
import { ANTHROPIC_URL, ANTHROPIC_VERSION } from './intake/haiku.ts';
import { packJson, snapshotResult } from './trip.ts';
import type { Store } from './store/types.ts';

export const GUIDE_TTL_MS = 30 * 24 * 3600 * 1000;
// Live rev 00081: 900 cut the reply off, with thinking sharing the cap. READ-1: no thinking, the note alone is
// ~390–430 tokens (850 at most measured with thinking on), so 1,200 leaves room.
export const GUIDE_MAX_TOKENS = 1200;
export const GUIDE_TIMEOUT_MS = 15_000;
/** How long a request waits for a run that is still finishing (as /api/hotel). */
export const GUIDE_WAIT_MS = 20_000;

export type GuideAnswer = { status: number; body: any };
export type GuideDeps = {
  settings: Settings; budget: Budget; store: Store; fetch: FetchLike; data: { places: any };
  sources?: { sample?: boolean }; now?: () => number; waitMs?: number; timeoutMs?: number;
};

const inFlight = new Map<string, Promise<GuideAnswer>>();
const refuse = (status: number, reason: string): GuideAnswer => ({ status, body: { reason } });
export const guideCacheId = (runId: string, city: string) => `guide_${runId}_${city}`;

/** The template the model fills (#58). No unions, every field required; small on purpose (tests/phase1/city-guide.test.ts). */
export function guideSchema() {
  return {
    type: 'object', additionalProperties: false,
    required: ['neighbourhoods', 'weather_in_month', 'first_day_ideas', 'getting_around'],
    properties: {
      neighbourhoods: {
        type: 'array',
        description: '3 or 4 neighbourhoods of the city worth knowing for this traveler, the most fitting first, read from their words (e.g. "food, not museums" → markets and food streets; a family → calm, easy areas).',
        items: { type: 'object', additionalProperties: false, required: ['name', 'why'], properties: {
          name: { type: 'string', description: 'The neighbourhood\'s usual name.' },
          why: { type: 'string', description: 'Under 90 characters: why this traveler might like it, in plain words.' },
        } },
      },
      weather_in_month: { type: 'string', description: '1 or 2 short sentences on the usual climate of the city in the trip\'s month (general climate only, never a forecast), and what to pack for it.' },
      first_day_ideas: { type: 'array', description: 'Exactly 3 short, easy ideas for a first day (under 80 characters each), fitted to what the traveler said they like.', items: { type: 'string' } },
      getting_around: { type: 'string', description: '1 sentence on how visitors usually get around the city (on foot, metro, tram…), with what to expect (hills, distances).' },
    },
  };
}

export function guideSystemPrompt() {
  return [
    'You write a short, calm "about the city" note for a traveler who has just planned a trip there. You know the city in general terms; you never state facts that can change.',
    'Fit every part to what the traveler said they want (their words are in "words"). If they said nothing about it, give the most generally useful answer.',
    'Never write prices, costs, opening hours, clock times, phone numbers, addresses, ratings, star counts, websites or links. No exclamation marks, no emoji.',
    'Weather is the usual climate for that month only (temperatures in words or rounded °C are fine), never a forecast.',
  ].join('\n');
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "October" from "2027-10-04"; '' when the brief has no start date. */
export function tripMonth(start: any): string {
  const m = typeof start === 'string' ? /^\d{4}-(\d{2})-\d{2}$/.exec(start) : null;
  const i = m ? Number(m[1]) - 1 : -1;
  return i >= 0 && i < 12 ? MONTHS[i] : '';
}

/** The city keys of a run's brief: a 2-city trip's cities, else its destination. */
export function briefCities(brief: any): string[] {
  const multi = Array.isArray(brief?.cities) && brief.cities.length > 1;
  const keys = multi ? brief.cities.map((c: any) => c && c.value) : [brief?.destination?.value];
  return [...new Set(keys.filter((k: any) => typeof k === 'string' && k))] as string[];
}

/** The model's whole input: the city, the month, and the traveler's own words. No prices, no provider data. */
export function guideInput(brief: any, city: string, places: any) {
  const p = places?.cities?.[city] || {};
  const kids = (brief?.travelers?.children || []).length;
  return {
    city: p.name || city,
    country: p.country || null,
    month: tripMonth(brief?.dates?.start),
    words: String(brief?.text || '').slice(0, 600),
    wishes: Array.isArray(brief?.wishes) ? brief.wishes.slice(0, 8) : [],
    travelers: { adults: brief?.travelers?.adults ?? null, children: kids },
  };
}

export function buildGuideRequest(input: any, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: GUIDE_MAX_TOKENS,
    // Cached: the second city of a trip is usually asked for within minutes.
    system: [{ type: 'text', text: guideSystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify(input) }],
    // READ-1: a short note from a template, no thinking (4.0 s instead of 5.3 s on Lisbon and Porto, same kind of note).
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: guideSchema() } },
  };
}

// ---- The code check on the reply (facts we can't vouch for stay out) ----------------------
const URL_RE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|pt|es|fr|it|de|uk|io|co|travel|info)\b/i;
const PRICE_RE = /[$€£¥₹]\s?\d|\d[\d.,]*\s?(?:€|eur|euros?|usd|dollars?|gbp|pounds?|yen)\b/i;
const TIME_RE = /\b\d{1,2}[:.h]\d{2}\b|\b\d{1,2}\s?(?:am|pm|a\.m\.|p\.m\.)/i;
const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/;
const RATING_RE = /\b\d(?:[.,]\d)?\s?\/\s?(?:5|10)\b|\d(?:[.,]\d)?\s?(?:stars?|★)|★/i;
/** True when a text holds something we never show from the model: a price, a time, a phone number, a rating or a URL. */
export function hasUnvouchedFact(text: string): boolean {
  return URL_RE.test(text) || PRICE_RE.test(text) || TIME_RE.test(text) || PHONE_RE.test(text) || RATING_RE.test(text);
}
const clean = (v: any, max: number): string => {
  if (typeof v !== 'string') return '';
  const t = v.replace(/\s+/g, ' ').trim();
  if (!t || t.length > max || hasUnvouchedFact(t)) return '';
  return t;
};

/** Check the model's reply: types, sizes and the fact filter. → the guide, or null when nothing is left. */
export function checkGuide(raw: any): { guide: any | null; dropped: string[] } {
  const dropped: string[] = [];
  if (!raw || typeof raw !== 'object') return { guide: null, dropped: ['all'] };
  const neighbourhoods: { name: string; why: string }[] = [];
  for (const n of Array.isArray(raw.neighbourhoods) ? raw.neighbourhoods : []) {
    const name = clean(n && n.name, 60);
    const why = clean(n && n.why, 140);
    if (name && why && neighbourhoods.length < 4 && !neighbourhoods.some((x) => x.name === name)) neighbourhoods.push({ name, why });
    else dropped.push('neighbourhood');
  }
  const first_day: string[] = [];
  for (const x of Array.isArray(raw.first_day_ideas) ? raw.first_day_ideas : []) {
    const t = clean(x, 120);
    if (t && first_day.length < 3) first_day.push(t); else dropped.push('first_day_idea');
  }
  const weather = clean(raw.weather_in_month, 300);
  if (!weather) dropped.push('weather_in_month');
  const getting_around = clean(raw.getting_around, 220);
  if (!getting_around) dropped.push('getting_around');
  if (!neighbourhoods.length && !first_day.length && !weather && !getting_around) return { guide: null, dropped };
  return { guide: { neighbourhoods, weather, first_day, getting_around }, dropped };
}

/** GET /api/guide/<run_id>/<city> as a plain function (the route only reads the path). Never throws. */
export async function cityGuide(runId: string, city: string, deps: GuideDeps): Promise<GuideAnswer> {
  const now = deps.now || Date.now;
  const s = deps.settings;
  if (typeof runId !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(runId)) return refuse(400, 'bad_run');
  if (typeof city !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(city)) return refuse(400, 'bad_city');
  // Kill switch first: no read, no paid call.
  if (!s.searchEnabled || deps.sources?.sample) return refuse(503, 'kill_switch');
  if (!s.keys.anthropic) return refuse(503, 'no_source');

  // A hit: 0 calls.
  const cacheId = guideCacheId(runId, city);
  try {
    const snap = await deps.store.getResult(cacheId);
    const age = snap ? now() - Date.parse(snap.checked_at) : NaN;
    if (snap && Number.isFinite(age) && age >= 0 && age < GUIDE_TTL_MS) {
      const cached = snapshotResult(snap);
      if (cached && cached.city === city) return { status: 200, body: { ...cached, cached: true } };
    }
  } catch (e: any) {
    console.warn(`guide ${cacheId} cache read failed: ${e?.message || e}`);
  }

  const flightKey = `${runId}|${city}`;
  const pending = inFlight.get(flightKey);
  if (pending) return pending;
  const work = (async (): Promise<GuideAnswer> => {
    let run;
    try { run = await deps.store.getRun(runId); } catch { return refuse(502, 'store'); }
    const waitUntil = Date.now() + (deps.waitMs ?? GUIDE_WAIT_MS);
    while (run && run.status === 'running' && Date.now() < waitUntil) {
      await new Promise((r) => setTimeout(r, 750));
      try { run = await deps.store.getRun(runId); } catch { return refuse(502, 'store'); }
    }
    if (!run || run.status !== 'done' || run.sample || !run.brief) return refuse(404, 'missing');
    // Only a city of this run's own trip.
    if (!briefCities(run.brief).includes(city) || !deps.data?.places?.cities?.[city]) return refuse(404, 'missing');

    const input = guideInput(run.brief, city, deps.data.places);
    const req = buildGuideRequest(input, s);
    const estIn = Math.ceil(JSON.stringify(req).length / 3); // ~3 characters per token
    const worst = llmUsd({ input_tokens: estIn, output_tokens: GUIDE_MAX_TOKENS }, s);
    const res = await deps.budget.reserveLlm(worst);
    if (!res.ok) return refuse(res.reason === 'kill_switch' ? 503 : 429, res.reason === 'kill_switch' ? 'kill_switch' : 'llm_cap');
    const started = now();
    let usd = 0;
    const step = async (status: 'done' | 'failed', note?: string) => {
      try { await deps.store.addStep(runId, { step: 'city_guide', status, ms: now() - started, source: 'Claude', calls: 1, usd: Math.round(usd * 1e6) / 1e6, details: { city }, at: new Date(now()).toISOString(), ...(note ? { note } : {}) }); } catch { /* best effort */ }
    };
    let body: any;
    try {
      body = await fetchJson(deps.fetch, ANTHROPIC_URL, {
        method: 'POST',
        headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify(req),
      }, deps.timeoutMs ?? GUIDE_TIMEOUT_MS);
    } catch (e: any) {
      await deps.budget.settleLlm(res.reserved!, 0); // a failed request isn't billed
      const why = e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
      if (e instanceof HttpError) console.warn(`[guide] Anthropic HTTP ${e.status}${e.detail ? `: ${e.detail.type || ''} ${e.detail.message || ''}` : ''}`.trim());
      console.log(llmLogLine('guide', city, now() - started, undefined, 0, why));
      await step('failed', why);
      return refuse(502, 'llm');
    }
    usd = body.usage ? llmUsdCached(body.usage, s) : worst;
    await deps.budget.settleLlm(res.reserved!, usd);
    const text = (body.content || []).find((b: any) => b.type === 'text');
    let raw: any = null;
    if (body.stop_reason !== 'max_tokens' && text) { try { raw = JSON.parse(text.text); } catch { raw = null; } }
    const { guide, dropped } = checkGuide(raw);
    // One timing line per guide (READ-1): ms, tokens, usd, ok or why not.
    console.log(llmLogLine('guide', city, now() - started, tokensOf(body.usage), usd, guide ? 'ok' : raw ? 'empty_after_check' : body.stop_reason === 'max_tokens' ? 'cut_off' : 'invalid_output'));
    if (!guide) {
      const why = raw ? 'empty_after_check' : body.stop_reason === 'max_tokens' ? 'cut_off' : 'invalid_output';
      console.warn(`[guide] ${city}: ${why} (stop_reason ${body.stop_reason || 'none'})`);
      await step('failed', why);
      return refuse(502, 'llm');
    }
    const checkedAt = new Date(now()).toISOString();
    const answer = { city, name: input.city, month: input.month, ...guide, checked_at: checkedAt };
    await step('done', dropped.length ? `dropped: ${dropped.join(', ')}` : undefined);
    try {
      await deps.store.saveResult({ run_id: cacheId, checked_at: checkedAt, sample: false, relaxations: [], json: packJson(JSON.stringify(answer)) });
    } catch (e: any) {
      console.warn(`guide ${cacheId} not cached: ${e?.message || e}`);
    }
    return { status: 200, body: answer };
  })();
  inFlight.set(flightKey, work);
  try { return await work; } finally { inFlight.delete(flightKey); }
}
