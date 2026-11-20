// ============================================================================
// MULTI-CITY CURATION, phase 1 (spec R46–R52, decision #52).
//
//   runMultiCuration(input) → result      (a 2-city trip: out, between, home)
//
// The same checks as a 1-city trip, applied per part:
//   - each flight leg gets F1–F5 on its own (F2 against the fastest on that
//     leg) and its own soft fallback: a soft Nonstop is set aside only for the
//     leg that has no passing nonstop (R50, AC98a);
//   - each city's stays get S1–S5 against that city's anchor, priced for the
//     window its flights give (landing day → the next leg's day, §4 per city);
//   - Lowest price = the cheapest valid combination: for each inbound flight,
//     that flight plus the cheapest good stay for its window; parts add up
//     (the out leg + city 1, the between leg + city 2, the flight home).
// Phase 1 builds Lowest price only. Nothing here calls a provider: the
// orchestrator gives the raw offers per leg and per city window.
// ============================================================================

import { normalizeFlight, normalizeStay, partySize } from './normalize.js';
import { flightFailures, stayFailures, fastestPerDirection, isSoft, softWish, FLIGHT_TOGGLES, STAY_TOGGLES } from './checks.js';
import { blockingCheck, countDrops, relaxStep, expandPerWish, pairLabel, deadEnd } from './engine.js';
import { localDate, nightsBetween } from './time.js';
import { effectiveConfig } from './prefs.js';

const SHORTLIST = 10; // per leg (spec R50)

/** A brief as seen from one city: its destination and anchor, for stay checks and labels. */
export function cityBrief(brief, city, places) {
  const c = places.cities[city];
  return { ...brief, destination: { value: city, mark: 'read', ambiguous: null }, anchor: { value: c.anchor || c.name, mark: 'default', said: null } };
}

/** The legs of a 2-city trip, in order (R49). `between` ground / self → no flight between. */
export function multiLegs(brief, dates) {
  const [c1, c2] = brief.cities.map((c) => c.value);
  const o = brief.origin.value;
  const mode = brief.between[0].mode;
  const legs = [{ key: 'out', from: o, to: c1, date: dates.start }];
  if (mode === 'flight') legs.push({ key: 'between', from: c1, to: c2, date: dates.change });
  legs.push({ key: 'home', from: c2, to: o, date: dates.end });
  return legs;
}

const makeWindow = (checkIn, checkOut) => ({ check_in: checkIn, check_out: checkOut, nights: nightsBetween(checkIn, checkOut), key: `${checkIn}>${checkOut}` });
const landing = (f) => localDate(f.directions[f.directions.length - 1].arr);

/** Soft units of one kind, as in engine.js: a stay wish first lets in stays that don't say, then is set aside. */
function softUnits(brief, names, base) {
  const tg = brief.toggles;
  const units = [];
  for (const n of names) {
    if (n === 'must_haves') {
      for (const i of (tg.must_haves && tg.must_haves.on ? tg.must_haves.items : [])) if (softWish(tg.must_haves, i)) units.push([`unstated:${i}`, `must_haves:${i}`]);
    } else if (isSoft(tg[n])) units.push(n === 'separate_beds' ? ['unstated:separate_beds', 'separate_beds'] : [n]);
  }
  return units.map((u) => u.filter((k) => !base.has(k))).filter((u) => u.length);
}

/** Set aside the fewest soft units so `works(suspended)` holds; else all of them (R22, per part). */
function setAsideFor(brief, names, base, works) {
  const units = softUnits(brief, names, base);
  for (const u of units) {
    for (let k = 1; k <= u.length; k++) {
      const s = new Set([...base, ...u.slice(0, k)]);
      if (works(s)) return { suspended: s, aside: u.slice(0, k) };
    }
  }
  const all = units.flat();
  return { suspended: new Set([...base, ...all]), aside: all };
}

/** One leg: normalize, check, and set aside soft flight toggles for this leg only. */
function evaluateLeg(input, leg) {
  const { brief, config, airports, now } = input;
  const flights = leg.raws.map((r) => normalizeFlight(r, brief, config, airports));
  const fastest = flights.length ? fastestPerDirection(flights) : [];
  const judge = (susp) => {
    for (const f of flights) f.failures = flightFailures(f, { config, brief, now, fastest, suspended: susp });
    return flights.filter((f) => f.failures.length === 0);
  };
  let suspended = new Set(input.suspended || []);
  let good = judge(suspended);
  let aside = [];
  if (flights.length && !good.length) {
    const r = setAsideFor(brief, FLIGHT_TOGGLES, suspended, (s) => judge(s).length > 0);
    suspended = r.suspended;
    aside = r.aside;
    good = judge(suspended);
  }
  return { ...leg, flights, good, aside, suspended };
}

/** One city: stays per window, checked against the city's anchor; soft stay wishes set aside for this city only. */
function evaluateCity(input, city, windows) {
  const { config, now } = input;
  const brief = cityBrief(input.brief, city, input.places);
  const byWindow = new Map();
  const judgeAll = (susp) => {
    byWindow.clear();
    for (const w of windows) {
      const list = (input.cityStays(city, w) || []).map((r) => normalizeStay(r, brief, w));
      for (const s of list) s.failures = stayFailures(s, { config, brief, now, suspended: susp });
      byWindow.set(w.key, { window: w, stays: list, good: list.filter((s) => s.failures.length === 0) });
    }
    return [...byWindow.values()].some((x) => x.good.length > 0);
  };
  let suspended = new Set(input.suspended || []);
  let aside = [];
  const any = windows.some((w) => (input.cityStays(city, w) || []).length > 0);
  if (!judgeAll(suspended) && any) {
    const r = setAsideFor(brief, STAY_TOGGLES, suspended, (s) => judgeAll(s));
    suspended = r.suspended;
    aside = r.aside;
    judgeAll(suspended);
  }
  const all = [...byWindow.values()];
  return {
    city, brief, aside, suspended,
    windows: all.map((x) => x.window),
    stays: all.flatMap((x) => x.stays),
    good: all.flatMap((x) => x.good),
    goodFor: (w) => (byWindow.get(w.key) || { good: [] }).good,
  };
}

/** The cheapest good stay for a window, or null. */
const cheapestIn = (stays) => stays.reduce((best, s) => (!best || s.total < best.total ? s : best), null);

/**
 * Lowest price over every valid combination (R50). Parts are independent once
 * the windows are fixed by the inbound flights, so the minimum is the sum of
 * each part's minimum: (out flight + its city-1 stay) + (between flight or
 * nothing + its city-2 stay) + the cheapest flight home.
 */
function lowestPrice(legs, cities, dates, mode) {
  const shortlist = (l) => [...l.good].sort((a, b) => a.total - b.total).slice(0, SHORTLIST);
  const [out, ...rest] = legs;
  const between = mode === 'flight' ? rest[0] : null;
  const home = rest[rest.length - 1];
  const [city1, city2] = cities;
  const bestPart = (flights, city, checkOut, fixedIn) => {
    let best = null;
    for (const f of flights) {
      const w = makeWindow(fixedIn || landing(f), checkOut);
      if (w.nights < 1) continue; // a city with < 1 night is not a plan (AC97)
      const s = cheapestIn(city.goodFor(w));
      if (s && (!best || f.total + s.total < best.total)) best = { flight: f, stay: s, total: f.total + s.total };
    }
    return best;
  };
  const p1 = bestPart(shortlist(out), city1, dates.change);
  let p2;
  if (between) p2 = bestPart(shortlist(between), city2, dates.end);
  else {
    const s = cheapestIn(city2.goodFor(makeWindow(dates.change, dates.end)));
    p2 = s ? { flight: null, stay: s, total: s.total } : null;
  }
  const f3 = shortlist(home)[0] || null;
  if (!p1 || !p2 || !f3) return null;
  return { flights: [p1.flight, p2.flight, f3].filter(Boolean), stays: [p1.stay, p2.stay], total: p1.total + p2.total + f3.total };
}

/** Stay windows each city needs, from its inbound flights' landing days (≤ maxWindows, most common first). */
export function cityWindows(legFlights, checkOut, maxWindows, fixedIn) {
  if (fixedIn) return [makeWindow(fixedIn, checkOut)];
  const counts = new Map();
  for (const f of legFlights) {
    const w = makeWindow(landing(f), checkOut);
    if (w.nights < 1) continue;
    const c = counts.get(w.key) || { w, n: 0 };
    c.n += 1;
    counts.set(w.key, c);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.w.key.localeCompare(b.w.key)).slice(0, maxWindows).map((c) => c.w);
}

/**
 * Run the 2-city curation.
 * input = { brief, config, airports, places, now, dates: {start, change, end},
 *           legs: [{ key, from, to, date, raws }],          (from multiLegs + the search)
 *           cityStays(city, window) → raw stays,            (searched by the orchestrator)
 *           maxWindows, skipRelaxations? }
 */
export function runMultiCuration(input) {
  input = { ...input, config: effectiveConfig(input.config, input.brief) }; // Loop 10 (R65)
  const { brief, config, places } = input;
  const mode = brief.between[0].mode;
  const legs = input.legs.map((l) => evaluateLeg(input, l));
  const out = legs[0];
  const between = mode === 'flight' ? legs[1] : null;
  const maxW = input.maxWindows || 2;
  const [c1, c2] = brief.cities.map((c) => c.value);
  const city1 = evaluateCity(input, c1, cityWindows(out.good, input.dates.change, maxW));
  const city2 = evaluateCity(input, c2, between ? cityWindows(between.good, input.dates.end, maxW) : cityWindows([], input.dates.end, maxW, input.dates.change));
  const pick = lowestPrice(legs, [city1, city2], input.dates, mode);

  const name = (k) => places.cities[k].name;
  const notes = [];
  // Soft wishes set aside per part (R50): the note names the leg or the city.
  for (const l of legs) for (const t of l.aside) notes.push({ code: 'soft_aside_leg', toggle: t, from: name(l.from), to: name(l.to) });
  for (const c of [city1, city2]) for (const t of c.aside) notes.push({ code: 'city_note', city: name(c.city), anchor: c.brief.anchor.value, note: t.startsWith('unstated:') ? { code: 'unstated_ok', wish: t.slice(9) } : { code: 'soft_aside', toggle: t.startsWith('must_haves:') ? 'must_haves' : t, wish: t.startsWith('must_haves:') ? t.slice(11) : undefined, kind: 'stay', walk_min: config.toggles.walkable_max_walk_min, max_min: config.stay_checks.S1_max_minutes_to_anchor } });
  if (mode !== 'flight') notes.push({ code: 'multi_between', mode, from: name(c1), to: name(c2), date: input.dates.change });
  const plans = [];
  if (pick) {
    plans.push({
      key: 'cheapest', label: 'Lowest price', multi: true,
      flights: pick.flights, stays: pick.stays, total: pick.total,
      per_person: Math.round(pick.total / partySize(brief)), delta: 0,
    });
    notes.push({ code: 'multi_one_way', count: pick.flights.length });
  }

  const parts = [
    ...legs.map((l) => ({ type: 'leg', key: l.key, from: l.from, to: l.to, toName: name(l.to), date: l.date, looked: l.flights.length, passed: l.good.length })),
    ...[city1, city2].map((c) => ({ type: 'city', city: c.city, cityName: name(c.city), windows: c.windows.map((w) => w.key), looked: c.stays.length, passed: c.good.length })),
  ];
  const result = {
    multi: true,
    config_version: config.version,
    plans,
    notes,
    // R20 for 2 cities: the other plan types aren't built yet (multi-city.md §A4).
    fewer: plans.length ? [{ code: 'multi_later' }] : [],
    qualified: [],
    over_budget: brief.budget && brief.budget.amount && pick && pick.total > brief.budget.amount ? pick.total - brief.budget.amount : 0,
    parts,
    counts: {
      flights: { looked: legs.reduce((n, l) => n + l.flights.length, 0), passed: legs.reduce((n, l) => n + l.good.length, 0) },
      stays: { looked: city1.stays.length + city2.stays.length, passed: city1.good.length + city2.good.length },
    },
    dropped: [
      ...legs.flatMap((l) => countDrops(l.flights, 'flight', config, brief).map((d) => ({ ...d, part: `${name(l.from)} → ${name(l.to)}` }))),
      ...[city1, city2].flatMap((c) => countDrops(c.stays, 'stay', config, c.brief).map((d) => ({ ...d, part: name(c.city) }))),
    ],
    set_aside: [...legs.flatMap((l) => l.aside), ...city1.aside, ...city2.aside],
    suspended_toggles: [],
    legs: legs.map((l) => ({ key: l.key, from: l.from, to: l.to, date: l.date, flights: l.flights })),
    cities: [city1, city2].map((c) => ({ city: c.city, windows: c.windows, stays: c.stays })),
    blocking: null,
    relaxations: [],
    dead_end: null,
    effective_config: config, // Loop 10 (R65, R68)
  };

  // R51: no plan → name the first part with no good option, in trip order.
  if (!plans.length) {
    const order = [
      { kind: 'flight', part: out, label: { from: name(out.from), to: name(out.to) } },
      { kind: 'stay', part: city1, label: { city: name(c1) } },
      ...(between ? [{ kind: 'flight', part: between, label: { from: name(between.from), to: name(between.to) } }] : []),
      { kind: 'stay', part: city2, label: { city: name(c2) } },
      { kind: 'flight', part: legs[legs.length - 1], label: { from: name(legs[legs.length - 1].from), to: name(legs[legs.length - 1].to) } },
    ];
    const first = order.find((o) => !o.part.good.length) || null;
    if (first) {
      const offers = first.kind === 'flight' ? first.part.flights : first.part.stays;
      const b = first.kind === 'flight' ? brief : first.part.brief;
      const check = blockingCheck(offers, first.kind, config, b);
      result.blocking = { ...(check || { kind: first.kind, check: null, name: '', label: '' }), kind: first.kind, part: first.label };
      if (!input.skipRelaxations) {
        result.relaxations = findMultiRelaxations(input, result.blocking, first.part.suspended);
        if (!result.relaxations.length) result.dead_end = { ...deadEnd(offers, first.kind, config, b), part: first.label };
      }
    }
  }
  return result;
}

/** R8 for a 2-city trip (R51): the existing relaxations, tried on the whole trip, singles then pairs. */
export function findMultiRelaxations(input, blocking, suspended = new Set()) {
  const { brief, config } = input;
  const steps = expandPerWish(config.relaxations, brief, suspended).filter((r) => !blocking || r.applies_to === blocking.kind);
  const run = (b, c) => runMultiCuration({ ...input, brief: b, config: c, skipRelaxations: true });
  const rank = (a, b) => b.plans - a.plans || a.from - b.from;
  const anchor = (label) => label.replace('{anchor}', blocking && blocking.part && blocking.part.city ? blocking.part.city : brief.anchor.value);
  const singles = [];
  for (const r of steps) {
    const st = relaxStep(r, brief, config, suspended);
    if (!st) continue;
    const res = run(st.brief, st.config);
    if (res.plans.length) singles.push({ id: r.id, label: anchor(st.label), plans: res.plans.length, from: res.plans[0].total, apply: st.apply });
  }
  if (singles.length) return singles.sort(rank).slice(0, 3);
  const pairs = [];
  for (let i = 0; i < steps.length; i++) {
    for (let j = i + 1; j < steps.length; j++) {
      const a = relaxStep(steps[i], brief, config, suspended);
      if (!a) continue;
      const b = relaxStep(steps[j], a.brief, a.config, suspended);
      if (!b || b.touches === a.touches) continue;
      const res = run(b.brief, b.config);
      if (res.plans.length) pairs.push({ id: `${steps[i].id}+${steps[j].id}`, ids: [steps[i].id, steps[j].id], label: anchor(pairLabel(a.label, b.label)), plans: res.plans.length, from: res.plans[0].total, apply: { all: [a.apply, b.apply] } });
    }
  }
  return pairs.sort(rank).slice(0, 3);
}
