// ============================================================================
// TRIP COMPOSER (trip model P4/P5, decision 122; was src/curation/multi.js, spec R46–R52, decision #52).
//
//   runMultiCuration(input) → result      any trip that isn't a round trip to one place: up to 4 stops, each
//                                          searched or their own place; flown out or not (stay-only), home or
//                                          not (one-way), home from anywhere (open-jaw)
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

import { tripStopsOf, ownStaysOf, flyFromOf, tripEndOf } from './stops.js';
import { normalizeFlight, normalizeStay, partySize } from '../curation/normalize.js';
import { mergeCodeshares } from '../curation/codeshare.js';
import { flightFailures, stayFailures, fastestPerDirection, isSoft, softWish, pickable, sleepsUnstated, lowTierText, FLIGHT_TOGGLES, STAY_TOGGLES } from '../curation/checks.js';
import { blockingCheck, countDrops, countStayDrops, relaxStep, expandPerWish, pairLabel, deadEnd } from '../curation/engine.js';
import { localDate, nightsBetween } from '../curation/time.js';
import { effectiveConfig } from '../curation/prefs.js';
import { isNearMiss, missCaveat, closestFlightOk } from '../curation/options.js';
import { multiPlanTrade } from '../curation/tradeoff.js';
import { fmtDuration, fmtMoney, earlyStartMin } from '../curation/time.js';

const SHORTLIST = 10; // per leg (spec R50)

/** A brief as seen from one city: its destination and anchor, for stay checks and labels. */
export function cityBrief(brief, city, places) {
  const c = places.cities[city];
  return { ...brief, destination: { value: city, mark: 'read', ambiguous: null }, anchor: { value: c.anchor || c.name, mark: 'default', said: null } };
}

/**
 * The trip in order, as the search and the composer read it (R49, trip model P5): the flight legs (key out / between
 * / between3… / home, from, to, the day it flies) and every stop (its city, the leg that lands it or its fixed check-in
 * day, its check-out day, own = their own place: no hotel). A hop by land or self-arranged is no leg.
 */
export function briefChain(brief, dates) {
  const stops = tripStopsOf(brief).map((c) => c.value);
  const own = ownStaysOf(brief);
  const o = flyFromOf(brief);
  const end = tripEndOf(brief);
  const changes = (dates && dates.changes) || (dates && dates.change ? [dates.change] : []);
  const legs = [];
  const stays = [];
  stops.forEach((c, i) => {
    const checkIn = i === 0 ? dates.start : changes[i - 1];
    const checkOut = i === stops.length - 1 ? dates.end : changes[i];
    let leg = null;
    if (i === 0 && o) { legs.push({ key: 'out', from: o, to: c, date: dates.start }); leg = legs.length - 1; }
    else if (i > 0 && ((brief.between || [])[i - 1] || {}).mode === 'flight') { legs.push({ key: i === 1 ? 'between' : `between${i}`, from: stops[i - 1], to: c, date: checkIn }); leg = legs.length - 1; }
    stays.push({ city: c, leg, checkIn, checkOut, own: own.has(c), ...(leg === null ? { fixedIn: checkIn } : {}) });
  });
  if (o && end && stops.length) legs.push({ key: 'home', from: stops[stops.length - 1], to: end, date: dates.end });
  return { legs, stays };
}

/** The legs of a trip, in order (R49). A hop by land or self-arranged → no flight there. */
export function multiLegs(brief, dates) {
  return briefChain(brief, dates).legs;
}

const legWindow = (checkIn, checkOut) => ({ check_in: checkIn, check_out: checkOut, nights: nightsBetween(checkIn, checkOut), key: `${checkIn}>${checkOut}` });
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
  // Roadmap #27: a leg kept from an earlier result comes already normalized (its checks run again here).
  const flights = mergeCodeshares(leg.normalized ? leg.normalized.map((f) => ({ ...f, failures: [] })) : leg.raws.map((r) => normalizeFlight(r, brief, config, airports)));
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

/**
 * North-star #6, part 2 (first results): one leg's flights as soon as they are in, judged exactly as
 * runMultiCuration judges them (the trip's own limits, the leg's own soft fallback). Plain code, no call.
 */
export function previewLeg(input, leg) {
  const l = evaluateLeg({ ...input, config: effectiveConfig(input.config, input.brief) }, leg);
  return { flights: l.flights, good: l.good };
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
      byWindow.set(w.key, { window: w, stays: list, good: list.filter((s) => s.failures.length === 0), near: list.filter((s) => isNearMiss(s, brief)) });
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
  // STAY-1: the plans' stays come from the well-rated ones while any fits; the others are listed, and fill in with their rating said.
  const mayPick = pickable(all.flatMap((x) => x.good), brief);
  return {
    city, brief, aside, suspended, mayPick,
    pickFor: (w) => (byWindow.get(w.key) || { good: [] }).good.filter(mayPick),
    windows: all.map((x) => x.window),
    stays: all.flatMap((x) => x.stays),
    good: all.flatMap((x) => x.good),
    goodFor: (w) => (byWindow.get(w.key) || { good: [] }).good,
    nearFor: (w) => { const x = byWindow.get(w.key) || { near: [], good: [] }; return [...x.near, ...x.good.filter((s) => !mayPick(s) && s.rating_tier >= 2 && !sleepsUnstated(s))]; },
  };
}

/** The cheapest good stay for a window, or null. */
const cheapestIn = (stays) => stays.reduce((best, s) => (!best || s.total < best.total ? s : best), null);

/**
 * The chain of steps for Lowest price (R50; trip model P3/P5), in trip order: per stop, its inbound flight's shortlist
 * (or none after a hop by land, or at the start of a stay-only trip) with that window's cheapest stay (none when it is
 * their own place); then the flight home, when there is one. Each option { flight, stay, total }. The beam
 * (src/trip/units.js beamCompose) picks one per step; with no beam, each step's first cheapest (the same pick: steps
 * don't constrain each other once each window comes from its own inbound flight).
 */
export function lowestChain(legs, cities, dates, chain) {
  const shortlist = (l) => [...l.good].sort((a, b) => a.total - b.total || earlyStartMin(a) - earlyStartMin(b)).slice(0, SHORTLIST);
  const steps = [];
  let k = 0;
  for (const st of chain.stays) {
    const city = st.own ? null : cities[k++];
    if (!city && st.leg === null) continue; // their own place, reached by land: nothing to price
    const flights = st.leg === null ? [null] : shortlist(legs[st.leg]);
    const opts = [];
    for (const f of flights) {
      if (!city) { opts.push({ flight: f, stay: null, total: f.total }); continue; }
      const w = legWindow(f ? landing(f) : st.fixedIn, st.checkOut);
      if (w.nights < 1) continue; // a stop with < 1 night is not a plan (AC97)
      const s = cheapestIn(city.pickFor(w));
      if (s) opts.push({ flight: f, stay: s, total: (f ? f.total : 0) + s.total });
    }
    steps.push(opts);
  }
  const into = new Set(chain.stays.map((x) => x.leg).filter((x) => x !== null));
  legs.forEach((l, i) => { if (!into.has(i)) steps.push(shortlist(l).map((f) => ({ flight: f, stay: null, total: f.total }))); });
  return steps;
}

/** The first cheapest option per step (the beam's answer when steps don't constrain each other). */
function firstCheapest(steps) {
  const picks = [];
  for (const st of steps) {
    let best = null;
    for (const o of st) if (!best || o.total < best.total) best = o;
    if (!best) return null;
    picks.push(best);
  }
  return { picks, total: picks.reduce((n, p) => n + p.total, 0) };
}

/** The composer's best (one option per step) as a plan's parts: flights in trip order, stays in trip order, or null. */
function lowestFromChain(best) {
  if (!best) return null;
  // Steps are in trip order and the only flight on a step of its own is the last one (home): flights come in leg order.
  return { flights: best.picks.map((p) => p.flight).filter(Boolean), stays: best.picks.map((p) => p.stay).filter(Boolean), total: best.total };
}

// ---- Decision #65: alternatives for a 2-city trip ---------------------------
// The same idea as one city (options.js), from the per-part offers already
// found (no new calls): a better-hotel version (per city), a fewer-stops or
// faster flight set, then best located to fill. Offers that miss one
// preference check may appear here, never in Lowest price, with a caveat.

const mcStarsOf = (s) => (Number.isFinite(s.stars) ? s.stars : 0);
const mcScoreOf = (s) => (s.review && Number.isFinite(s.review.score10) ? s.review.score10 : -1);
const mc_comfortOrder = (a, b) => mcStarsOf(b) - mcStarsOf(a) || mcScoreOf(b) - mcScoreOf(a) || a.total - b.total;
const windowOf = (s) => legWindow(s.check_in_date, s.check_out_date);

/** Build the 2 alternatives to Lowest price; each { key, label, flights, stays, total, caveats, misses, gain }. */
function multiAlternatives(pick, legs, cities, dates, chain, brief, config, places) {
  const budget = (brief.budget && brief.budget.amount) || null;
  const cityName = (c) => places.cities[c.city].name;
  const legName = (l) => (l.key === 'home' ? 'flight home' : l.round ? 'flights' : `flight to ${places.cities[l.to].name}`);
  const make = (key, label, flights, stays, gain, extraCaveats = []) => {
    const total = flights.reduce((n, f) => n + f.total, 0) + stays.reduce((n, s) => n + s.total, 0);
    const misses = [];
    const caveats = [...extraCaveats];
    for (const f of flights) for (const id of f.failures || []) { misses.push(id); caveats.push(missCaveat(id, f, brief, config)); }
    stays.forEach((s, i) => { for (const id of s.failures || []) { misses.push(id); caveats.push(`${cityName(cities[i])} stay: ${missCaveat(id, s, cities[i].brief, config)}`); } });
    const low = stays.map((s, i) => (!(s.failures || []).length && !cities[i].mayPick(s) ? lowTierText(s) : ''));
    low.forEach((t, i) => { if (t) caveats.push(`${cityName(cities[i])} stay: ${t}`); });
    if (budget && total > budget) caveats.push(`${fmtMoney(total - budget)} over your budget`);
    // Roadmap #2, approved backlog 5: one code-built line against Lowest price, per leg and per city (≤ 3 facts).
    const tradeoff = multiPlanTrade({ flights, stays, total }, pick, { legs: legs.map(legName), cities: cities.map(cityName), anchors: cities.map((c) => c.brief.anchor.value) }, brief);
    return { key, label, multi: true, flights, stays, total, per_person: Math.round(total / partySize(brief)), delta: total - pick.total, gain, caveats, misses, meets: !misses.length && !low.some(Boolean) && !(budget && total > budget), tradeoff };
  };
  const pool = (c, w) => [c.pickFor(w), c.nearFor(w)];
  const best = (lists, rank) => { for (const l of lists) { const x = [...l].sort(rank)[0]; if (x) return x; } return null; };
  const out = [];

  // 1. Better hotel: per city, the most comfortable stay for the same dates.
  {
    const stays = pick.stays.map((base, i) => {
      const s = best(pool(cities[i], windowOf(base)).map((l) => l.filter((x) => mc_comfortOrder(x, base) < 0 && (mcStarsOf(x) > mcStarsOf(base) || mcScoreOf(x) > mcScoreOf(base)))), mc_comfortOrder);
      return s || base;
    });
    if (stays.some((s, i) => s.id !== pick.stays[i].id)) {
      const gain = stays.map((s, i) => (s.id === pick.stays[i].id ? null : `${cityName(cities[i])} ${Number.isFinite(s.stars) ? `${s.stars}★, ` : ''}${mcScoreOf(s) >= 0 ? `${s.review.score10.toFixed(1)}/10` : ''}`.replace(/, $/, ''))).filter(Boolean).join(' · ');
      out.push(make('more_comfort', 'More comfort', pick.flights, stays, gain));
    }
  }

  // 2. Fewer stops, else faster: per flight leg, the fewest stops then the shortest journey;
  //    each city keeps its stay when the new flight lands the same day (else the cheapest there).
  {
    const flightRank = (a, b) => a.stops_max - b.stops_max || a.journey_total_min - b.journey_total_min || a.total - b.total;
    const flightLegs = legs.filter((l) => l.good.length || l.flights.length);
    const lands = new Set(chain.stays.filter((x) => !x.own && x.leg !== null).map((x) => x.leg));
    const chosen = flightLegs.map((l, i) => {
      const base = pick.flights[i];
      const fits = (f) => !lands.has(i) || landing(f) === landing(base); // keep each searched stop's dates
      return best([l.good.filter(fits), l.flights.filter((f) => isNearMiss(f, brief) && fits(f))], flightRank) || base;
    });
    if (chosen.some((f, i) => f.id !== pick.flights[i].id)) {
      const stopsSaved = pick.flights.reduce((n, f) => n + f.stops_max, 0) - chosen.reduce((n, f) => n + f.stops_max, 0);
      const minSaved = pick.flights.reduce((n, f) => n + f.journey_total_min, 0) - chosen.reduce((n, f) => n + f.journey_total_min, 0);
      if (stopsSaved > 0 || minSaved > 0) {
        const fewer = stopsSaved > 0;
        const gain = fewer ? `${stopsSaved} fewer stop${stopsSaved === 1 ? '' : 's'}${minSaved > 0 ? `, ${fmtDuration(minSaved)} less travel` : ''}` : `${fmtDuration(minSaved)} less travel`;
        const extra = !fewer && minSaved < config.plans.fastest_min_saving_min ? [`Only ${fmtDuration(minSaved)} faster in all`] : [];
        out.push(make(fewer ? 'fewer_stops' : 'fastest', fewer ? 'Fewer stops' : 'Fastest', chosen, pick.stays, gain, extra));
      }
    }
  }

  // 3. Best located (fills the list): per city, the closest stay for the same dates.
  if (out.length < 2) {
    const stays = pick.stays.map((base, i) => best(pool(cities[i], windowOf(base)).map((l) => l.filter((x) => x.minutes_to_anchor < base.minutes_to_anchor)), (a, b) => a.minutes_to_anchor - b.minutes_to_anchor || a.total - b.total) || base);
    const key = (p) => p.stays.map((s) => s.id).join('|');
    if (stays.some((s, i) => s.id !== pick.stays[i].id) && !out.some((p) => key(p) === stays.map((s) => s.id).join('|') && p.flights === pick.flights)) {
      const gain = stays.map((s, i) => (s.id === pick.stays[i].id ? null : `${cityName(cities[i])} ${pick.stays[i].minutes_to_anchor - s.minutes_to_anchor} min closer`)).filter(Boolean).join(' · ');
      out.push(make('best_located', 'Best located', pick.flights, stays, gain));
    }
  }
  // 4. Runner-ups (fill): Lowest price with the next cheaper stay in one city, or the next flight home.
  const sig = (p) => `${p.flights.map((f) => f.id).join(',')}|${p.stays.map((s) => s.id).join(',')}`;
  const seen = new Set([sig(pick), ...out.map(sig)]);
  const runners = [];
  pick.stays.forEach((base, i) => {
    for (const s of [...cities[i].pickFor(windowOf(base))].sort((a, b) => a.total - b.total)) {
      if (s.id === base.id) continue;
      const stays = pick.stays.map((x, j) => (j === i ? s : x));
      runners.push(make('other', 'Next lowest price', pick.flights, stays, `the next lowest total, another stay in ${cityName(cities[i])}`));
      break;
    }
  });
  const last = legs.length ? legs[legs.length - 1] : null;
  const home = last && (last.key === 'home' || last.round) ? last : { good: [] };
  const nextHome = [...home.good].sort((a, b) => a.total - b.total).find((f) => f.id !== pick.flights[pick.flights.length - 1].id);
  if (nextHome) runners.push(make('other', 'Next lowest price', [...pick.flights.slice(0, -1), nextHome], pick.stays, `the next lowest total, ${last.round ? 'other round-trip flights' : 'another flight home'}`));
  runners.sort((a, b) => a.total - b.total);
  for (const r of runners) {
    if (out.length >= 2) break;
    if (seen.has(sig(r))) continue;
    seen.add(sig(r));
    r.key = `other_${out.length + 1}`;
    r.runner_up = true;
    out.push(r);
  }
  return out.slice(0, 2);
}

// ---- Decision #65: nothing passes every check (2 cities) -----------------------
// The same narrow rules as one city (options.js buildClosest): a flight may miss
// only a long journey (F2, up to the widest "Allow journeys" row), night hours
// (F4) or mixed airlines with no stated ticketing; every stay must pass. Built
// from the per-part offers already found (no new calls). Each caveat names its
// part ("Flight home: mixed airlines, ...").

const CLOSE_PER_LEG = 5; // per flight leg: the fewest failures, then the cheapest
const CLOSE_STAYS = 2; // per city window: the cheapest stays that pass
const failCount = (xs) => xs.reduce((n, x) => n + (x.failures || []).length, 0);
const byTotal = (a, b) => a.total - b.total;

/** "Mixed airlines, possibly ..." -> "Flight home: mixed airlines, possibly ...". */
export const partCaveat = (part, line) => `${part}: ${line.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`;

/** Each flight leg's flights closest mode may show (passing ones too), the fewest failures first. */
function closestPerLeg(legs, config) {
  return legs.map((l) => l.flights.filter((f) => closestFlightOk(f, config))
    .sort((a, b) => (a.failures || []).length - (b.failures || []).length || byTotal(a, b)).slice(0, CLOSE_PER_LEG));
}

/** Up to 3 closest plans, or [] when a part has no usable offer (the R51 dead end stays). Any number of legs and stops. */
function multiClosest(legs, cities, dates, chain, brief, config, places) {
  const name = (k) => places.cities[k].name;
  const legLabel = (l) => (l.key === 'home' ? 'Flight home' : l.round ? 'Flights' : `Flight to ${name(l.to)}`);
  const per = legs.length > 3 ? 3 : CLOSE_PER_LEG; // the combinations stay in the low thousands
  const usable = closestPerLeg(legs, config).map((u) => u.slice(0, per));
  if (usable.some((u) => !u.length)) return [];
  const staysFor = (city, w) => (w.nights < 1 ? [] : [...city.pickFor(w)].sort(byTotal).slice(0, CLOSE_STAYS));
  // Every combination of one flight per leg, then one stay per searched stop (its window from its own inbound flight).
  let flightSets = [[]];
  for (const u of usable) flightSets = flightSets.flatMap((fs) => u.map((f) => [...fs, f]));
  const combos = [];
  for (const flights of flightSets) {
    let staySets = [[]];
    let k = 0;
    for (const st of chain.stays) {
      if (st.own) continue;
      const city = cities[k++];
      const list = staysFor(city, legWindow(st.leg === null ? st.fixedIn : landing(flights[st.leg]), st.checkOut));
      staySets = staySets.flatMap((ss) => list.map((x) => [...ss, x]));
    }
    for (const stays of staySets) combos.push({ flights, stays, fails: failCount(flights), total: flights.reduce((n, f) => n + f.total, 0) + stays.reduce((n, x) => n + x.total, 0) });
  }
  combos.sort((a, b) => a.fails - b.fails || a.total - b.total);
  const fsig = (x) => x.flights.map((f) => f.id).join(',');
  const sig = (x) => `${fsig(x)}|${x.stays.map((s) => s.id).join(',')}`;
  const budget = (brief.budget && brief.budget.amount) || null;
  const plans = [];
  // Other flights first (the flights are what failed), then other stays.
  for (const pass of [true, false]) {
    for (const c of combos) {
      if (plans.length >= 3) break;
      if (plans.some((p) => sig(p) === sig(c)) || (pass && plans.some((p) => fsig(p) === fsig(c)))) continue;
      const misses = [];
      const caveats = [];
      c.flights.forEach((f, i) => {
        for (const id of f.failures || []) { misses.push(id); caveats.push(partCaveat(legLabel(legs[i]), missCaveat(id, f, brief, config))); }
      });
      if (budget && c.total > budget) caveats.push(`${fmtMoney(c.total - budget)} over your budget`);
      const first = plans.length === 0;
      plans.push({
        key: first ? 'cheapest' : `close_${plans.length + 1}`,
        label: first ? 'Closest' : 'Also close', // never "Lowest price" here: a later option can cost less
        multi: true, closest: true, runner_up: !first,
        flights: c.flights, stays: c.stays, total: c.total, per_person: Math.round(c.total / partySize(brief)),
        caveats: [...new Set(caveats)], misses, meets: false,
      });
    }
  }
  for (const p of plans) p.delta = p.total - plans[0].total;
  return plans;
}

/** Stay windows each city needs, from its inbound flights' landing days (≤ maxWindows, most common first). */
export function cityWindows(legFlights, checkOut, maxWindows, fixedIn) {
  if (fixedIn) return [legWindow(fixedIn, checkOut)];
  const counts = new Map();
  for (const f of legFlights) {
    const w = legWindow(landing(f), checkOut);
    if (w.nights < 1) continue;
    const c = counts.get(w.key) || { w, n: 0 };
    c.n += 1;
    counts.set(w.key, c);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.w.key.localeCompare(b.w.key)).slice(0, maxWindows).map((c) => c.w);
}

/**
 * Run the trip's curation (any shape but a round trip to one place).
 * input = { brief, config, airports, places, now, dates: {start, changes, change, end},
 *           legs: [{ key, from, to, date, raws }],          (briefChain's legs + the search)
 *           cityStays(city, window) → raw stays,            (searched by the orchestrator)
 *           maxWindows, skipRelaxations?,
 *           windows?,                                        (roadmap #27: each searched stop's windows, fixed)
 *           compose? }                                       (trip model: the chain composer for Lowest price)
 * A leg may carry `normalized` (flights from an earlier result) instead of `raws`.
 */
export function runMultiCuration(input) {
  input = { ...input, config: effectiveConfig(input.config, input.brief) }; // Loop 10 (R65)
  const { brief, config, places } = input;
  const chain = briefChain(brief, input.dates);
  const legs = input.legs.map((l) => evaluateLeg(input, l));
  const maxW = input.maxWindows || 2;
  // Decision #65: a leg with no passing flight takes its stay windows from the flights closest mode may show.
  const inbound = (l) => (l.good.length || input.skipRelaxations ? l.good : l.flights.filter((f) => closestFlightOk(f, config)));
  // Roadmap #27: a night shift names the windows it searched (input.windows), so the kept flights' days lead.
  const fixed = Array.isArray(input.windows) ? input.windows : null;
  const searched = chain.stays.filter((x) => !x.own);
  const cities = searched.map((st, k) => evaluateCity(input, st.city, fixed ? fixed[k] || []
    : st.leg !== null ? cityWindows(inbound(legs[st.leg]), st.checkOut, maxW) : cityWindows([], st.checkOut, maxW, st.fixedIn)));
  // Lowest price: the chain composer (input.compose, the beam) or each step's first cheapest.
  const steps = lowestChain(legs, cities, input.dates, chain);
  const pick = lowestFromChain(input.compose ? input.compose(steps) : firstCheapest(steps));

  const name = (k) => places.cities[k].name;
  const notes = [];
  // Soft wishes set aside per part (R50): the note names the leg or the city.
  for (const l of legs) for (const t of l.aside) notes.push({ code: 'soft_aside_leg', toggle: t, from: name(l.from), to: name(l.to) });
  for (const c of cities) for (const t of c.aside) notes.push({ code: 'city_note', city: name(c.city), anchor: c.brief.anchor.value, note: t.startsWith('unstated:') ? { code: 'unstated_ok', wish: t.slice(9) } : { code: 'soft_aside', toggle: t.startsWith('must_haves:') ? 'must_haves' : t, wish: t.startsWith('must_haves:') ? t.slice(11) : undefined, kind: 'stay', walk_min: config.toggles.walkable_max_walk_min, max_min: config.stay_checks.S1_max_minutes_to_anchor } });
  chain.stays.forEach((st, i) => {
    const hop = i > 0 ? (brief.between || [])[i - 1] : null;
    if (hop && hop.mode && hop.mode !== 'flight') notes.push({ code: 'multi_between', mode: hop.mode, from: name(chain.stays[i - 1].city), to: name(st.city), date: st.checkIn });
  });
  // Trip model P5: a stop at their own place (no hotel searched), said once each.
  for (const st of chain.stays) if (st.own) notes.push({ code: 'own_stay', city: name(st.city), nights: nightsBetween(st.checkIn, st.checkOut) });
  const plans = [];
  if (pick) {
    plans.push({
      key: 'cheapest', label: 'Lowest price', multi: true,
      flights: pick.flights, stays: pick.stays, total: pick.total,
      per_person: Math.round(pick.total / partySize(brief)), delta: 0, caveats: [], misses: [],
    });
    if (pick.flights.length && !legs.some((l) => l.round)) notes.push({ code: 'multi_one_way', count: pick.flights.length });
    plans.push(...multiAlternatives(pick, legs, cities, input.dates, chain, brief, config, places));
  }
  // Decision #65: nothing passes every check -> up to 3 closest plans (not inside relaxation trials:
  // they count plans that pass). The blocking part and the "Try this" rows are still computed below.
  let closest = false;
  if (!pick && !input.skipRelaxations) {
    const near = multiClosest(legs, cities, input.dates, chain, brief, config, places);
    if (near.length) { plans.push(...near); closest = true; if (!legs.some((l) => l.round)) notes.push({ code: 'multi_one_way', count: near[0].flights.length }); }
  }

  const parts = [
    ...legs.map((l) => ({ type: 'leg', key: l.key, from: l.from, to: l.to, toName: name(l.to), date: l.date, looked: l.flights.length, passed: l.good.length })),
    ...cities.map((c) => ({ type: 'city', city: c.city, cityName: name(c.city), windows: c.windows.map((w) => w.key), looked: c.stays.length, passed: c.good.length })),
  ];
  const result = {
    multi: true,
    config_version: config.version,
    plans,
    notes,
    closest,
    // R20 for 2 cities: decision #65 builds up to 2 alternatives; fewer only when no other set differs.
    fewer: plans.length && plans.length < 3 && !closest ? [{ code: 'multi_later' }] : [],
    qualified: [],
    over_budget: brief.budget && brief.budget.amount && pick && pick.total > brief.budget.amount ? pick.total - brief.budget.amount : 0,
    parts,
    counts: {
      flights: { looked: legs.reduce((n, l) => n + l.flights.length, 0), passed: legs.reduce((n, l) => n + l.good.length, 0) },
      stays: { looked: cities.reduce((n, c) => n + c.stays.length, 0), passed: cities.reduce((n, c) => n + c.good.length, 0) },
    },
    // STAY-1: what each stay check removed, per source property type (counts only), for the run's log line.
    stay_drops: countStayDrops(cities.flatMap((c) => c.stays)),
    dropped: [
      ...legs.flatMap((l) => countDrops(l.flights, 'flight', config, brief).map((d) => ({ ...d, part: `${name(l.from)} → ${name(l.to)}` }))),
      ...cities.flatMap((c) => countDrops(c.stays, 'stay', config, c.brief).map((d) => ({ ...d, part: name(c.city) }))),
    ],
    set_aside: [...legs.flatMap((l) => l.aside), ...cities.flatMap((c) => c.aside)],
    suspended_toggles: [],
    legs: legs.map((l) => ({ key: l.key, from: l.from, to: l.to, date: l.date, ...(l.round ? { round: true, return_date: l.return_date } : {}), flights: l.flights })),
    cities: cities.map((c) => ({ city: c.city, windows: c.windows, stays: c.stays })),
    blocking: null,
    relaxations: [],
    dead_end: null,
    effective_config: config, // Loop 10 (R65, R68)
  };

  // R51: no plan (or only closest plans) → name the first part with no good option, in trip order.
  if (!plans.length || closest) {
    const order = [];
    let k = 0;
    for (const st of chain.stays) {
      if (st.leg !== null) { const l = legs[st.leg]; order.push({ kind: 'flight', part: l, label: { from: name(l.from), to: name(l.to) } }); }
      if (!st.own) { const c = cities[k++]; order.push({ kind: 'stay', part: c, label: { city: name(c.city) } }); }
    }
    const home = legs.find((l) => l.key === 'home');
    if (home) order.push({ kind: 'flight', part: home, label: { from: name(home.from), to: name(home.to) } });
    const first = order.find((o) => !o.part.good.length) || null;
    if (first) {
      const offers = first.kind === 'flight' ? first.part.flights : first.part.stays;
      const b = first.kind === 'flight' ? brief : first.part.brief;
      const check = blockingCheck(offers, first.kind, config, b);
      result.blocking = { ...(check || { kind: first.kind, check: null, name: '', label: '' }), kind: first.kind, part: first.label };
      if (!input.skipRelaxations) {
        result.relaxations = findMultiRelaxations(input, result.blocking, first.part.suspended);
        if (!result.relaxations.length && !closest) result.dead_end = { ...deadEnd(offers, first.kind, config, b), part: first.label };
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
