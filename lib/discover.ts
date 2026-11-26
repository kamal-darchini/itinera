// Discover, phase 1 (docs/specs/discover.md, decision #109): "where should I go?".
//
//   discover(q, deps) → { cards, dropped, usd, calls } | { error }
//
// The traveler describes a feeling ("somewhere warm with forests, quiet, 5 nights in March"). The chat's
// model reads it (#57) into q: their words, the month or dates, length, party, where from, and the drive
// from the airport they are comfortable with (Kamal 2026-11-23: asked, never a fixed 3 h). Then:
//   - suggest   Claude Haiku fills a template with places (#58): towns, islands, parks and lodge areas,
//               not only big cities; why it fits and the best time, in words. No numbers of ours.
//   - check     each place is learned through learnCities (real coordinates, IATA, time zone: checkCity),
//               its airport's drive must fit the traveler's limit, its country must be the one suggested.
//               A place that fails is dropped without comment; if fewer than asked pass, Haiku is asked
//               once for replacements. At most 5 new places learned per discovery.
//   - numbers   code fills every one: the transfer (straight km × 1.3 road factor ÷ 60 km/h, to ½ h), one
//               cached Aviasales month fare per place (economy, per adult × party, labelled "about … cached";
//               none → "Fare on search"; a child in the party → "Fare on search" with no call), door to door
//               from that fare's duration and stops (no fare: a distance estimate, labelled as one).
// Cost: 1–2 Haiku calls + the new places + free cached-fare calls, through the cost guard (a refusal makes
// no call). Never a paid search: the trip is searched only after the traveler picks one and says yes.

import { randomUUID } from 'node:crypto';
import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { learnCities, knownCity, km, type Learned } from './places-learned.ts';
import type { Store } from './store/types.ts';
import type { MonthFareSource } from './providers/travelpayouts.ts';
import { fmtMoney } from '../src/curation/time.js';

export const DISCOVER_PER_ROUND = 3;
export const DISCOVER_MORE_MAX = 2;
/** The board's version limit (src/ui/versions.js VERSIONS_MAX). */
export const DISCOVER_SHOWN_MAX = 4;
export const DISCOVER_MAX_NEW = 5;
export const DISCOVER_MAX_TOKENS = 1400;
export const DISCOVER_TIMEOUT_MS = 15_000;
/** Defaults only (#57): a road is longer than the straight line, and an average drive is 60 km/h. */
export const ROAD_FACTOR = 1.3;
export const ROAD_KMH = 60;
/** No fare: flying time from the distance, plus the airport time either end (a labelled estimate). */
export const AIR_KMH = 800;
export const AIR_EXTRA_H = 1;
export const DISCOVER_KINDS = ['town', 'island', 'park', 'lodge_area', 'coast', 'city'] as const;
const KIND_WORDS: Record<string, string> = { town: 'Town', island: 'Island', park: 'Park', lodge_area: 'Lodge area', coast: 'Coast', city: 'City' };

export type DiscoverQuery = {
  words: string; from: string; fromSaid: boolean; month: string; start: string; end: string; nights: number;
  adults: number; children: number[]; driveLimitH: number | null; driveSaid: string; n: number; exclude: string[]; today: string;
  /** PROFILE-1: their saved profile (≤ 400 characters), facts their words override. */
  profile?: string;
};
export type Idea = { name: string; area: string; country: string; kind: string; why: string; best_time: string; month: string };
export type Card = {
  id: string; key: string; name: string; area: string; country: string; country_name: string; kind: string; kind_word: string;
  why: string; best_time: string; month: string; airport: string; transfer_min: number; getting_there: string;
  door: string; door_estimate: boolean; flights: string; fare_party?: number; fare_pp?: number; stay: string;
};
export type DiscoverDeps = { settings: Settings; budget: Budget; fetch: FetchLike; store?: Store | null; data: { places: any; airports: any }; nearby?: MonthFareSource | null; now?: number };
export type DiscoverOut = { cards: Card[]; from: { key: string; name: string; airport: string }; dropped: number; usd: number; haiku: number; fare_calls: number; learned: Learned | null } | { error: string };

// ---- The template (#58): what Haiku fills ---------------------------------------------------------
export function discoverSchema() {
  return {
    type: 'object', additionalProperties: false, required: ['places'],
    properties: {
      places: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['name', 'area', 'country', 'kind', 'why', 'best_time', 'month'],
          properties: {
            name: { type: 'string', description: 'The town, village or small city to stay in (the base), its usual English name, e.g. "Funchal". Never a region, park, island or country by itself: for a park or an island, the town people stay in, or, when they want resorts or a beach stay, the resort area itself, e.g. "Palm Beach" (area "Aruba") or "Wailea" (area "Maui").' },
            area: { type: 'string', description: 'The island, park, coast or region it is the base for, e.g. "Madeira" or "Olympic National Park". "" when the town is the place.' },
            country: { type: 'string', description: 'ISO 3166-1 alpha-2 country code of the base town, e.g. "PT".' },
            kind: { type: 'string', enum: [...DISCOVER_KINDS], description: 'What the place mainly is for this traveler.' },
            why: { type: 'string', description: 'Why it fits, in at most 2 short lines, echoing the traveler\'s own words. No prices, flight times, durations or distances: those come from our data.' },
            best_time: { type: 'string', description: 'The best months to go and the usual weather then, in a few words, e.g. "Mar–May, mild and green, about 22 °C".' },
            month: { type: 'string', description: 'YYYY-MM: the month you suggest for this trip, inside the month or window they gave (their month when they gave one).' },
          },
        },
      },
    },
  };
}

export function discoverSystemPrompt(): string {
  return [
    'You suggest travel destinations for a trip planner, from what a traveler describes (a feeling, a landscape, a pace).',
    '- Suggest exactly the number of places asked, each a real place that fits their words. Mix the kinds: towns, islands, parks and lodge areas, coasts; not only big cities. At most one capital or very large city.',
    '- When their words are about resorts, all-inclusive stays or lying on a beach, most of the places are resort areas and resort islands (Palm Beach in Aruba, Bávaro in Punta Cana, Wailea on Maui), not towns to sightsee in.',
    '- Each base town must be within the traveler\'s drive limit of a commercial airport (drive_limit_h hours by road; when it is -1, about 2 h).',
    '- Never suggest a place in exclude, nor their home city.',
    '- Your words carry no prices, flight times, durations or distances: our code adds them from real data.',
  ].join('\n');
}

export function buildDiscoverRequest(q: DiscoverQuery, s: Settings) {
  const ask = {
    words: q.words.slice(0, 600), from: q.from, month: q.month, start: q.start, end: q.end, nights: q.nights,
    travelers: { adults: q.adults, children_ages: q.children }, drive_limit_h: q.driveLimitH ?? -1, drive_said: q.driveSaid.slice(0, 120),
    today: q.today, n: q.n, exclude: q.exclude.slice(0, 12),
    ...(q.profile ? { saved_profile: q.profile.slice(0, 400) } : {}),
  };
  return {
    model: s.llm.model,
    max_tokens: DISCOVER_MAX_TOKENS,
    system: [{ type: 'text', text: discoverSystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `Discover: ${JSON.stringify(ask)}` }],
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: discoverSchema() } },
  };
}

// ---- Code checks on the model's words --------------------------------------------------------------
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** AC4: no money in the AI's words. A money mention is cut out (the card's $ comes from a cached fare only). */
export function noMoney(text: string): string {
  return text
    .replace(/(?:US\s?)?[$€£¥]\s?\d[\d,.]*\s?(?:k|K|m|M)?(?:\s?(?:USD|EUR|GBP))?/g, '')
    .replace(/\b\d[\d,.]*\s?(?:USD|EUR|GBP|dollars?|euros?|pounds?)\b/gi, '')
    .replace(/\s+([,.;:])/g, '$1').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}
/**
 * The why carries no duration or distance of the AI's (live: "about 2 hours from Liberia airport"): a clause with
 * one is cut; the card's travel lines are code's. (The best time keeps its temperature, labelled as our read.)
 */
export function noFigures(text: string): string {
  const FIG = /\b\d+(?:[.,]\d+)?\s?(?:-|–|to)?\s?\d*\s?(?:hours?|hrs?|h|minutes?|mins?|km|kilomet(?:er|re)s?|miles?|mi)\b/i;
  if (!FIG.test(text)) return text;
  const parts = text.split(/(?<=[,;.])\s+|\s+(?=(?:and|with|just|only)\s)/i).filter((p) => !FIG.test(p));
  const out = parts.join(' ').replace(/\s+([,;.])/g, '$1').replace(/[,;]\s*$/, '').trim();
  return out && !/[.!?]$/.test(out) ? `${out}.` : out;
}
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** A month in the past is the next one (the trip is ahead). */
export function notPast(ym: string, today: string): string {
  if (!MONTH_RE.test(ym)) return '';
  let m = ym;
  while (m < today.slice(0, 7)) m = `${Number(m.slice(0, 4)) + 1}${m.slice(4)}`;
  return m;
}
export function cleanIdea(raw: any): Idea | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = clip(raw.name, 60);
  if (!name || !/[a-z]/i.test(name)) return null;
  const country = typeof raw.country === 'string' && /^[A-Z]{2}$/.test(raw.country) ? raw.country : '';
  if (!country) return null;
  const kind = (DISCOVER_KINDS as readonly string[]).includes(raw.kind) ? raw.kind : 'town';
  const why = noFigures(noMoney(clip(raw.why, 220)));
  if (!why) return null;
  return { name, area: clip(raw.area, 60), country, kind, why, best_time: noMoney(clip(raw.best_time, 80)), month: typeof raw.month === 'string' && MONTH_RE.test(raw.month) ? raw.month : '' };
}

// ---- Numbers, all from code -------------------------------------------------------------------------
const halfHours = (h: number) => Math.max(0.5, Math.round(h * 2) / 2);
export function hoursText(h: number): string {
  const r = halfHours(h);
  const whole = Math.floor(r);
  if (!whole) return '30 min';
  return r > whole ? `${whole} h 30 min` : `${whole} h`;
}
/** The airport to the base town by road: straight km × ROAD_FACTOR ÷ ROAD_KMH (hours, unrounded). */
export function driveHours(city: any, airport: any): number {
  if (!city || !airport) return Infinity;
  return (km(airport.lat, airport.lng, city.anchor_lat, city.anchor_lng) * ROAD_FACTOR) / ROAD_KMH;
}
export const countryName = (cc: string) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) || cc; } catch { return cc; } };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const stopsWord = (n: number) => (n === 0 ? 'nonstop' : plural(n, 'stop'));
const ymd = (s: unknown) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '');
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** The cached fare that fits the trip best (its length, then near its start), cheapest first. null when none. */
export function pickFare(items: any[], q: { nights: number; start: string; month: string }): { pp: number; stops: number; out_min: number | null } | null {
  const ok = (items || []).filter((it) => it && typeof it.price === 'number' && Number.isFinite(it.price) && it.price > 0 && ymd(it.departure_at) && ymd(it.return_at));
  const nightsOf = (it: any) => dayDiff(ymd(it.departure_at), ymd(it.return_at));
  let pool = ok.filter((it) => !q.month || ymd(it.departure_at).slice(0, 7) === q.month);
  if (q.nights > 0) { const exact = pool.filter((it) => nightsOf(it) === q.nights); pool = exact.length ? exact : pool.filter((it) => Math.abs(nightsOf(it) - q.nights) <= 2); }
  if (q.start) { const near = pool.filter((it) => Math.abs(dayDiff(q.start, ymd(it.departure_at))) <= 3); if (near.length) pool = near; }
  if (!pool.length) return null;
  const best = pool.reduce((a, b) => (b.price < a.price ? b : a));
  const stops = Math.max(...[best.transfers, best.return_transfers].filter((x) => Number.isInteger(x)), 0);
  return { pp: best.price, stops, out_min: Number.isFinite(best.duration_to) ? best.duration_to : null };
}

export function stayText(kind: string): string {
  return kind === 'park' || kind === 'lodge_area' ? 'Lodges and cabins on search' : 'Hotels on search';
}

// ---- The Haiku call ---------------------------------------------------------------------------------
async function suggest(q: DiscoverQuery, deps: DiscoverDeps): Promise<{ ideas: Idea[]; usd: number; called: boolean; reason?: string }> {
  const s = deps.settings;
  const req = buildDiscoverRequest(q, s);
  const worst = llmUsd({ input_tokens: Math.ceil(JSON.stringify(req).length / 3), output_tokens: DISCOVER_MAX_TOKENS }, s);
  const res = await deps.budget.reserveLlm(worst);
  if (!res.ok) return { ideas: [], usd: 0, called: false, reason: res.reason || 'llm_cap' };
  const started = Date.now();
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, DISCOVER_TIMEOUT_MS, 'discover');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0);
    logAnthropicError('discover', e);
    const reason = e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
    console.log(llmLogLine('discover', `n${q.n}`, Date.now() - started, undefined, 0, reason));
    return { ideas: [], usd: 0, called: true, reason };
  }
  const usd = body.usage ? llmUsdCached(body.usage, s) : worst;
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  let raw: any = null;
  if (body.stop_reason !== 'max_tokens' && text) { try { raw = JSON.parse(text.text); } catch { raw = null; } }
  const ideas = (Array.isArray(raw?.places) ? raw.places : []).map(cleanIdea).filter(Boolean) as Idea[];
  console.log(llmLogLine('discover', `n${q.n}`, Date.now() - started, tokensOf(body.usage), usd, ideas.length ? `ok_${ideas.length}` : 'invalid_output'));
  return { ideas, usd, called: true };
}

const low = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** One discovery round. Never throws; { error } when it can't start (the chat says it plainly). */
export async function discover(q: DiscoverQuery, deps: DiscoverDeps): Promise<DiscoverOut> {
  const s = deps.settings;
  if (!s.searchEnabled) return { error: 'paused' };
  if (!s.keys.anthropic) return { error: 'unavailable' };
  let usd = 0;
  let haiku = 0;
  let fareCalls = 0;
  const learned: Learned = { cities: {}, airports: {} };
  const take = (l: Learned) => { Object.assign(learned.cities, l.cities); Object.assign(learned.airports, l.airports); if (l.entry) learned.entry = { ...(learned.entry || {}), ...l.entry }; };
  let newLeft = DISCOVER_MAX_NEW;
  const learnDeps = () => ({ settings: s, budget: deps.budget, fetch: deps.fetch, store: deps.store, data: deps.data, maxNew: newLeft });
  // Home: a city we know, or learned now (it counts toward the new places).
  let fromKey = knownCity(deps.data.places, q.from);
  if (!fromKey && q.from) {
    const l = await learnCities([q.from], learnDeps());
    usd += l.usd; take(l.added); newLeft -= Object.keys(l.added.cities).length;
    fromKey = l.keys[low(q.from)] || null;
  }
  const home = fromKey ? deps.data.places.cities[fromKey] : null;
  if (!home) return { error: 'no_home' };
  const homeAirport = deps.data.airports[home.airport];
  const homeCode = home.search_code || home.airport;

  const cards: Card[] = [];
  const tried = new Set([...q.exclude.map(low), low(home.name)]);
  const limit = q.driveLimitH && q.driveLimitH > 0 ? q.driveLimitH : Infinity;
  let dropped = 0;
  for (let round = 0; round < 2 && cards.length < q.n; round++) {
    const want = q.n - cards.length;
    // The first round asks for one spare (a place that fails the check rarely needs a second call); the lookups
    // and the fares run side by side (live: one by one took ~20 s, past the chat's time limit).
    const r = await suggest({ ...q, n: round === 0 ? want + 1 : want, exclude: [...q.exclude, ...[...tried].filter((x) => x !== low(home.name))] }, deps);
    usd += r.usd;
    if (r.called) haiku++;
    if (!r.called && !cards.length) return { error: r.reason || 'llm_cap' };
    if (!r.called) break;
    const fresh = r.ideas.filter((i) => { const k = low(i.name); if (tried.has(k)) { dropped++; return false; } tried.add(k); return true; });
    const looked = await Promise.all(fresh.map(async (idea) => {
      let key = knownCity(deps.data.places, idea.name);
      if (key && deps.data.places.cities[key].country !== idea.country) key = null;
      if (!key && newLeft > 0) {
        newLeft -= 1; // every lookup counts toward the cap, a failed one too
        const asked = `${idea.name}, ${countryName(idea.country)}`;
        const l = await learnCities([asked], { ...learnDeps(), maxNew: 1 });
        usd += l.usd; take(l.added);
        key = l.keys[low(asked)] || null;
      }
      return { idea, key };
    }));
    // The checks: a real place in the country suggested, not home, with its airport within their drive.
    const pass: { idea: Idea; key: string; city: any; airport: any }[] = [];
    for (const { idea, key } of looked) {
      const city = key ? deps.data.places.cities[key] : null;
      const airport = city ? deps.data.airports[city.airport] : null;
      if (!city || !airport || city.country !== idea.country || key === fromKey || city.airport === home.airport || driveHours(city, airport) > limit || [...cards, ...pass].some((c) => c.key === key)) { dropped++; continue; }
      if (pass.length < want) pass.push({ idea, key: key!, city, airport });
    }
    cards.push(...await Promise.all(pass.map((p) => cardFor(p.idea, p.key, p.city, p.airport, { q, homeCode, homeAirport, deps, onFare: () => { fareCalls++; } }))));
  }
  return { cards: cards.map((c, i) => ({ ...c, id: `d${randomUUID().slice(0, 6)}${i}` })), from: { key: fromKey!, name: home.name, airport: home.airport }, dropped, usd, haiku, fare_calls: fareCalls, learned: Object.keys(learned.cities).length ? learned : null };
}

/**
 * Live fix (Kamal, rev 00218: "yes, from seattle" started a reading with no place): confirming or changing where
 * they fly from only updates the ideas. Same home: nothing to do (0 calls). Another home: code's travel lines again
 * for the same places (cached fares, no Haiku); the why and best time stay as they were.
 */
export async function rehome(keys: string[], q: DiscoverQuery, deps: DiscoverDeps): Promise<{ from: { key: string; name: string; airport: string }; cards: Partial<Card>[]; learned: Learned | null } | { error: string }> {
  let fromKey = knownCity(deps.data.places, q.from);
  let learned: Learned | null = null;
  if (!fromKey && q.from && deps.settings.searchEnabled && deps.settings.keys.anthropic) {
    const l = await learnCities([q.from], { settings: deps.settings, budget: deps.budget, fetch: deps.fetch, store: deps.store, data: deps.data, maxNew: 1 });
    fromKey = l.keys[low(q.from)] || null;
    if (Object.keys(l.added.cities).length) learned = l.added;
  }
  const home = fromKey ? deps.data.places.cities[fromKey] : null;
  if (!home) return { error: 'no_home' };
  const from = { key: fromKey!, name: home.name, airport: home.airport };
  const cards = await Promise.all(keys.filter((k) => deps.data.places.cities[k] && k !== fromKey).map(async (key) => {
    const city = deps.data.places.cities[key];
    const airport = deps.data.airports[city.airport];
    if (!airport) return null;
    const c = await cardFor({ name: city.name, area: '', country: city.country, kind: 'town', why: '-', best_time: '', month: '' }, key, city, airport, { q, homeCode: home.search_code || home.airport, homeAirport: deps.data.airports[home.airport], deps, onFare: () => {} });
    return { key, getting_there: c.getting_there, door: c.door, door_estimate: c.door_estimate, flights: c.flights, ...(c.fare_party !== undefined ? { fare_party: c.fare_party } : {}) };
  }));
  return { from, cards: cards.filter(Boolean) as Partial<Card>[], learned };
}

async function cardFor(idea: Idea, key: string, city: any, airport: any, o: { q: DiscoverQuery; homeCode: string; homeAirport: any; deps: DiscoverDeps; onFare: () => void }): Promise<Card> {
  const { q, deps } = o;
  const driveH = driveHours(city, airport);
  const transferMin = Math.round(halfHours(driveH) * 60);
  const month = q.start ? q.start.slice(0, 7) : MONTH_RE.test(q.month) ? q.month : notPast(idea.month, q.today);
  const backMonth = q.end ? q.end.slice(0, 7) : month;
  const adults = q.adults > 0 ? q.adults : 0;
  let fare: ReturnType<typeof pickFare> = null;
  // AC5: a child in the party: cached fares are per adult, so no call and "Fare on search".
  const thisMonth = q.today.slice(0, 7);
  if (!q.children.length && deps.nearby && MONTH_RE.test(month) && month >= thisMonth) {
    o.onFare();
    try {
      const items = await deps.nearby.monthFares({ origin: o.homeCode, destination: city.search_code || city.airport, departMonth: month, returnMonth: backMonth }, { budget: deps.budget, fetch: deps.fetch, timeoutMs: 8000, now: deps.now ?? Date.now(), data: { ...deps.data, offers: null } });
      fare = pickFare(items, { nights: q.nights, start: q.start, month });
    } catch { fare = null; }
  }
  const party = fare ? Math.round(fare.pp * (adults || 1)) : undefined;
  const flights = fare ? (adults > 1 ? `about ${fmtMoney(party!)} for ${adults}, cached` : `about ${fmtMoney(fare.pp)} per person, cached`) : 'Fare on search';
  let door = '';
  let estimate = false;
  if (fare && fare.out_min) door = `about ${hoursText(fare.out_min / 60 + transferMin / 60)}, ${stopsWord(fare.stops)}`;
  else if (o.homeAirport) {
    estimate = true;
    door = `about ${hoursText(km(o.homeAirport.lat, o.homeAirport.lng, airport.lat, airport.lng) / AIR_KMH + AIR_EXTRA_H + transferMin / 60)}, a distance estimate`;
  }
  return {
    id: '', key, name: city.name, area: idea.area && low(idea.area) !== low(city.name) ? idea.area : '', country: city.country, country_name: countryName(city.country),
    kind: idea.kind, kind_word: KIND_WORDS[idea.kind] || 'Town', why: idea.why, best_time: idea.best_time ? `${idea.best_time}, Itinera's read` : '', month,
    airport: city.airport, transfer_min: transferMin, getting_there: `Fly to ${city.airport}, about ${hoursText(transferMin / 60)} by road`,
    door, door_estimate: estimate, flights, ...(fare ? { fare_pp: fare.pp, fare_party: party } : {}), stay: stayText(idea.kind),
  };
}
