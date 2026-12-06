// RESORT-2 (decision 114). Kamal: "AI should understand a search is resort targeted (or ask when in doubt) and then
// realizes the closest airport. For flight search, uses the airport and for hotel API call uses the region. This is the
// sustainable solution." (RESORT-1, decision 113: "I would look for resorts, not cities, so the AI needs to understand it".)
//
// One decision per trip, read by Claude from the traveler's words before any search:
//
//   readStayStyle(words, deps)             → { style: the checked decision | null, usd, reason? }
//   withStayStyle(brief, style, places)    → the brief with the kind of stay, its stay region and its gateway airport;
//                                            or the one question to ask (unsure, or a resort on a 2-place trip)
//
//   intent    resort (a resort trip), city, other (another kind of trip), unsure (asked, never guessed)
//   region    1-4 areas, each a point and a radius: where the HOTELS are searched (brief.prefs.area, spread)
//   gateway   the airport FLIGHTS use (brief.gateway); nothing about the hotels is measured to it but the transfer,
//             which code estimates from coordinates and the page labels as an estimate
//
// On a resort trip it takes the place of three calls: the kind of stay, the stay area (lib/stay-area.ts) and the place
// lookup's airport and areas (lib/places-learned.ts learnPlace). A city trip changes nothing: no region, no gateway.
// The reading's own template is full (its size guards), so it runs beside the reading (no added wait), a template whose
// field descriptions carry the meaning (#57, #58), the cost guard, thinking off, no retry. Code checks: known values,
// words the traveler never wrote are not called theirs (then it is our assumption), areas and gateway are real points in
// reach of each other (at most 150 km). Any failure: no decision, and the trip is read as before.

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { checkStayArea, checkGateway, MORE_AREAS_MAX } from '../src/curation/prefs.js';
import { STYLE_KINDS } from '../src/curation/style.js';
import { finishBrief } from '../src/intake/parse.js';

export const STYLE_MAX_TOKENS = 700;
export const STYLE_TIMEOUT_MS = 8_000;
/** The search radius around a stay area: what the AI says plus this, at least AREA_MIN_KM. */
export const AREA_SLACK_KM = 3;
export const AREA_MIN_KM = 6;
/** The stay region's areas: the main one and up to 3 more. */
export const REGION_AREAS_MAX = 1 + MORE_AREAS_MAX;
export const INTENTS = ['resort', 'city', 'other', 'unsure'];
export type StyleDeps = { settings: Settings; budget: Budget; fetch: FetchLike };
export type Area = { name: string; lat: number; lng: number; radius_km: number };
export type Gateway = { airport: string; city: string; country: string; tz: string; lat: number; lng: number };
export type StayStyle = {
  intent: string; kind: string; strength: 'firm' | 'soft' | 'lean'; said: string; covers?: string[];
  /** The stay region: its usual name and its areas, the main one first (hotels only). */
  region?: string; areas: Area[];
  /** The airport travelers to that region use (flights only). */
  gateway?: Gateway | null;
  /** The place of the trip, and names in their words that are only the wider area it is in ("Bahamas" for Nassau). */
  place?: string; wider?: string[];
  /** The one question to ask: several regions fit, or (unsure) which kind of stay. */
  ask?: string;
};

export function styleSchema() {
  return {
    type: 'object', additionalProperties: false, required: ['intent', 'kind', 'strength', 'said', 'covers', 'place', 'wider', 'ask', 'region', 'areas', 'gateway'],
    properties: {
      intent: { type: 'string', enum: INTENTS, description: 'What the stay is about, their words first, the place second. resort: they want a resort, an all-inclusive, a beach resort, a villa or a lodge; or they say nothing about the stay and the place is a beach-resort destination (the Bahamas, Aruba, Punta Cana, Cancun, the Maldives, Maui). city: a city or town trip, or they ask for an ordinary or city hotel or to stay in town. other: a region people tour or a place with a mix of stays, when they ask for no such stay (Sicily, Tuscany). unsure: their words hint at a beach or resort holiday, but a place in town fits them as well ("a relaxing week by the sea in Nice").' },
      kind: { type: 'string', enum: ['none', ...STYLE_KINDS], description: 'For resort and unsure, the kind: resort; beach_resort (a resort on the beach: "beach resort", "a resort near the beach"); all_inclusive; villa (a villa or a lodge). none for city and other.' },
      strength: { type: 'string', enum: ['firm', 'soft', 'lean'], description: 'firm: they plainly say they want that kind ("resorts in Aruba", "an all-inclusive", "I want a resort"); soft: said with soft wording ("ideally a resort", "maybe all-inclusive"); lean: their words do not say it, you judge it from the place.' },
      said: { type: 'string', description: 'Their own words for the kind of stay, copied exactly, at most 40 characters ("resorts", "all-inclusive"). For lean the place as they wrote it. "" for none.' },
      covers: { type: 'array', items: { type: 'string' }, description: 'Their other wishes that these areas and this kind of stay take into account, copied exactly ("near the beach", "on the water", "on the island"). [] when none. At most 3.' },
      place: { type: 'string', description: 'The place of the trip by its usual English name, the most exact one in their words ("Nassau" when they say Nassau in the Bahamas; "Bahamas" when they say only that; "Aruba"). "" when none is said or there are several stops.' },
      wider: { type: 'array', items: { type: 'string' }, description: 'Names in their words that are only the country, island group, island or region that this stay is in, not another stop, copied exactly ("Bahamas" for a stay in Nassau). [] when none.' },
      ask: { type: 'string', description: 'One short question, only when needed, else "". Needed for unsure ("A beach resort, or a place in town?" in fitting words), and when the place is a sea, a country or an island group with no usual meaning ("the Caribbean": "Which part of the Caribbean: Aruba, Punta Cana or Jamaica?"; "Hawaii": ask). Never when most visitors who say that name stay in one region: take that region and its airport without asking (the Bahamas = Nassau and Paradise Island, NAS; the Maldives = the atolls near Malé, MLE).' },
      region: { type: 'string', description: 'For resort and unsure: the short name of the region the stays are in ("Nassau and Paradise Island", "Palm Beach, Aruba", "Cancun Hotel Zone"). "" otherwise, or when you ask which region.' },
      areas: {
        type: 'array', description: `For resort and unsure: the 1 to ${REGION_AREAS_MAX} real stretches of that region where such stays are, the main one first, e.g. Cable Beach and Paradise Island in Nassau; Palm Beach and Eagle Beach in Aruba; the Hotel Zone in Cancun. Only the part they named, when they named one. Never the airport's own city when the stays are elsewhere. [] otherwise.`,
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
      gateway: {
        type: 'object', additionalProperties: false, required: ['airport', 'city', 'country', 'tz', 'lat', 'lng'],
        description: 'For resort and unsure: the commercial airport closest to those areas that travelers fly into for them (NAS, AUA, CUN, OGG), even when its city is elsewhere. Empty ("" and 0) otherwise.',
        properties: {
          airport: { type: 'string', description: 'Its IATA code.' },
          city: { type: 'string', description: 'What travelers call where it is: "Nassau".' },
          country: { type: 'string', description: 'ISO 3166-1 alpha-2 code of the region\'s country or territory: "BS".' },
          tz: { type: 'string', description: 'Its IANA time zone: "America/Nassau".' },
          lat: { type: 'number' },
          lng: { type: 'number' },
        },
      },
    },
  };
}

export function buildStyleRequest(words: string, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: STYLE_MAX_TOKENS,
    system: [{ type: 'text', text: 'You read, for a trip planner, what kind of stay a traveler\'s trip is about, where the region of such stays is (hotels are searched there) and which airport serves it (flights are searched there). Judge from their words and the place they go to (the destination, never where they start from). Their own words always win over what is usual there. Only real places. The two are separate facts: the region is where they sleep, the airport is only how they get there.', cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `Trip: ${String(words).slice(0, 1000)}` }],
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: styleSchema() } },
  };
}

export const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const plain = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** The model's reply, checked: values we know, the traveler's own words (else it is our assumption). null = nothing usable. */
export function checkStyleReading(raw: any, words: string): StayStyle | null {
  if (!raw || typeof raw !== 'object' || !INTENTS.includes(raw.intent)) return null;
  const inWords = (v: unknown) => typeof v === 'string' && Boolean(norm(v)) && ` ${norm(words)} `.includes(` ${norm(v)} `);
  const ask = plain(raw.ask, 140);
  const about = { place: plain(raw.place, 60), wider: (Array.isArray(raw.wider) ? raw.wider : []).filter(inWords).slice(0, 4).map((w: string) => plain(w, 60)), ...(ask ? { ask } : {}) };
  if (raw.intent === 'city' || raw.intent === 'other') return { intent: raw.intent, kind: 'none', strength: 'lean', said: '', areas: [], ...about };
  if (!STYLE_KINDS.includes(raw.kind) || !['firm', 'soft', 'lean'].includes(raw.strength)) return null;
  const said = plain(raw.said, 40);
  const theirs = Boolean(norm(said)) && norm(words).includes(norm(said));
  const areas = (Array.isArray(raw.areas) ? raw.areas : []).slice(0, REGION_AREAS_MAX)
    .filter((a: any) => a && typeof a === 'object' && typeof a.name === 'string')
    .map((a: any) => ({ name: a.name, lat: a.lat, lng: a.lng, radius_km: a.radius_km }));
  const covers = (Array.isArray(raw.covers) ? raw.covers : []).filter((c: any) => typeof c === 'string' && norm(c) && norm(words).includes(norm(c))).slice(0, 3);
  return {
    intent: raw.intent, kind: raw.kind, covers, strength: raw.strength !== 'lean' && !theirs ? 'lean' : raw.strength, said: theirs ? said : '',
    region: plain(raw.region, 60), areas, gateway: areas.length ? checkGateway(raw.gateway, areas) : null, ...about,
  };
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
  const line = !style ? 'none' : [style.intent, ...(style.kind !== 'none' ? [style.kind, style.strength, `areas=${style.areas.length}`, `gateway=${style.gateway ? style.gateway.airport : '-'}`] : []), ...(style.ask ? ['ask'] : [])].join(' ');
  console.log(llmLogLine('stay_style', line, Date.now() - started, tokensOf(u), usd, raw ? 'ok' : 'invalid_output'));
  return { style, usd: Math.round(usd * 1e6) / 1e6 };
}

/** The stay region as one area pref (the main area, the others beside it), checked against the place; null when none holds. */
export function styleArea(style: StayStyle, places: any, cityKey: string, source = 'claude'): any | null {
  if (!style.areas.length) return null;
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

const dist2 = (c: any, a: Area) => (c.anchor_lat - a.lat) ** 2 + ((c.anchor_lng - a.lng) * Math.cos((a.lat * Math.PI) / 180)) ** 2;
/** The place of a 2-place trip the resort wish is about: the one nearest the stay region's main area (within reach), or ''. */
function resortStop(brief: any, style: StayStyle, places: any): string {
  const near = (brief.cities || []).map((c: any) => ({ key: c.value, area: styleArea(style, places, c.value), c: places.cities[c.value] })).filter((x: any) => x.area);
  near.sort((a: any, b: any) => dist2(a.c, style.areas[0]) - dist2(b.c, style.areas[0]));
  return near.length ? near[0].key : '';
}

/**
 * The brief with the decision: a resort trip gets its kind of stay, its stay region (hotels) and its gateway (flights);
 * unsure and a 2-place trip get the one question (brief.stay_ask, src/intake/parse.js stayQuestion); a city trip nothing.
 */
export function withStayStyle(brief: any, style: StayStyle | null, places: any) {
  const key = brief && brief.destination && brief.destination.value;
  if (!style || !['resort', 'unsure'].includes(style.intent)) return brief;
  // No place yet (it is asked): their wish is kept for the place they name.
  if (!key) return style.intent === 'resort' && style.strength !== 'lean' && brief ? { ...brief, toggles: { ...brief.toggles, stay_style: styleToggle(style) } } : brief;
  if (Array.isArray(brief.cities) && brief.cities.length > 1) {
    // Resort search works for one destination (Kamal): the trip stays as it is, and the wish is never ignored silently.
    if (style.intent !== 'resort' || style.strength === 'lean') return brief;
    const place = resortStop(brief, style, places);
    const one = place ? { toggle: styleToggle(style), area: styleArea(style, places, place), gateway: style.gateway || null } : {};
    return finishBrief({ ...brief, stay_ask: { why: 'two', place, ...one } }, places);
  }
  const named = brief.prefs && brief.prefs.area && !brief.prefs.area.ai;
  const area = named ? null : styleArea(style, places, key);
  if (style.intent === 'unsure') {
    const theirs = styleToggle({ ...style, strength: style.strength === 'lean' ? 'firm' : style.strength });
    return finishBrief({ ...brief, stay_ask: { why: 'unsure', place: key, ...(style.ask ? { text: style.ask } : {}), toggle: theirs, area, gateway: area ? style.gateway || null : null } }, places);
  }
  const b = { ...brief, toggles: { ...brief.toggles, stay_style: styleToggle(style) } };
  if (area) {
    b.prefs = { ...(b.prefs || {}), area };
    b.anchor = { value: area.name, mark: 'inferred', said: null };
    if (style.gateway) b.gateway = style.gateway;
    b.notes = (b.notes || []).filter((n: string) => !/^(We measure distances to|Distances are measured to)/.test(n));
  }
  // The words this reading takes into account are no longer "we can't check": the kind's own, and, with stay areas, the
  // wishes they cover ("near the beach").
  const tokens = (v: string) => norm(v).split(' ').filter((x) => x.length > 3).map((x) => x.replace(/s$/, ''));
  const done = new Set([style.said, ...(area ? [...(style.covers || []), ...(style.wider || []), (places.cities[key] || {}).name || '', area.name, ...(area.more || []).map((m: any) => m.name)] : [])].flatMap(tokens));
  b.wishes = (b.wishes || []).filter((w: string) => !(tokens(w).length && tokens(w).every((x) => done.has(x))));
  // A stay region has no one centre to walk to: the wish is kept as words we can't check, never a filter to the AI's point.
  const wk = b.toggles.walkable;
  if (area && wk && wk.on && wk.mark !== 'set') {
    b.toggles = { ...b.toggles, walkable: { on: false, mark: 'default' } };
    if (wk.said && !tokens(wk.said).every((x) => done.has(x)) && !b.wishes.includes(wk.said)) b.wishes = [...b.wishes, wk.said];
  }
  return b;
}

/** Names in their words that are only the wider area of this trip's stay ("Bahamas" for Nassau): never another stop. */
export function widerNames(style: StayStyle | null): string[] {
  return style ? (style.wider || []).filter((w) => norm(w) && norm(w) !== norm(style.place || '')) : [];
}

/**
 * A resort trip's place, from the decision itself, in the place lookup's shape (lib/places-learned.ts checkCity), so a
 * place we don't have needs no lookup of its own. null when the decision has no checked region and gateway, or asks.
 */
export function placeFromStyle(style: StayStyle | null): any | null {
  if (!style || !style.areas.length || !style.gateway || (style.intent !== 'resort' && style.intent !== 'unsure')) return null;
  if ((style.ask && style.intent === 'resort') || !norm(style.place || '')) return null;
  const g = style.gateway;
  const main = style.areas[0];
  return {
    found: true, ask: '', name: style.place, country: g.country, airport: g.airport, airport_city: g.city, search_code: '', airport_tz: g.tz, airport_lat: g.lat, airport_lng: g.lng,
    center: main.name, center_lat: main.lat, center_lng: main.lng, center_aliases: [], areas: style.areas.map((a) => ({ name: a.name, lat: a.lat, lng: a.lng })), aliases: [], region: '',
  };
}
