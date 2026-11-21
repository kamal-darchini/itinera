// AI-composed pages, phase 1 (decision #59, docs/specs/ai-pages.md).
//
// After the plans are built, one Claude Haiku call returns a layout plan:
// which tested blocks to show and in what order, what to highlight, and one
// short line per plan in the traveler's terms. The meaning lives in the
// schema's field descriptions and the short system prompt (#58), not in code.
//
// Same pattern as the intake (lib/intake/haiku.ts): every call goes through
// the cost guard (reserve the worst case, settle to the real usage). No retry:
// the whole call has 4 s. Any failure → no layout, and the page keeps its
// fixed layout. src/curation/layout.js checks the reply.

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd } from './cost.ts';
import type { FetchLike } from './http.ts';
import { HttpError, fetchJson } from './http.ts';
import { ANTHROPIC_URL, ANTHROPIC_VERSION } from './intake/haiku.ts';
import { LAYOUT_LIBRARY, checkLayout } from '../src/curation/layout.js';
import { fmtDuration, fmtMoney } from '../src/curation/time.js';
import { offerAirline } from '../src/curation/present.js';
import { OPTION_KEYS } from '../src/curation/options.js';

export const LAYOUT_TIMEOUT_MS = 15000; // non-blocking since Polish 3 (plans are sent first)
export const LAYOUT_MAX_TOKENS = 3500; // live: 1500 cut off once alternatives + caveats were added (rev 00042); +500 for the story words

const list = (ids: string[], description: string) => ({ type: 'array', description, items: { type: 'string', enum: ids } });

/** The template the model fills. No unions, every field required (schema-size guard: tests/phase1/ai-pages.test.ts). */
export function layoutSchema() {
  return {
    type: 'object', additionalProperties: false,
    required: ['plans_page', 'compare_rows', 'plan_page', 'emphasis', 'alternatives', 'why_lines', 'area_notes'],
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
      // Roadmap #9 (area words), #24 (transfer) and "Stays with a story" share one item per hotel (schema cap, AP5).
      area_notes: {
        type: 'array', description: 'One item per hotel in "hotels" with something to add; leave the others out. No numbers, no prices.',
        items: { type: 'object', additionalProperties: false, required: ['hotel', 'words', 'transfer', 'story'], properties: {
          hotel: { type: 'string', description: 'The hotel name exactly as in "hotels".' },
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
  };
  // Polish 3: a 2-city plan has flights per leg and stays per city.
  if (result.multi) {
    const plans = (result.plans || []).map((p: any) => ({
      key: p.key, label: p.label, total: fmtMoney(p.total),
      flights: (p.flights || []).map((f: any) => ({
        airline: offerAirline(f), stops: f.stops_max,
        time: f.directions?.[0] ? fmtDuration(f.directions[0].journey_min) : null,
        overnight: (f.directions || []).some((d: any) => d.overnight),
      })),
      stays: (p.stays || []).map((st: any) => ({
        name: st.name, stars: typeof st.stars === 'number' && st.stars > 0 ? `${st.stars}★` : null,
        to_area: typeof st.minutes_to_anchor === 'number' ? `${st.minutes_to_anchor} min` : null,
        reviews: st.review && typeof st.review.score10 === 'number' ? `${st.review.score10}/10 from ${Number(st.review.count || 0).toLocaleString('en-US')} reviews` : null,
        nights: typeof st.nights === 'number' ? `${st.nights} nights` : null,
        free_cancellation: Boolean(st.cancellation && st.cancellation.free),
      })),
      caveats: p.caveats || [],
    }));
    const hotels = hotelList([...(result.plans || []).flatMap((p: any) => p.stays || []), ...(result.cities || []).flatMap((c: any) => c.hotels || [])], candidateStays(result), (result.cities || []).map((c: any) => c.city));
    return { trip, plans, multi: true, hotels };
  }
  // Decision #65: Lowest price plus every candidate alternative, so the model can choose 2.
  const all = Array.isArray(result.options) && result.plans?.length ? [result.plans[0], ...result.options.filter((o: any) => !o.runner_up)] : (result.plans || []);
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
      },
      stay: {
        name: s.name, stars: typeof s.stars === 'number' && s.stars > 0 ? `${s.stars}★` : null,
        walk: s.walk_shown && typeof s.walk_min === 'number' ? `${s.walk_min} min walk` : null,
        to_area: typeof s.minutes_to_anchor === 'number' ? `${s.minutes_to_anchor} min` : null,
        reviews: s.review && typeof s.review.score10 === 'number' ? `${s.review.score10}/10 from ${Number(s.review.count || 0).toLocaleString('en-US')} reviews` : null,
        nights: typeof s.nights === 'number' ? `${s.nights} nights` : null,
        free_cancellation: Boolean(s.cancellation && s.cancellation.free),
      },
      ...(f.cabin ? { cabin: f.cabin } : {}),
      caveats: p.caveats || [],
    };
  });
  const hotels = hotelList([...all.map((p: any) => p.stay), ...(result.hotels || [])], candidateStays(result), [brief?.destination?.value]);
  return { trip, plans, multi: Boolean(result.multi), hotels };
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
function candidateStays(result: any): any[] {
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
 */
function hotelList(stays: any[], candidates: any[], cities: any[]) {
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
    out.push({ name: h.name, area, city: cities.filter(Boolean).join(' / ') || null, type, about: aboutText(h.description ?? f.description), shown: out.length < SHOWN_HOTELS });
  }
  return out;
}

export function buildLayoutRequest(input: any, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: LAYOUT_MAX_TOKENS,
    system: layoutSystemPrompt(),
    messages: [{ role: 'user', content: JSON.stringify(input) }],
    output_config: { format: { type: 'json_schema', schema: layoutSchema() } },
  };
}

export type LayoutLog = { source: 'ai' | 'default'; plan: any; ms: number; usd: number; reason?: string; dropped?: string[] };

/**
 * One Haiku call → a checked layout plan, or null. Never throws.
 * `log` is what the run log records (L7-T2): {source, plan, ms, usd}.
 */
export async function composeLayout(result: any, brief: any, deps: { settings: Settings; budget: Budget; fetch: FetchLike; now?: () => number; timeoutMs?: number }): Promise<{ layout: any | null; log: LayoutLog }> {
  const now = deps.now || Date.now;
  const started = now();
  const s = deps.settings;
  let usd = 0;
  const fail = (reason: string): { layout: null; log: LayoutLog } => ({ layout: null, log: { source: 'default', plan: null, ms: now() - started, usd, reason } });
  if (!s.searchEnabled || !s.keys.anthropic) return fail('paid_calls_off');
  if (!(result.plans || []).length) return fail('no_plans');
  const input = layoutInput(result, brief);
  const req = buildLayoutRequest(input, s);
  const estIn = Math.ceil(JSON.stringify(req).length / 3); // ~3 characters per token
  const res = await deps.budget.reserveLlm(llmUsd({ input_tokens: estIn, output_tokens: LAYOUT_MAX_TOKENS }, s));
  if (!res.ok) return fail(res.reason || 'budget');
  let body: any;
  try {
    body = await fetchJson(deps.fetch, ANTHROPIC_URL, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, deps.timeoutMs ?? LAYOUT_TIMEOUT_MS);
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0); // a failed request isn't billed
    if (e instanceof HttpError) console.warn(`[layout] Anthropic HTTP ${e.status}${e.detail ? `: ${e.detail.type || ''} ${e.detail.message || ''}` : ''}`.trim());
    return fail(e instanceof HttpError ? (e.status === 0 ? 'timeout' : e.status === 429 ? 'rate_limited' : `http_${e.status}`) : 'error');
  }
  usd = body.usage ? llmUsd(body.usage, s) : llmUsd({ input_tokens: estIn, output_tokens: LAYOUT_MAX_TOKENS }, s);
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  if (body.stop_reason === 'max_tokens' || !text) return fail('incomplete_output');
  let raw;
  try { raw = JSON.parse(text.text); } catch { return fail('invalid_json'); }
  const { layout, dropped } = checkLayout(raw, input);
  if (!layout) return fail('invalid_layout');
  return { layout, log: { source: 'ai', plan: layout, ms: now() - started, usd: Math.round(usd * 1e6) / 1e6, ...(dropped.length ? { dropped } : {}) } };
}
