// RESORT-1 (Kamal: "Aruba is similar to the Caribbean. I would look for resorts, not cities, so the AI needs to
// understand it"): what kind of stay a trip is about, and whether it is spread over an island or a coast, read by
// Claude from the traveler's words and the place.
//
//   readStayStyle(words, deps)            → { style: the checked reading | null, usd, reason? }
//   withStayStyle(brief, style, places)   → the brief with toggles.stay_style and, when spread, the stay areas
//
// The reading's own template is full (its size guards), so this is the HOTEL-1 pattern: a small separate call with a
// template whose field descriptions carry the meaning (#57, #58), the cost guard, thinking off, no retry. It runs
// beside the reading (no added wait) and asks nothing more once it is in. Code checks: the kind and strength are
// known, words the traveler never wrote are not called theirs (then it is our assumption), the areas are real points
// in reach of the place (src/curation/prefs.js checkStayArea, ≤ 60 km). Any failure: no kind of stay, as before.

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { checkStayArea } from '../src/curation/prefs.js';
import { STYLE_KINDS } from '../src/curation/style.js';

export const STYLE_MAX_TOKENS = 350;
export const STYLE_TIMEOUT_MS = 8_000;
/** The search radius around a stay area: what the AI says plus this, at least AREA_MIN_KM. */
export const AREA_SLACK_KM = 3;
export const AREA_MIN_KM = 6;
export type StyleDeps = { settings: Settings; budget: Budget; fetch: FetchLike };
export type StayStyle = { kind: string; strength: 'firm' | 'soft' | 'lean'; said: string; covers?: string[]; spread: boolean; areas: { name: string; lat: number; lng: number; radius_km: number }[] };

export function styleSchema() {
  return {
    type: 'object', additionalProperties: false, required: ['kind', 'strength', 'said', 'covers', 'spread', 'areas'],
    properties: {
      kind: { type: 'string', enum: ['none', ...STYLE_KINDS, 'city_hotel'], description: 'The kind of stay this trip is about, from their words and the place together. resort; beach_resort (a resort on the beach: "beach resort", "a resort near the beach"); all_inclusive; villa (a villa or a lodge); city_hotel when they ask for an ordinary or city hotel, or to stay in town. When their words say nothing about the stay: resort when almost every visitor to that place stays at its beach resorts (Aruba, Punta Cana, Cancun, the Maldives, Maui); none for a city, a town, a region people tour, or a place with a mix of stays (Lisbon, Rome, Sicily, Tokyo).' },
      strength: { type: 'string', enum: ['firm', 'soft', 'lean'], description: 'firm: they plainly say they want that kind ("resorts in Aruba", "an all-inclusive", "I am looking for resorts"); soft: said with soft wording ("ideally a resort", "maybe all-inclusive"); lean: their words do not say it, you judge it from the place.' },
      said: { type: 'string', description: 'Their own words for the kind of stay, copied exactly, at most 40 characters ("resorts", "all-inclusive"). For lean the place as they wrote it. "" for none.' },
      covers: { type: 'array', items: { type: 'string' }, description: 'Their other wishes that these areas and this kind of stay take into account, copied exactly ("near the beach", "on the water", "on the island"). [] when none. At most 3.' },
      spread: { type: 'boolean', description: 'true when the stays they want are spread along an island, a coast or a region rather than around one town centre. false for a city trip.' },
      areas: {
        type: 'array', description: 'Only when kind is not none or city_hotel: the one or two real stretches of that place where such stays are, the main one first, e.g. Palm Beach and Eagle Beach in Aruba; the Hotel Zone in Cancun. Only the part they named, when they named one. At most 2; [] when spread is false.',
        items: {
          type: 'object', additionalProperties: false, required: ['name', 'lat', 'lng', 'radius_km'],
          properties: {
            name: { type: 'string', description: 'Its usual short name: "Palm Beach".' },
            lat: { type: 'number', description: 'Its middle, decimal degrees, 4 decimals.' },
            lng: { type: 'number' },
            radius_km: { type: 'number', description: 'How far from that point its stays reach: a beach ≈ 2–3, a hotel strip ≈ 6–10. 0.5 to 20.' },
          },
        },
      },
    },
  };
}

export function buildStyleRequest(words: string, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: STYLE_MAX_TOKENS,
    system: [{ type: 'text', text: 'You read, for a trip planner, what kind of stay a traveler\'s trip is about and where on the island or coast such stays are. Judge from their words and the place they go to (the destination, never where they start from). Their own words always win over what is usual there. Only real places.', cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `Trip: ${String(words).slice(0, 1000)}` }],
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: styleSchema() } },
  };
}

const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The model's reply, checked: a kind we know, a strength, the traveler's own words (else it is our assumption). null = none. */
export function checkStyleReading(raw: any, words: string): StayStyle | null {
  if (!raw || typeof raw !== 'object' || !STYLE_KINDS.includes(raw.kind) || !['firm', 'soft', 'lean'].includes(raw.strength)) return null;
  const said = typeof raw.said === 'string' ? raw.said.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  const theirs = Boolean(norm(said)) && norm(words).includes(norm(said));
  const areas = (raw.spread === true && Array.isArray(raw.areas) ? raw.areas : []).slice(0, 2)
    .filter((a: any) => a && typeof a === 'object' && typeof a.name === 'string')
    .map((a: any) => ({ name: a.name, lat: a.lat, lng: a.lng, radius_km: a.radius_km }));
  const covers = (Array.isArray(raw.covers) ? raw.covers : []).filter((c: any) => typeof c === 'string' && norm(c) && norm(words).includes(norm(c))).slice(0, 3);
  return { kind: raw.kind, covers, strength: raw.strength !== 'lean' && !theirs ? 'lean' : raw.strength, said: theirs ? said : '', spread: raw.spread === true, areas };
}

export async function readStayStyle(words: string, deps: StyleDeps): Promise<{ style: StayStyle | null; usd: number; reason?: string }> {
  const s = deps.settings;
  const w = String(words || '').replace(/\s+/g, ' ').trim();
  if (!w) return { style: null, usd: 0, reason: 'no_words' };
  if (!s.searchEnabled || !s.keys.anthropic) return { style: null, usd: 0, reason: 'paid_calls_off' };
  const started = Date.now();
  const req = buildStyleRequest(w, s);
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  const res = await deps.budget.reserveLlm(llmUsd({ input_tokens: estIn, output_tokens: STYLE_MAX_TOKENS }, s));
  if (!res.ok) return { style: null, usd: 0, reason: res.reason || 'budget' };
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, { method: 'POST', headers: { 'x-api-key': s.keys.anthropic, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' }, body: JSON.stringify(req) }, STYLE_TIMEOUT_MS, 'stay_style');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0);
    if (e instanceof HttpError && e.status !== 0) logAnthropicError('stay_style', e);
    return { style: null, usd: 0, reason: e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error' };
  }
  const u = body.usage;
  const usd = u ? llmUsdCached(u, s) : llmUsd({ input_tokens: estIn, output_tokens: STYLE_MAX_TOKENS }, s);
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  let raw: any = null;
  try { raw = text ? JSON.parse(text.text) : null; } catch { raw = null; }
  const style = checkStyleReading(raw, w);
  console.log(llmLogLine('stay_style', style ? `${style.kind} ${style.strength}${style.spread ? ` spread ${style.areas.length}` : ''}` : 'none', Date.now() - started, tokensOf(u), usd, raw ? 'ok' : 'invalid_output'));
  return { style, usd: Math.round(usd * 1e6) / 1e6 };
}

/** The stay areas as one area pref (the main one, the other beside it), checked against the place; null when none holds. */
export function styleArea(style: StayStyle, places: any, cityKey: string, source = 'claude'): any | null {
  if (!style.spread) return null;
  // The AI's points can be a few km off (live: 2.7 km for Palm Beach): the search reaches wide enough around them, and
  // nothing on the page is measured to them.
  const wide = (r: any) => (Number.isFinite(r) && r > 0 ? Math.min(30, Math.max(AREA_MIN_KM, r + AREA_SLACK_KM)) : r);
  const ok = style.areas.map((a) => ({ ...a, radius_km: wide(a.radius_km) })).filter((a) => checkStayArea({ ...a, spread: true, avoid_core_km: 0 }, places, cityKey));
  if (!ok.length) return null;
  return checkStayArea({ ...ok[0], spread: true, avoid_core_km: 0, more: ok.slice(1), said: style.said || (places.cities[cityKey] || {}).name || '', source }, places, cityKey);
}

/** The toggle the search reads: firm = only those, soft = those first, lean = soft and marked as our guess. */
export function styleToggle(style: StayStyle) {
  return {
    on: true, kind: style.kind, strength: style.strength === 'firm' ? 'hard' : 'soft', mark: style.strength === 'lean' ? 'inferred' : 'read', said: style.said,
    ...(style.strength === 'lean' ? { lean: true } : {}),
  };
}

/** The brief with the kind of stay (one destination only); its words are no longer "can't check". An area they named themselves stays. */
export function withStayStyle(brief: any, style: StayStyle | null, places: any) {
  const key = brief && brief.destination && brief.destination.value;
  if (!style || !key || (Array.isArray(brief.cities) && brief.cities.length > 1) || (brief.extra_destinations || []).length) return brief;
  const b = { ...brief, toggles: { ...brief.toggles, stay_style: styleToggle(style) } };
  const named = b.prefs && b.prefs.area && !b.prefs.area.ai;
  const area = named ? null : styleArea(style, places, key);
  if (area) {
    b.prefs = { ...(b.prefs || {}), area };
    b.anchor = { value: area.name, mark: 'inferred', said: null };
    b.notes = (b.notes || []).filter((n: string) => !/^(We measure distances to|Distances are measured to)/.test(n));
  }
  // The words this reading takes into account are no longer "we can't check": the kind's own, and, with stay areas, the
  // wishes they cover ("near the beach").
  const tokens = (v: string) => norm(v).split(' ').filter((x) => x.length > 3).map((x) => x.replace(/s$/, ''));
  const done = new Set([style.said, ...(area ? [...(style.covers || []), (places.cities[key] || {}).name || '', area.name, ...(area.more || []).map((m: any) => m.name)] : [])].flatMap(tokens));
  b.wishes = (b.wishes || []).filter((w: string) => !(tokens(w).length && tokens(w).every((x) => done.has(x))));
  return b;
}
