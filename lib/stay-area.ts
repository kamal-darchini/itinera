// HOTEL-1 (Kamal: "'suburbs of Barcelona' ignored (anchor to centre)"): where the traveler wants to stay, read by
// Claude when it is not one of the city's areas in places.json: a landmark ("near Sagrada Família"), a kind of place
// ("near the beach") or a ring ("the suburbs", "outside the centre").
//
//   resolveStayArea(words, cityKey, deps) → { area: the checked area pref | null, usd, reason? }
//
// Same pattern as the other Claude calls (decision #58): a template whose field descriptions carry the meaning
// (how far "near" is for these words, how wide "the suburbs" are), the cost guard (reserve, settle), thinking off,
// no retry. Code checks the answer (src/curation/prefs.js checkStayArea: types and ranges only, the radius
// 0.5–30 km; whether the place belongs to the city is the AI's call). The hotel search then asks LiteAPI for hotels within that radius of that point
// (its own latitude/longitude/radius), drops the core when asked, and measures walks and rides to that point.
// Asked once per city and words per server instance (kept in memory); the reading and the chat both use it.

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { checkStayArea, cityAreas } from '../src/curation/prefs.js';

export const AREA_MAX_TOKENS = 300;
export const AREA_TIMEOUT_MS = 8_000;
export type AreaDeps = { settings: Settings; budget: Budget; fetch: FetchLike; places: any };

export function areaSchema() {
  return {
    type: 'object', additionalProperties: false, required: ['found', 'name', 'lat', 'lng', 'radius_km', 'avoid_core_km'],
    properties: {
      found: { type: 'boolean', description: 'true when their words name a real place or kind of place in or around this city where hotels can be: a neighbourhood, a landmark, the beach, the suburbs. false when it is not in or around this city (another town) or you cannot place it.' },
      name: { type: 'string', description: 'A short plain name for where they will stay, e.g. "Sagrada Família", "Barceloneta beach", "Suburbs of Barcelona". "" when not found.' },
      lat: { type: 'number', description: 'The centre of that place, decimal degrees, 4 decimals. For a ring around the city (the suburbs, outside the centre) the city centre.' },
      lng: { type: 'number' },
      radius_km: { type: 'number', description: 'How far from that point a hotel still fits their words: near a landmark ≈ 1–1.5, by the beach ≈ 1, a neighbourhood ≈ 1.5–2, the suburbs ≈ 12–15. 0.5 to 30.' },
      avoid_core_km: { type: 'number', description: 'For a ring around the city: how far from the centre to stay away (the suburbs ≈ 4, "not in the centre" ≈ 2). 0 otherwise.' },
    },
  };
}

export function buildAreaRequest(words: string, city: any, areas: string[], s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: AREA_MAX_TOKENS,
    system: [{ type: 'text', text: 'You place where a traveler wants to stay in a city, for a hotel search: a point and how far around it hotels fit their words. Only real places; code checks the point is in the city.', cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify({ city: city.name, country: city.country || null, centre: { name: city.anchor || city.name, lat: city.anchor_lat, lng: city.anchor_lng }, known_areas: areas.slice(0, 8), their_words: String(words).slice(0, 80) }) }],
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: areaSchema() } },
  };
}

/** MEM-1: the stay areas read in this process, at most SEEN_MAX (each is a few hundred bytes). */
const SEEN_MAX = 500;
const seen = new Map<string, any>();
export function resetAreasForTests() { seen.clear(); }

export async function resolveStayArea(words: string, cityKey: string, deps: AreaDeps): Promise<{ area: any | null; usd: number; reason?: string }> {
  const city = deps.places && deps.places.cities && deps.places.cities[cityKey];
  const w = String(words || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!city || !w) return { area: null, usd: 0, reason: 'no_city' };
  const key = `${cityKey}|${w.toLowerCase()}`;
  if (seen.has(key)) { const a = seen.get(key); return { area: a ? { ...a, said: w.slice(0, 40) } : null, usd: 0, reason: a ? undefined : 'not_found' }; }
  const s = deps.settings;
  if (!s.searchEnabled || !s.keys.anthropic) return { area: null, usd: 0, reason: 'paid_calls_off' };
  const started = Date.now();
  const req = buildAreaRequest(w, city, cityAreas(deps.places, cityKey).map((a: any) => a.name), s);
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  const res = await deps.budget.reserveLlm(llmUsd({ input_tokens: estIn, output_tokens: AREA_MAX_TOKENS }, s));
  if (!res.ok) return { area: null, usd: 0, reason: res.reason || 'budget' };
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, { method: 'POST', headers: { 'x-api-key': s.keys.anthropic, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' }, body: JSON.stringify(req) }, AREA_TIMEOUT_MS, 'stay_area');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0);
    if (e instanceof HttpError && e.status !== 0) logAnthropicError('stay_area', e);
    return { area: null, usd: 0, reason: e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error' };
  }
  const u = body.usage;
  const usd = u ? llmUsdCached(u, s) : llmUsd({ input_tokens: estIn, output_tokens: AREA_MAX_TOKENS }, s);
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  let raw: any = null;
  try { raw = text ? JSON.parse(text.text) : null; } catch { raw = null; }
  const area = raw && raw.found === true ? checkStayArea({ ...raw, said: w, source: 'claude' }, deps.places, cityKey) : null;
  seen.set(key, area);
  if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value!); // MEM-1: bounded (oldest out first)
  console.log(llmLogLine('stay_area', cityKey, Date.now() - started, tokensOf(u), usd, area ? 'ok' : raw ? 'not_found' : 'invalid_output'));
  return { area, usd: Math.round(usd * 1e6) / 1e6, ...(area ? {} : { reason: raw ? 'not_found' : 'invalid_output' }) };
}

/** The words of a reading's where-to-stay that the city's own list didn't match (null when there are none). */
export function unmatchedStayWords(brief: any, reading: any): string | null {
  if (!brief || !brief.destination || !brief.destination.value || (brief.prefs && brief.prefs.area)) return null;
  const p = reading && reading.prefs;
  const prefWords = p && typeof p.area === 'string' && p.area.trim() ? (typeof p.area_said === 'string' && p.area_said.trim() ? p.area_said : p.area) : null;
  if (prefWords) return String(prefWords).trim();
  return brief.anchor && brief.anchor.mark === 'inferred' && typeof brief.anchor.said === 'string' && brief.anchor.said.trim() ? brief.anchor.said.trim() : null;
}

/** The brief with the area read (prefs.area, the anchor named after it), its "measured to the centre" notes gone. */
export function withStayArea(brief: any, area: any) {
  const b = { ...brief, prefs: { ...(brief.prefs || {}), area }, anchor: { value: area.name, mark: 'inferred', said: area.said } };
  b.notes = (brief.notes || []).filter((n: string) => !/^(We measure distances to|Distances are measured to)/.test(n));
  return b;
}
