// AI-composed pages, phase 1 (decision #59, docs/specs/ai-pages.md).
//
// After the plans are built, one Claude Haiku call returns a layout plan:
// which tested blocks to show and in what order, what to highlight, and one
// short line per plan in the traveler's terms. The meaning lives in the
// schema's field descriptions and the short system prompt (#58), not in code.
//
// Same pattern as the intake (lib/intake/haiku.ts): every call goes through
// the cost guard (reserve the worst case, settle to the real usage). No retry.
// Any failure → no layout, and the page keeps its fixed layout.
// src/curation/layout.js checks the reply.
//
// Speed (2026-11-22, loop-log LAYOUT-1): Claude Haiku 5.5 thinks before it answers unless told not to, and on
// this call the thinking was ~85% of the output (2,700–3,200 tokens, first text at ~10–12 s, timeouts at 15 s).
// The layout is a short choice from a fixed menu plus a few short lines, so the call runs without thinking
// (thinking off: ~600 output tokens, 3–5 s). The fixed part (system prompt + the schema the API adds in front of
// it) is cached; hotels are referred to by short ids in the reply, mapped back to names here.

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { LAYOUT_LIBRARY, checkLayout } from '../src/curation/layout.js';
import { fmtDuration, fmtMoney } from '../src/curation/time.js';
import { offerAirline } from '../src/curation/present.js';
import { OPTION_KEYS } from '../src/curation/options.js';
import { ARR_FLIGHT_BASES, ARR_HOTEL_BASES, normStep, normPlan, drawStep, isDefaultDraw, stepSchema, planSchema } from '../src/curation/arrange.js';
import { STEP_CARDS } from '../src/curation/arrange-steps.js';

export const LAYOUT_TIMEOUT_MS = 15000; // non-blocking since Polish 3 (plans are sent first); a reply now takes 3–5 s
// The reply alone, with no thinking: ~550–700 tokens on live replays; the worst case (30 hotel notes, 5 why lines) ≈ 1,600.
// (Before: 3,500, because thinking shared the cap: 1,500 and then 3,000 were cut off.)
export const LAYOUT_MAX_TOKENS = 2000;

const list = (ids: string[], description: string) => ({ type: 'array', description, items: { type: 'string', enum: ids } });

/** The template the model fills. No unions, every field required (schema-size guard: tests/phase1/ai-pages.test.ts). */
export function layoutSchema() {
  return {
    type: 'object', additionalProperties: false,
    required: ['plans_page', 'compare_rows', 'plan_page', 'emphasis', 'alternatives', 'why_lines', 'area_notes', 'closest_note'],
    properties: {
      plans_page: list(LAYOUT_LIBRARY.plans_page, 'Sections of the Plans page, most useful to this traveler first. lead = one line on the best fit for them; compare_table = the side-by-side table; notes = notes about the search; how_we_picked = how the plans were chosen.'),
      compare_rows: list(LAYOUT_LIBRARY.compare_rows, 'Rows of the comparison table, in the order this traveler should read them, leading with what they care about most (a stay-led trip: stay, class, reviews; a trip where the flights matter: flight, bags; a budget trip: total, bags). Rows left out move under "More details". total and prices are always shown.'),
      plan_page: list(LAYOUT_LIBRARY.plan_page, 'Sections of one plan\'s page, most useful first: why (why this plan), journey (day by day), flight_timeline (the flights and connections), stays, breakdown (price breakdown), book.'),
      emphasis: list(LAYOUT_LIBRARY.emphasis, 'Up to 3 things to highlight because this traveler asked about them (walk = walking distance to where they want to be, layover = connection times, class = hotel class, cancel = free cancellation, story = hotels with history or character). Empty if nothing stands out.'),
      // Decision #65: Lowest price is always shown; the model picks the other 2 from the options in the summary.
      alternatives: list(OPTION_KEYS, 'The 2 plans besides cheapest most useful to this traveler, best first, from the plan keys in the summary (e.g. luxury and walkable → more_comfort, best_located; worried about connections → nonstop, fastest; asked for comfort → upgrade). A plan with caveats is fine when it is still the more useful one.'),
      why_lines: {
        type: 'array', description: 'One short line per plan (under 120 characters) saying why it suits this traveler, in their own terms. Use only facts and numbers from the plan summary; never invent a number.',
        items: { type: 'object', additionalProperties: false, required: ['plan', 'line', 'caveat'], properties: {
          plan: { type: 'string', description: 'The plan key from the summary.' },
          line: { type: 'string' },
          caveat: { type: 'string', description: 'For a plan with caveats: one short plain line (under 100 characters) saying what it misses, from its caveats only. "" when it has none.' },
        } },
      },
      // NOPLAN-1 (Kamal: "put it in the AI prompt so it can manage dynamically"): the words above plans none of which passes.
      closest_note: { type: 'string', description: 'Only when "none_pass", "cabin_fallback" or "airport_switch" is in the input, else "": 1 or 2 calm sentences above the plans (under 240 characters). none_pass: these are the best of what was found, they don\'t meet the trip\'s checks (say which, from the plans\' caveats), they are the only options found, and what could help (other dates, another airport). Never say there are no plans. cabin_fallback and airport_switch: as the system prompt says.' },
      // Roadmap #9 (area words), #24 (transfer) and "Stays with a story" share one item per hotel (schema cap, AP5).
      area_notes: {
        type: 'array', description: 'One item per hotel in "hotels" with something to add; leave the others out. No numbers, no prices.',
        items: { type: 'object', additionalProperties: false, required: ['hotel', 'words', 'transfer', 'story'], properties: {
          hotel: { type: 'string', description: 'The hotel\'s id from "hotels" (e.g. "h3").' },
          words: { type: 'string', description: 'Only when shown is true, else "": 2 to 5 plain words on the character of its neighbourhood that matter to this traveler (e.g. "quiet, hilly, viewpoints"), from what you know of the area. No hotel facts.' },
          transfer: { type: 'string', description: 'Only when shown is true, else "": how most visitors get there from the airport they land at in its city (trip.arrive), a few words that follow "most visitors take" (e.g. "the metro or a taxi"). No times.' },
          story: { type: 'string', description: 'Under 50 characters, else "": what makes the stay itself historic or one of a kind, when its "about" or what you know clearly says so: a historic building, a restored old place (a former palace, convent, factory), a landmark, inside a UNESCO site, or a truly unusual stay (e.g. "restored former convent"). "" for an ordinary hotel; never guess.' },
        } },
      },
    },
  };
}

export function layoutSystemPrompt() {
  return [
    'You arrange the results page of a trip planner for one traveler. You choose and order existing blocks; you never write prices or facts that are not in the plan summary.',
    'Read what the traveler said and lead with what they care about most. Examples: "luxury, walkable" → lead with the stay (stay, class, reviews) and emphasize walk; a family, or worries about connections → lead with the flight timeline and the flight row, emphasize layover; a tight budget → lead with total and bags.',
    'Keep the full order when nothing stands out. Write each why line in the traveler\'s words, plainly, with no exclamation marks.',
    'Copy prices, durations and distances exactly as they are written in the input (e.g. "$7,630", "2 h 25 m", "9 min walk"); never compute, round or convert them.',
    'Use the "between" row only when the trip has two cities.',
    // B5 fare truth (#57): the model weighs it; code holds no price threshold.
    'A flight with fare_not_confirmed: the airline has not confirmed that fare, so it may cost more when booked. When choosing the other plans, prefer one whose fares are confirmed over one of about the same total that is not, and never write an unconfirmed fare or its total as firm.',
    'When none_pass is set, no option meets every check: never say there are no plans while options exist. Present the best of them honestly, as the only ones found, and invent nothing.',
    'When airport_switch is set, no flights reached the airport(s) tried on these dates, so at the traveler\'s yes these flights land at flights_to, and the hotels are still in place. Say so plainly in closest_note: where the flights land, that it is not the place itself, and the ride as given (an AI estimate). Never invent a flight or a ride time.',
    'When cabin_fallback is set, the cabin they asked for (asked_cabin) had no flights, or too few (found), so economy fares were searched too (fallback_found) and plans with cabin economy fly economy. Say so honestly in closest_note; why, if the data or general knowledge (said as general, e.g. on some routes the extra-legroom seats are sold as economy) explains it; and the next step: the cabin choice on the flights checks other cabins\' fares on tap, or other dates. Never invent a fare.',
  ].join('\n');
}

/** A compact summary of the brief and the plans: the model's whole input. No raw provider data; no prices beyond the totals. */
export function layoutInput(result: any, brief: any) {
  const toggles = Object.entries(brief?.toggles || {}).filter(([, t]: any) => t && t.on).map(([k]) => k);
  const trip = {
    words: String(brief?.text || '').slice(0, 600),
    travelers: { adults: brief?.travelers?.adults ?? null, children: (brief?.travelers?.children || []).length },
    switched_on: toggles,
    near: brief?.anchor?.value || null,
    budget: brief?.budget?.amount ? fmtMoney(brief.budget.amount) : null,
    nights: typeof brief?.dates?.nights === 'number' ? `${brief.dates.nights} nights` : null,
    prefs: brief?.prefs || {},
    wishes: brief?.wishes || [],
    arrive: arrivalAirports(result),
    // The stay cities once here (each hotel said "lisbon / porto" before); on 2 cities each stay and hotel names its own.
    cities: result.multi ? (result.cities || []).map((c: any) => c.city).filter(Boolean) : [brief?.destination?.value].filter(Boolean),
  };
  // Polish 3: a 2-city plan has flights per leg and stays per city.
  if (result.multi) {
    const cityOf = hotelCities(result);
    const plans = (result.plans || []).map((p: any) => ({
      key: p.key, label: p.label, total: fmtMoney(p.total),
      flights: (p.flights || []).map((f: any) => ({
        airline: offerAirline(f), stops: f.stops_max,
        time: f.directions?.[0] ? fmtDuration(f.directions[0].journey_min) : null,
        overnight: (f.directions || []).some((d: any) => d.overnight),
        ...(result.cabin_fallback && (f.cabin || f.provider_cabin) ? { cabin: f.cabin || f.provider_cabin } : {}),
        ...(f.price_unconfirmed === true ? { fare_not_confirmed: true } : {}),
      })),
      stays: (p.stays || []).map((st: any) => ({
        name: st.name, city: cityOf.get(st.name) || null, stars: typeof st.stars === 'number' && st.stars > 0 ? `${st.stars}★` : null,
        to_area: typeof st.minutes_to_anchor === 'number' ? `${st.minutes_to_anchor} min` : null,
        reviews: st.review && typeof st.review.score10 === 'number' ? `${st.review.score10}/10 from ${Number(st.review.count || 0).toLocaleString('en-US')} reviews` : null,
        nights: typeof st.nights === 'number' ? `${st.nights} nights` : null,
        free_cancellation: Boolean(st.cancellation && st.cancellation.free),
      })),
      caveats: p.caveats || [],
    }));
    const hotels = hotelList([...(result.plans || []).flatMap((p: any) => p.stays || []), ...(result.cities || []).flatMap((c: any) => c.hotels || [])], candidateStays(result), cityOf);
    return { trip, plans, multi: true, hotels, ...cabinFallbackInput(result) };
  }
  // Decision #65: Lowest price plus every candidate alternative, so the model can choose 2.
  // NOPLAN-1: closest plans have no options of their own; the model sees every one shown.
  const all = !result.closest && Array.isArray(result.options) && result.plans?.length ? [result.plans[0], ...result.options.filter((o: any) => !o.runner_up)] : (result.plans || []);
  const plans = all.map((p: any) => {
    const f = p.flight;
    const s = p.stay;
    const layovers = (f.directions || []).flatMap((d: any) => (d.layovers || []).map((l: any) => l.minutes)).filter((m: any) => typeof m === 'number');
    return {
      key: p.key, label: p.label, total: fmtMoney(p.total),
      flight: {
        airline: offerAirline(f), stops: f.stops_max,
        out: f.directions?.[0] ? fmtDuration(f.directions[0].journey_min) : null,
        back: f.directions?.[1] ? fmtDuration(f.directions[1].journey_min) : null,
        longest_layover: layovers.length ? fmtDuration(Math.max(...layovers)) : null,
        overnight: (f.directions || []).some((d: any) => d.overnight),
        // B5 fare truth: the layout weighs an unconfirmed fare (system prompt), and never calls it firm.
        ...(f.price_unconfirmed === true ? { fare_not_confirmed: true } : {}),
      },
      stay: {
        name: s.name, stars: typeof s.stars === 'number' && s.stars > 0 ? `${s.stars}★` : null,
        walk: s.walk_shown && typeof s.walk_min === 'number' ? `${s.walk_min} min walk` : null,
        to_area: !s.near_area && typeof s.minutes_to_anchor === 'number' ? `${s.minutes_to_anchor} min` : null,
        reviews: s.review && typeof s.review.score10 === 'number' ? `${s.review.score10}/10 from ${Number(s.review.count || 0).toLocaleString('en-US')} reviews` : null,
        nights: typeof s.nights === 'number' ? `${s.nights} nights` : null,
        free_cancellation: Boolean(s.cancellation && s.cancellation.free),
      },
      ...(f.cabin || (result.cabin_fallback && f.provider_cabin) ? { cabin: f.cabin || f.provider_cabin } : {}),
      caveats: p.caveats || [],
    };
  });
  const hotels = hotelList([...all.map((p: any) => p.stay), ...(result.hotels || [])], candidateStays(result), null);
  // NOPLAN-1: nothing passes every check: the facts the closest note is written from (counts, never a decision).
  const none = result.closest ? { none_pass: { only_found: Boolean(result.only_found), flights_found: (result.flights || []).length, flights_passed: (result.flights || []).filter((f: any) => !(f.failures || []).length).length } } : {};
  return { trip, plans, multi: Boolean(result.multi), hotels, ...none, ...cabinFallbackInput(result), ...airportSwitchInput(result) };
}

/** NOAIR-2: the flights land at another airport than the place's, after "no flights" there: the facts the note is written from. */
function airportSwitchInput(result: any) {
  const a = result && result.airport_switch;
  if (!a || typeof a !== 'object' || !a.flights_to) return {};
  const code = (o: any) => `${o.city} (${o.airport})`;
  return { airport_switch: { place: a.place, tried: (a.tried || []).map(code), flights_to: code(a.flights_to), ...(a.ride ? { ride: a.ride } : {}) } };
}

/** CABIN-3: the asked cabin came back short and economy was searched too: the counts the note is written from (facts, never words). */
function cabinFallbackInput(result: any) {
  const fb = result && result.cabin_fallback;
  if (!fb || typeof fb !== 'object') return {};
  const legs = Array.isArray(fb.legs) ? fb.legs.map((l: any) => ({ from: l.leg?.from || null, to: l.leg?.to || null, found: l.found, fallback_found: l.fallback_found })) : null;
  return { cabin_fallback: { asked_cabin: fb.asked_cabin, found: fb.found, fallback: fb.fallback, fallback_found: fb.fallback_found, ...(legs ? { legs } : {}) } };
}

/** 2 cities: each hotel's own city, from the city it was searched in (plan stays carry no city of their own). */
function hotelCities(result: any): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of result.cities || []) {
    for (const h of [...(c.stays || []), ...(c.hotels || [])]) if (h && h.name && c.city && !m.has(h.name)) m.set(h.name, c.city);
  }
  return m;
}

/** Roadmap #24: the airports the traveler lands at in each stay city (codes), for the area_notes transfer words. 2 cities: a flight between adds its airport. */
function arrivalAirports(result: any): string[] {
  const codes = (result.plans || []).flatMap((p: any) => {
    if (!result.multi) return [p.flight?.directions?.[0]?.to];
    const fl = (p.flights || []).filter(Boolean);
    return (fl.length >= 3 ? fl.slice(0, 2) : fl.slice(0, 1)).map((f: any) => f.directions?.[0]?.to);
  });
  return [...new Set(codes.filter((c: any) => typeof c === 'string' && c))] as string[];
}

/** The hotels the model is told about: the first SHOWN_HOTELS get area and transfer notes; all of them may get a story. */
export const LAYOUT_HOTELS = 30;
export const SHOWN_HOTELS = 12;
export const ABOUT_CHARS = 240;

/**
 * "Stays with a story": the hotels the categories draw from (every priced, passing stay of the
 * searched windows), best class and rating first, so the model can judge which are notable.
 */
export function candidateStays(result: any): any[] {
  let stays: any[] = [];
  if (result.multi) stays = (result.cities || []).flatMap((c: any) => c.stays || []);
  else if (result.stays_by_window) stays = Object.values(result.stays_by_window).flat() as any[];
  else if (typeof result.staysFor === 'function') {
    const seen = new Set<string>();
    for (const f of [...(result.flights || []), ...(result.upgrade_flights || [])]) {
      const k = f?.stay_window?.key;
      if (!k || seen.has(k)) continue;
      seen.add(k);
      stays.push(...(result.staysFor(f) || []));
    }
  }
  const score = (s: any) => (s.review && typeof s.review.score10 === 'number' ? s.review.score10 : 0);
  const stars = (s: any) => (typeof s.stars === 'number' ? s.stars : 0);
  return stays
    .filter((s) => s && s.name && Number.isFinite(s.total) && !(s.failures || []).length)
    .sort((a, b) => stars(b) - stars(a) || score(b) - score(a) || String(a.name).localeCompare(String(b.name)));
}

/** The hotel's own description (LiteAPI hotelDescription), as plain text, cut at a word near ABOUT_CHARS. */
export function aboutText(d: any): string | null {
  if (typeof d !== 'string') return null;
  const t = d.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (t.length <= ABOUT_CHARS) return t;
  const cut = t.slice(0, ABOUT_CHARS);
  return `${cut.slice(0, cut.lastIndexOf(' ') > ABOUT_CHARS / 2 ? cut.lastIndexOf(' ') : ABOUT_CHARS)}…`;
}

/**
 * Roadmap #9: the hotels shown (plan stays and the hotel list) first, then the category candidates, by name,
 * with the district or address we have, the source's type and a short excerpt of its own description.
 * At most LAYOUT_HOTELS; shown: true on the first SHOWN_HOTELS (the ones that get area and transfer words).
 * Each has a short id (h1, h2, …) that the reply uses instead of the name (fewer output tokens, no misspelt
 * names); 2 cities add each hotel's own city.
 */
function hotelList(stays: any[], candidates: any[], cityOf: Map<string, string> | null) {
  const seen = new Set<string>();
  const out: any[] = [];
  // A hotel-list entry may lack the source's description and type; its priced stay has them.
  const full = new Map<string, any>();
  for (const c of candidates) if (!full.has(c.name)) full.set(c.name, c);
  for (const h of [...stays, ...candidates]) {
    if (!h || !h.name || seen.has(h.name) || out.length >= LAYOUT_HOTELS) continue;
    seen.add(h.name);
    const f = full.get(h.name) || {};
    const area = typeof h.area === 'string' && h.area !== 'Address not listed' && h.area !== 'missing' ? h.area : null;
    const t = h.type ?? f.type;
    const type = typeof t === 'string' && t.trim() && t !== 'missing' ? t.trim().slice(0, 30) : null;
    out.push({ id: `h${out.length + 1}`, name: h.name, ...(cityOf ? { city: cityOf.get(h.name) || null } : {}), area, type, about: aboutText(h.description ?? f.description), shown: out.length < SHOWN_HOTELS });
  }
  return out;
}

/**
 * The reply names hotels by id ("h3"); the checks and the page work by name. A name the model copied
 * instead is kept as it is (checkLayout keeps only names in the summary); anything else is dropped there.
 */
export function withHotelNames(raw: any, input: any) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.area_notes)) return raw;
  const byId = new Map<string, string>((input?.hotels || []).map((h: any) => [h.id, h.name]));
  return { ...raw, area_notes: raw.area_notes.map((a: any) => (a && typeof a.hotel === 'string' && byId.has(a.hotel.trim()) ? { ...a, hotel: byId.get(a.hotel.trim()) } : a)) };
}

/**
 * The summary the reply is checked against: the model's input without the hotel ids, so "h3" never
 * becomes an allowed number in a why line.
 */
function checkSummary(input: any) {
  return { ...input, hotels: (input.hotels || []).map(({ id, ...h }: any) => h) };
}

export function buildLayoutRequest(input: any, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: LAYOUT_MAX_TOKENS,
    // The fixed part is cached (5 min): the schema the API puts in front of the system prompt, and the prompt.
    system: [{ type: 'text', text: layoutSystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify(input) }],
    // A choice from a fixed menu and a few short lines: no thinking (it was ~85% of the output and ~10 s).
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: layoutSchema() } },
  };
}

export type LayoutTokens = { in: number; out: number; cache_read: number; cache_write: number };
export type LayoutLog = { source: 'ai' | 'default'; plan: any; ms: number; usd: number; reason?: string; dropped?: string[]; tokens?: LayoutTokens };

/** The one timing line per layout call (Cloud Run logs): ms, tokens in/out (cache read/write), usd, ok or why not. */
export function layoutLogLine(runId: string, log: LayoutLog): string {
  const t = log.tokens;
  const tok = t ? ` in=${t.in} cache_read=${t.cache_read} cache_write=${t.cache_write} out=${t.out}` : '';
  return `[run ${runId}] layout ${log.source} ${log.ms} ms${tok} usd=${log.usd} ${log.source === 'ai' ? 'ok' : log.reason || 'default'}`;
}

/**
 * One Haiku call → a checked layout plan, or null. Never throws.
 * `log` is what the run log records (L7-T2): {source, plan, ms, usd}.
 */
export async function composeLayout(result: any, brief: any, deps: { settings: Settings; budget: Budget; fetch: FetchLike; now?: () => number; timeoutMs?: number }): Promise<{ layout: any | null; log: LayoutLog }> {
  const now = deps.now || Date.now;
  const started = now();
  const s = deps.settings;
  let usd = 0;
  let tokens: LayoutTokens | undefined;
  const fail = (reason: string): { layout: null; log: LayoutLog } => ({ layout: null, log: { source: 'default', plan: null, ms: now() - started, usd: Math.round(usd * 1e6) / 1e6, reason, ...(tokens ? { tokens } : {}) } });
  if (!s.searchEnabled || !s.keys.anthropic) return fail('paid_calls_off');
  if (!(result.plans || []).length) return fail('no_plans');
  const input = layoutInput(result, brief);
  const req = buildLayoutRequest(input, s);
  const estIn = Math.ceil(JSON.stringify(req).length / 3); // ~3 characters per token
  const res = await deps.budget.reserveLlm(llmUsd({ input_tokens: estIn, output_tokens: LAYOUT_MAX_TOKENS }, s));
  if (!res.ok) return fail(res.reason || 'budget');
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, deps.timeoutMs ?? LAYOUT_TIMEOUT_MS, 'layout');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0); // a failed request isn't billed
    // The reason goes on the timing line; an HTTP error's own detail (never the body) gets a line of its own.
    if (e instanceof HttpError && e.status !== 0) logAnthropicError('layout', e);
    return fail(e instanceof HttpError ? (e.status === 0 ? 'timeout' : e.status === 429 ? 'rate_limited' : `http_${e.status}`) : 'error');
  }
  const u = body.usage;
  tokens = u ? { in: u.input_tokens || 0, out: u.output_tokens || 0, cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0 } : undefined;
  usd = u ? llmUsdCached(u, s) : llmUsd({ input_tokens: estIn, output_tokens: LAYOUT_MAX_TOKENS }, s);
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  if (body.stop_reason === 'max_tokens' || !text) return fail('incomplete_output');
  let raw;
  try { raw = JSON.parse(text.text); } catch { return fail('invalid_json'); }
  const { layout, dropped } = checkLayout(withHotelNames(raw, input), checkSummary(input));
  if (!layout) return fail('invalid_layout');
  return { layout, log: { source: 'ai', plan: layout, ms: now() - started, usd: Math.round(usd * 1e6) / 1e6, ...(dropped.length ? { dropped } : {}), ...(tokens ? { tokens } : {}) } };
}

// ============================================================================
// The AI owns the page, phase 1 (approved item 6, docs/design/ai-owned-page.md).
//
// One more short Haiku call, of one kind, run twice per search on the one page: as soon as the flights are
// judged (the Flights step's grids, and Your plan's parts), and right after the plans (each city's hotels).
// It returns the arrangement of each card grid (groups, their titles and bases, what folds, what stands out)
// and the order of the plan's parts, from the traveler's words (#57). Cards by short id (f1, h1 …), mapped
// back here; src/curation/arrange.js checks everything (and the page checks it again when it draws).
// Same guard as the layout call: the cost guard reserves the worst case and settles to the real usage;
// thinking off; no retry; any failure → no arrangement (the default draws).
// ============================================================================

export const ARRANGE_TIMEOUT_MS = 10000;
// Replies are ~150–400 tokens (3 grids, a plan); the worst case (3 grids × 3 groups × 6 cards, 2 reasons) ≈ 900.
export const ARRANGE_MAX_TOKENS = 1200;

export function arrangeSystemPrompt() {
  return [
    'You arrange the cards of a trip planner\'s page for one traveler: which cards show first, how they are grouped and titled, which stand out and which fold. You never change a card, a fact or a price; code checks every choice against the cards.',
    'Read what the traveler said and lead with what they care about most. Examples: nonstop only, or worried about connections → a "Nonstop" group first and the rest folded; a family with children → apartments and family rooms first; a light sleeper → quiet, close, well rated hotels first; a tight budget → best value first; luxury → 5★ and top rated first. Cards are all one size: you choose the order, the groups, what folds and up to 2 featured cards with a reason.',
    'When their words say nothing about a grid, leave it as it is: no groups, nothing featured, rest "show".',
    'Each card lists the bases it fits ("fits"); give a group a basis its cards fit. Titles are a few plain words in the traveler\'s terms, with no exclamation marks and no numbers that are not in the cards\' facts. Fold only what this traveler clearly needs less; never fold their own ask.',
    'Feature at most one or two cards that answer their ask best, with a short reason from that card\'s facts or their words.',
    // G3 (review 5): a judgement, not a rule (#57): the model weighs what "about the same" and "comfortable" mean for them.
    'When cards cost about the same, prefer the more comfortable one for these travelers (sensible hours, no dawn check-out or very late arrival, fewer stops, a shorter trip) and say so in the reason, e.g. "Same fare as the dawn flight, but leaves at 10:25 am" (name only this card\'s own times and prices). Never feature a dawn flight over a mid-morning one at the same price unless their words ask for an early start.',
    // B5 fare truth (#57: a judgement, not a numeric rule): a fare the airline hasn't confirmed may cost more.
    'A card whose facts say "fare not confirmed by the airline" may cost more when booked: when it costs about the same as a card whose fare is confirmed, put the confirmed one first, and never feature it as the best price.',
    'For the plan: order its parts by what matters most to them (e.g. a stay-led trip: stay first), and fold at most the parts they need least; [] when nothing stands out.',
  ].join('\n');
}

/** The traveler, as the arrangement reads them: their words and what the reading set (no prices). */
function arrangeTrip(brief: any) {
  const toggles = Object.entries(brief?.toggles || {}).filter(([, t]: any) => t && t.on).map(([k]) => k);
  return {
    words: String(brief?.text || '').slice(0, 600),
    travelers: { adults: brief?.travelers?.adults ?? null, children: (brief?.travelers?.children || []).length },
    switched_on: toggles, prefs: brief?.prefs || {}, wishes: brief?.wishes || [], near: brief?.anchor?.value || null,
  };
}

/** The bases a card fits (code-made), so the model can pick a basis its cards really have. */
function fitsOf(step: any, card: any): string[] {
  const bases = step.kind === 'flight' ? ARR_FLIGHT_BASES : ARR_HOTEL_BASES;
  return bases.filter((b: string) => !['any', 'pick', 'one_airline'].includes(b)).filter((b: string) => { try { return Boolean(step.test(b)(card)); } catch { return false; } });
}

/**
 * The model's whole input: the traveler, each grid's cards by short id (facts and the labels code gave them),
 * and the plan's parts. Returns { input, ids } (short id → { scope, id }).
 */
export function arrangeInput(steps: any[], brief: any, planParts: string[] | null) {
  const ids = new Map<string, { scope: string; id: string }>();
  let n = 0;
  const grids = steps.map((st) => ({
    scope: st.scope,
    cards: st.cards.slice(0, (STEP_CARDS as any)[st.kind]).map((c: any) => {
      n += 1;
      const sid = `${st.kind === 'flight' ? 'f' : 'h'}${n}`;
      ids.set(sid, { scope: st.scope, id: c.id });
      return { id: sid, facts: c.text, ...(c.labels && c.labels.length ? { labels: c.labels } : {}), fits: fitsOf(st, c) };
    }),
  }));
  return { input: { trip: arrangeTrip(brief), grids, ...(planParts ? { plan_parts: planParts } : {}) }, ids };
}

/**
 * The template: one arrangement per grid (src/curation/arrange.js stepSchema), and the plan's when asked. The same
 * bytes for every search of a kind (no per-search enums: the grids, card ids and plan parts are in the input and
 * checked in code), so the instructions and the template are read from the prompt cache (0.1×) after the first call.
 */
export function arrangeSchema(kind: 'flight' | 'hotel', withPlan: boolean) {
  return {
    type: 'object', additionalProperties: false,
    required: ['steps', ...(withPlan ? ['plan'] : [])],
    properties: {
      steps: { type: 'array', description: 'One item per grid in "grids" (leave a grid out to keep it as it is).', items: stepSchema(kind, null, null) },
      ...(withPlan ? { plan: planSchema(null) } : {}),
    },
  };
}

export function buildArrangeRequest(input: any, schema: any, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: ARRANGE_MAX_TOKENS,
    system: [{ type: 'text', text: arrangeSystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify(input) }],
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema } },
  };
}

export type ArrangeLog = { source: 'ai' | 'default'; kind: string; ms: number; usd: number; reason?: string; dropped?: string[]; tokens?: LayoutTokens };
export type Arrangement = { steps: Record<string, any>; plan?: any };

/** The one timing line per arrangement call (Cloud Run logs), like the layout's. */
export function arrangeLogLine(runId: string, log: ArrangeLog): string {
  const t = log.tokens;
  const tok = t ? ` in=${t.in} cache_read=${t.cache_read} cache_write=${t.cache_write} out=${t.out}` : '';
  return `[run ${runId}] arrange ${log.kind} ${log.source} ${log.ms} ms${tok} usd=${log.usd} ${log.source === 'ai' ? 'ok' : log.reason || 'default'}${log.dropped && log.dropped.length ? ` dropped=${log.dropped.slice(0, 8).join(',')}` : ''}`;
}

/**
 * The model's reply → the checked arrangement: each grid's arrangement with real ids (short ids of another
 * grid, or unknown, dropped), checked by drawing it against the grid's cards (a grid whose arrangement draws
 * the default is left out), and the plan's (only parts this trip has).
 */
export function checkArrangeReply(raw: any, steps: any[], ids: Map<string, { scope: string; id: string }>, planParts: string[] | null): { arrange: Arrangement | null; dropped: string[] } {
  const dropped: string[] = [];
  if (!raw || typeof raw !== 'object') return { arrange: null, dropped: ['not_an_object'] };
  const out: Arrangement = { steps: {} };
  const real = (scope: string) => (v: any) => {
    const x = ids.get(String(v || '').trim());
    if (x && x.scope === scope) return x.id;
    dropped.push(`card:${String(v).slice(0, 12)}`);
    return null;
  };
  for (const s of Array.isArray(raw.steps) ? raw.steps : []) {
    const st = steps.find((x) => x.scope === (s && s.scope));
    if (!st || out.steps[st.scope]) { dropped.push(`scope:${String(s && s.scope).slice(0, 30)}`); continue; }
    const map = real(st.scope);
    const given = Array.isArray(s.groups) ? s.groups : [];
    // A group whose named cards all fell away is not "every card of its basis": it is dropped.
    const groups = given.map((g: any) => ({ ...g, cards: (Array.isArray(g && g.cards) ? g.cards : []).map(map).filter(Boolean), named: Array.isArray(g && g.cards) && g.cards.length > 0 }))
      .filter((g: any) => g.cards.length || !g.named);
    const featured = (Array.isArray(s.featured) ? s.featured : []).map((f: any) => ({ ...f, card: map(f && f.card) })).filter((f: any) => f.card);
    const norm = normStep({ ...s, groups, featured }, st.kind);
    if (!norm) continue;
    const d = drawStep({ ...norm, by: 'ai' }, st);
    dropped.push(...d.dropped.map((x: string) => `${st.scope}:${x}`));
    if (isDefaultDraw(d)) continue;
    const have = new Set(st.cards.map((c: any) => c.id));
    norm.groups = norm.groups.map((g: any) => (g.ids ? { ...g, ids: g.ids.filter((x: string) => have.has(x)) } : g)).filter((g: any) => !g.ids || g.ids.length);
    out.steps[st.scope] = { ...norm, by: 'ai' };
  }
  if (planParts) {
    const p = normPlan(raw.plan);
    if (p) {
      const keep = (list: string[]) => list.filter((x) => planParts.includes(x) || (x === 'stay' && planParts.some((y) => y.startsWith('stay'))));
      const plan = { order: keep(p.order), folded: keep(p.folded) };
      if (plan.order.length || plan.folded.length) out.plan = plan;
    }
  }
  return { arrange: Object.keys(out.steps).length || out.plan ? out : null, dropped };
}

/**
 * One arrangement call for these grids (and the plan's parts when given). Never throws.
 * The grids are of one kind: the Flights step's (early, with the plan) or each city's hotels (after the plans).
 */
export async function composeArrangement(steps: any[], brief: any, planParts: string[] | null, deps: { settings: Settings; budget: Budget; fetch: FetchLike; now?: () => number; timeoutMs?: number }): Promise<{ arrange: Arrangement | null; log: ArrangeLog }> {
  const now = deps.now || Date.now;
  const started = now();
  const s = deps.settings;
  const grids = steps.filter((st) => st && st.cards && st.cards.length);
  const kind = (grids[0] && grids[0].kind) || 'flight';
  let usd = 0;
  let tokens: LayoutTokens | undefined;
  const fail = (reason: string, dropped?: string[]): { arrange: null; log: ArrangeLog } => ({ arrange: null, log: { source: 'default', kind, ms: now() - started, usd: Math.round(usd * 1e6) / 1e6, reason, ...(tokens ? { tokens } : {}), ...(dropped && dropped.length ? { dropped } : {}) } });
  if (!s.searchEnabled || !s.keys.anthropic) return fail('paid_calls_off');
  if (!grids.length && !planParts) return fail('no_cards');
  const { input, ids } = arrangeInput(grids, brief, planParts);
  const req = buildArrangeRequest(input, arrangeSchema(kind, Boolean(planParts)), s);
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  const res = await deps.budget.reserveLlm(llmUsd({ input_tokens: estIn, output_tokens: ARRANGE_MAX_TOKENS }, s));
  if (!res.ok) return fail(res.reason || 'budget');
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, deps.timeoutMs ?? ARRANGE_TIMEOUT_MS, 'arrange');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0);
    if (e instanceof HttpError && e.status !== 0) logAnthropicError('arrange', e);
    return fail(e instanceof HttpError ? (e.status === 0 ? 'timeout' : e.status === 429 ? 'rate_limited' : `http_${e.status}`) : 'error');
  }
  const u = body.usage;
  tokens = u ? { in: u.input_tokens || 0, out: u.output_tokens || 0, cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0 } : undefined;
  usd = u ? llmUsdCached(u, s) : llmUsd({ input_tokens: estIn, output_tokens: ARRANGE_MAX_TOKENS }, s);
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  if (body.stop_reason === 'max_tokens' || !text) return fail('incomplete_output');
  let raw;
  try { raw = JSON.parse(text.text); } catch { return fail('invalid_json'); }
  const { arrange, dropped } = checkArrangeReply(raw, grids, ids, planParts);
  if (!arrange) return fail('nothing_arranged', dropped);
  return { arrange, log: { source: 'ai', kind, ms: now() - started, usd: Math.round(usd * 1e6) / 1e6, ...(dropped.length ? { dropped } : {}), ...(tokens ? { tokens } : {}) } };
}
