// Ask Itinera (a): the snapshot the model sees every message, built on the server from trusted data
// (the stored run for run_id; a browser brief only for Home and Check your trip, where no run exists
// yet, and then only its plain fields after type checks). Same shape on every screen, empty parts
// left out, keys in a fixed order. Only items on screen go in full (≤ 4 flights, ≤ 8 hotels,
// ≤ 3 plans); the rest of the pool is reached through the tools. No raw provider payloads.

export const SNAP_MAX = { flights: 4, hotels: 8, plans: 3, turns: 6, turnChars: 600, words: 600 };
export const ASK_SCREENS = ['home', 'trip', 'plans', 'plan'] as const;
export type AskScreen = (typeof ASK_SCREENS)[number];

const MARK_WORD: Record<string, string> = { read: 'said', said: 'said', inferred: 'guessed', default: 'default', set: 'set' };
const known = (v: any) => v !== undefined && v !== null && v !== 'missing' && v !== '';
const str = (v: any, max = 80) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const fin = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const mark = (m: any) => MARK_WORD[m] || 'default';
const clean = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));

/** Every flight and hotel of a stored result, by id (a 1-city result: flights + stays per window). */
export function resultPool(result: any) {
  const flights = new Map<string, any>();
  const hotels = new Map<string, any>();
  if (!result || typeof result !== 'object') return { flights, hotels };
  for (const f of [...(result.flights || []), ...(result.upgrade_flights || [])]) if (f && f.id && !flights.has(String(f.id))) flights.set(String(f.id), f);
  for (const list of Object.values(result.stays_by_window || {})) for (const s of (list as any[]) || []) if (s && s.id && !hotels.has(String(s.id))) hotels.set(String(s.id), s);
  for (const s of result.stays || []) if (s && s.id && !hotels.has(String(s.id))) hotels.set(String(s.id), s);
  for (const p of result.plans || []) {
    if (p.flight && p.flight.id && !flights.has(String(p.flight.id))) flights.set(String(p.flight.id), p.flight);
    if (p.stay && p.stay.id && !hotels.has(String(p.stay.id))) hotels.set(String(p.stay.id), p.stay);
  }
  return { flights, hotels };
}

/** The stays a flight's window offers (the hotels a plan with that flight can use). */
export function staysForFlight(result: any, f: any): any[] {
  const k = f && f.stay_window && f.stay_window.key;
  const list = k && result && result.stays_by_window ? result.stays_by_window[k] : null;
  return Array.isArray(list) ? list : (result && result.stays) || [];
}

const dirOf = (d: any) => clean({
  from: str(d.from, 4), to: str(d.to, 4), dep: str(d.dep, 16), arr: str(d.arr, 16), stops: fin(d.stops), journey_min: fin(d.journey_min),
  layovers: (d.layovers || []).map((l: any) => clean({ airport: str(l.airport, 4), min: fin(l.minutes), terminal_change: l.terminal_change === true ? true : null, airport_change: l.airport_change === true ? true : null })),
});

/** One flight as the model sees it. tags: the plan keys it is part of. */
export function flightFacts(f: any, tags: string[] = []) {
  const dirs = (f.directions || []).map(dirOf);
  return clean({
    id: String(f.id), airline: str(f.airline, 40), out: dirs[0] || null, back: dirs[1] || null,
    price: fin(f.total), bags: f.bags ? clean({ status: str(f.bags.status, 20), checked_included: f.bags.checked_included === true }) : null,
    cabin: str(f.cabin_found || f.cabin, 20), checks_missed: (f.failures || []).map(String), tags,
  });
}

/** One hotel as the model sees it. */
export function hotelFacts(s: any, tags: string[] = []) {
  return clean({
    id: String(s.id), name: str(s.name, 60), area: known(s.area) ? str(s.area, 40) : null, stars: fin(s.stars),
    rating10: s.review ? fin(s.review.score10) : null, reviews: s.review ? fin(s.review.count) : null,
    walk_min: fin(s.walk_min), to_anchor_min: fin(s.minutes_to_anchor), to_anchor_by: str(s.anchor_mode, 10),
    free_cancellation: s.cancellation ? s.cancellation.free === true : null,
    price: fin(s.total), nights: fin(s.nights), checks_missed: (s.failures || []).map(String), tags,
  });
}

/** The brief's plain fields, with how each was decided (said / guessed / default / set) and the traveler's words. */
export function briefFacts(b: any, places: any) {
  if (!b || typeof b !== 'object') return null;
  const city = (f: any) => {
    const k = f && typeof f.value === 'string' ? f.value : '';
    return k ? clean({ key: k, name: str(places?.cities?.[k]?.name || k, 40), mark: mark(f.mark) }) : null;
  };
  const d = b.dates || {};
  const t = b.travelers || {};
  const toggles = Object.entries(b.toggles || {}).filter(([, v]: any) => v && v.on === true).map(([k]) => k).sort();
  return clean({
    from: city(b.origin), to: city(b.destination),
    cities: Array.isArray(b.cities) && b.cities.length > 1 ? b.cities.map((c: any) => clean({ key: str(c.value, 40), nights: fin(c.nights) })) : null,
    dates: d.start ? clean({ start: str(d.start, 10), end: str(d.end, 10), nights: fin(d.nights), mark: mark(d.mark), window: d.window ? clean({ from: str(d.window.from || d.window.start, 10), to: str(d.window.to || d.window.end, 10) }) : null }) : null,
    travelers: Number.isInteger(t.adults) ? clean({ adults: t.adults, children_ages: Array.isArray(t.children) ? t.children.filter((a: any) => Number.isInteger(a)) : [], mark: mark(t.mark) }) : null,
    cabin: b.cabin ? clean({ value: str(b.cabin.value, 20), mark: mark(b.cabin.mark) }) : null,
    budget_usd: b.budget && fin(b.budget.amount) ? clean({ value: b.budget.amount, mark: mark(b.budget.mark) }) : null,
    stay_near: b.anchor && b.anchor.value ? clean({ value: str(b.anchor.value, 40), mark: mark(b.anchor.mark) }) : null,
    toggles_on: toggles,
    wishes: Array.isArray(b.wishes) ? b.wishes.slice(0, 8).map((w: any) => str(typeof w === 'string' ? w : w && (w.key || w.label), 30)).filter(Boolean) : [],
    words: str(b.text, SNAP_MAX.words),
  });
}

export type Picked = { flight_id?: string; hotel_id?: string; plan_key?: string; open_step?: string; flight_filters?: string[]; hotel_filters?: string[]; hotel_sort?: string };
export type Turn = { role: 'traveler' | 'itinera'; text: string };
export type Change = { when: string; what: string; run_id: string };

/** Only plain, short values from the browser; anything else is dropped. */
export function cleanPicked(p: any): Picked {
  if (!p || typeof p !== 'object') return {};
  const id = (v: any) => (typeof v === 'string' && /^[\w:.|>-]{1,80}$/.test(v) ? v : undefined);
  const list = (v: any) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^[a-z0-9]{1,12}$/.test(x)).slice(0, 6) : undefined);
  return clean({ flight_id: id(p.flight_id), hotel_id: id(p.hotel_id), plan_key: id(p.plan_key), open_step: id(p.open_step), flight_filters: list(p.flight_filters), hotel_filters: list(p.hotel_filters), hotel_sort: id(p.hotel_sort) }) as Picked;
}
export function cleanTurns(t: any): Turn[] {
  if (!Array.isArray(t)) return [];
  return t.filter((x) => x && (x.role === 'traveler' || x.role === 'itinera') && typeof x.text === 'string')
    .slice(-SNAP_MAX.turns).map((x) => ({ role: x.role, text: x.text.replace(/\s+/g, ' ').trim().slice(0, SNAP_MAX.turnChars) }));
}
export function cleanChanges(c: any): Change[] {
  if (!Array.isArray(c)) return [];
  return c.filter((x) => x && typeof x.what === 'string').slice(-6)
    .map((x) => ({ when: str(x.when, 24), what: str(x.what, 80), run_id: typeof x.run_id === 'string' && /^[0-9a-f-]{36}$/.test(x.run_id) ? x.run_id : '' }));
}

/** The items "on screen": the plans' flights and hotels first, then the picked ones, then the best of the rest. */
export function shownItems(result: any, picked: Picked) {
  const plans = (result?.plans || []).slice(0, SNAP_MAX.plans);
  const { flights, hotels } = resultPool(result);
  const tagsF = new Map<string, string[]>();
  const tagsH = new Map<string, string[]>();
  for (const p of result?.plans || []) {
    if (p.flight) tagsF.set(String(p.flight.id), [...(tagsF.get(String(p.flight.id)) || []), p.key]);
    if (p.stay) tagsH.set(String(p.stay.id), [...(tagsH.get(String(p.stay.id)) || []), p.key]);
  }
  const fIds: string[] = [];
  const hIds: string[] = [];
  const addF = (id: any) => { const k = String(id); if (id && flights.has(k) && !fIds.includes(k) && fIds.length < SNAP_MAX.flights) fIds.push(k); };
  const addH = (id: any) => { const k = String(id); if (id && hotels.has(k) && !hIds.includes(k) && hIds.length < SNAP_MAX.hotels) hIds.push(k); };
  for (const p of plans) { addF(p.flight && p.flight.id); addH(p.stay && p.stay.id); }
  addF(picked.flight_id); addH(picked.hotel_id);
  const price = (o: any) => (Number.isFinite(o.total) ? o.total : Infinity);
  const passing = (o: any) => !(o.failures || []).length;
  for (const f of [...flights.values()].filter(passing).sort((a, b) => price(a) - price(b))) addF(f.id);
  for (const s of [...hotels.values()].filter(passing).sort((a, b) => price(a) - price(b))) addH(s.id);
  return {
    flights: fIds.map((id) => flightFacts(flights.get(id), tagsF.get(id) || [])),
    hotels: hIds.map((id) => hotelFacts(hotels.get(id), tagsH.get(id) || [])),
    plans: plans.map((p: any) => clean({ key: String(p.key), label: str(p.label, 40), total: fin(p.total), per_person: fin(p.per_person), delta: fin(p.delta), flight_id: p.flight ? String(p.flight.id) : null, hotel_id: p.stay ? String(p.stay.id) : null })),
    pool: { flights: flights.size, hotels: hotels.size },
  };
}

/**
 * The whole snapshot. `result` and `brief` are trusted (from the store, or the browser brief after
 * type checks on Home / Check your trip). Deterministic: the same inputs give the same text.
 */
export function askSnapshot(o: { screen: AskScreen; today: string; searchesLeft: number; brief: any; result: any; places: any; picked: Picked; subject: { kind: string; id: string } | null; changes: Change[]; turns: Turn[]; runId: string | null }) {
  const shown = o.result ? shownItems(o.result, o.picked) : null;
  return clean({
    screen: o.screen,
    today: o.today,
    searches_left_today: o.searchesLeft,
    run: o.runId ? (o.result?.sample ? 'sample' : 'live') : null,
    brief: briefFacts(o.brief, o.places),
    shown: shown ? clean({ flights: shown.flights, hotels: shown.hotels, plans: shown.plans }) : null,
    pool: shown ? shown.pool : null,
    picked: Object.keys(o.picked).length ? o.picked : null,
    subject: o.subject,
    changes_this_trip: o.changes,
    recent_turns: o.turns,
  });
}

/** ~3 characters per token, as the other Haiku calls estimate (lib/intake/haiku.ts). */
export const estTokens = (v: unknown) => Math.ceil(JSON.stringify(v).length / 3);
