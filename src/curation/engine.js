// ============================================================================
// THE CURATION ENGINE — the one place where a search becomes ≤ 3 plans.
//
//   runCuration(input) → result
//
//   1. Normalize every raw offer into one shape           (normalize.js)
//   2. Run the 5 flight + 5 stay checks and the toggles   (checks.js)
//      - Stays are priced per stay window: from the day the outbound
//        flight lands to the day the return leaves (spec §4, AC32).
//      - Soft wishes (R22): a soft toggle ("nonstop if possible", or one we
//        guessed, like "no red-eyes" → No overnight flights) that rules out
//        every flight (or leaves no plan, for stays) is set aside, the fewest
//        needed, each with a note (spec §3.3, AC28a, AC38a, AC48–AC50).
//   3. Pick Cheapest good + ≤ 2 of Fastest, Best located,
//      More comfort, and say why any type is missing      (pick.js)
//   4. Live check on the shortlist (if a live source is given):
//      apply the new prices once and re-pick (AC20); if the live source
//      failed, say so and keep the cached prices (AC24).
//   5. Count what was dropped, per check, for "How we picked" (R9, AC23).
//   6. If nothing passed: name the blocking check (never a set-aside wish) and
//      find ≤ 3 one-tap relaxations, each with its plan count and starting
//      price; if no single change works, pairs of changes (R8, R23–R24). If
//      nothing works, say what the offers fail instead (the R23 line).
//
// Everything here is plain code: no LLM decides a price, a check or a plan.
// ============================================================================

import { normalizeFlight, normalizeStay, stayWindow, briefWindow } from './normalize.js';
import { mergeCodeshares } from './codeshare.js';
import { walkLimit, walkCeiling, flightFailures, stayFailures, asideStayCheck, fastestPerDirection, checkLabel, checkShortName, failName, isSoft, softWish, pickable, sleepsUnstated, wishName, wishIf, F3_CAUSE_ORDER, F3_CAUSE_NAMES, FLIGHT_TOGGLES, STAY_TOGGLES } from './checks.js';
import { pickPlans } from './pick.js';
import { effectiveConfig, loosens } from './prefs.js';
import { styleWant, styleFirm, styleFits, styleRank, stylePlural, notKindText } from './style.js';
import { buildCandidates, plansWithAlternatives, isNearMiss, buildClosest, missCaveat } from './options.js';

/**
 * Flights in another cabin than the search's (decision #65 upgrade pool, #73 cabin
 * choice): normalized and judged by the same flight checks, against the main
 * search's fastest journeys (F2) and its set-aside wishes, each with its stay
 * window and cabin. Plain code, no call.
 */
export function judgeCabinFlights(raws, { brief, config, airports, now, fastest, suspended, cabin }) {
  const flights = mergeCodeshares(raws.map((r) => normalizeFlight(r, brief, config, airports)));
  const fast = fastest || fastestPerDirection(flights);
  const ctx = { config, brief, now, fastest: fast, suspended: suspended || new Set() };
  for (const f of flights) { f.failures = flightFailures(f, ctx); f.fastest_journey_min = fast; f.stay_window = stayWindow(f, brief); f.cabin = cabin; }
  return flights;
}

/**
 * North-star #6, part 2 (first results): the flights alone, as soon as they are in and before the
 * hotels. The same normalizing, flight checks and soft flight wishes set aside (R22) as runCuration's
 * steps 1–2, so the flights that pass here are the ones the Flights step lists once the plans land.
 * Plain code, no call. → { flights (every one, with its failures), good (those that pass) }.
 */
export function previewFlights(input) {
  const config = effectiveConfig(input.config, input.brief);
  const { brief, airports, now } = input;
  const flights = mergeCodeshares(input.flights.map((r) => normalizeFlight(r, brief, config, airports)));
  const fastest = fastestPerDirection(flights);
  for (const f of flights) f.fastest_journey_min = fastest;
  const judge = (susp) => {
    const ctx = { config, brief, now, fastest, suspended: susp };
    for (const f of flights) f.failures = flightFailures(f, ctx);
    return flights.filter((f) => f.failures.length === 0);
  };
  let good = judge(new Set());
  if (flights.length && !good.length) {
    // As runCuration: each soft flight wish alone, in order (the first that works wins), else all of them.
    const units = FLIGHT_TOGGLES.filter((n) => isSoft(brief.toggles && brief.toggles[n]));
    const one = units.find((u) => judge(new Set([u])).length > 0);
    good = judge(new Set(one ? [one] : units));
  }
  return { flights, good };
}

/** Steps 1–3 for one set of raw offers. Returns the intermediate state. */
function evaluate(input, rawFlights, suspended) {
  const { brief, config, airports, now } = input;
  const flights = mergeCodeshares(rawFlights.map((r) => normalizeFlight(r, brief, config, airports)));
  const fastest = fastestPerDirection(flights);
  // R45: each flight keeps the fastest journey per direction, so a plan built
  // with "Allow journeys up to 2× the fastest" can say how far over the usual limit it is.
  for (const f of flights) f.fastest_journey_min = fastest;

  const judge = (susp) => {
    const ctx = { config, brief, now, fastest, suspended: susp };
    for (const f of flights) f.failures = flightFailures(f, ctx);
    return flights.filter((f) => f.failures.length === 0);
  };

  // Soft wishes that rule out everything are set aside by runCuration (R22).
  const goodFlights = judge(suspended);

  // Stays are searched and priced per stay window: landing date → return
  // departure date of each flight (spec §4 Stay dates, AC32). Flights landing
  // on the same day share one search. `input.searchStays(window)` returns raw
  // stays for those dates; with only `input.stays`, the same raw stays are
  // re-priced for each window.
  for (const f of flights) f.stay_window = stayWindow(f, brief);
  const byWindow = new Map();
  const staysIn = (w) => {
    if (!byWindow.has(w.key)) {
      const raws = w.nights < 1 ? [] : input.searchStays ? input.searchStays(w) : input.stays;
      const list = raws.map((r) => normalizeStay(r, brief, w));
      const stayCtx = { config, brief, now, suspended };
      for (const st of list) {
        st.failures = stayFailures(st, stayCtx);
        // RESORT-2: what a stay let in on a resort trip misses, in words (its card and plan say it).
        const not = notKindText(st, brief);
        const missed = [...(not ? [not] : []), ...(st.missed || []).filter((id) => id !== 'T_stay_style').map((id) => missCaveat(id, st, brief, config))];
        if (missed.length) st.missed_text = missed;
      }
      byWindow.set(w.key, { stays: list, good: list.filter((st) => st.failures.length === 0), near: list.filter((st) => isNearMiss(st, brief)) });
    }
    return byWindow.get(w.key);
  };
  const goodStaysFor = (f) => staysIn(f.stay_window).good;

  // RESORT-1: the plans come from the stays of the kind they want while any passes (a soft wish or the AI's assumption
  // included), else from the closest to it, else from all. The page's own list of good stays keeps every one of them.
  // STAY-1: and from the well-rated ones while any fits: a lower rated or unscored stay is listed, never pre-picked.
  const want = styleWant(brief);
  const allGood = [...new Set(goodFlights.map((f) => staysIn(f.stay_window)))].flatMap((w) => w.good);
  const mayPick = pickable(allGood, brief);
  const top = want ? Math.max(0, ...allGood.filter(mayPick).map((s) => styleRank(s, want.kind))) : 0;
  const ofKind = (list) => (top > 0 ? list.filter((s) => styleRank(s, want.kind) === top) : list);
  const lower = (s) => s.failures.length === 0 && !mayPick(s);
  const picked = pickPlans(goodFlights, (f) => goodStaysFor(f).filter(mayPick), brief, config);

  // Decision #65: every candidate alternative (preferences, not gates), and a
  // better-cabin pool when the extra search was made. Lowest price stays from
  // offers that passed every check; the rest fill the list up to 3.
  let upgrade = null;
  if (input.upgradeFlights && input.upgradeFlights.length) {
    const ids = new Set(flights.map((f) => f.id));
    const ups = judgeCabinFlights(input.upgradeFlights.map((r) => (ids.has(r.id) ? { ...r, id: `up:${r.id}` } : r)), { brief, config, airports, now, fastest, suspended, cabin: input.upgradeCabin });
    upgrade = { cabin: input.upgradeCabin, flights: ups, good: ups.filter((f) => f.failures.length === 0), near: ups.filter((f) => isNearMiss(f, brief)) };
  }
  let candidates = [];
  if (picked.plans.length) {
    const cheapest = picked.plans[0];
    candidates = buildCandidates({
      cheapest, brief, config, upgrade,
      flights: { good: goodFlights, near: flights.filter((f) => isNearMiss(f, brief)) },
      stays: (f) => { const w = staysIn(f.stay_window); return { ...w, good: w.good.filter(mayPick), near: ofKind([...w.near, ...w.good.filter((s) => lower(s) && s.rating_tier >= 2 && !sleepsUnstated(s))]) }; },
      lower,
    });
    picked.plans = plansWithAlternatives(cheapest, candidates, brief, []);
    if (picked.plans.length >= 3) picked.fewer = [];
  }
  // "How we picked" and the no-plan view count stays in one window: the one
  // the plans use, else the most common one among the flights, else the trip dates.
  const main = picked.plans.length ? picked.plans[0].flight.stay_window : commonWindow(goodFlights.length ? goodFlights : flights) || briefWindow(brief);
  const { stays, good: goodStays } = staysIn(main);
  return { flights, stays, goodFlights, goodStays, goodStaysFor, staysIn, fastest, picked, suspended, candidates, upgrade };
}

/** The stay window most flights share (earliest wins ties); null with no flights. */
function commonWindow(flights) {
  const counts = new Map();
  for (const f of flights) {
    const c = counts.get(f.stay_window.key) || { w: f.stay_window, n: 0 };
    c.n += 1;
    counts.set(f.stay_window.key, c);
  }
  const ranked = [...counts.values()].sort((a, b) => b.n - a.n || a.w.key.localeCompare(b.w.key));
  return ranked.length ? ranked[0].w : null;
}

/** Apply live quotes to the shortlisted flights. Returns new raw flights and the price changes. */
function applyLiveQuotes(rawFlights, state, quotes) {
  const shortlist = new Set(state.picked.plans.map((p) => p.flight.id));
  const changes = [];
  const updated = rawFlights.map((raw) => {
    if (!shortlist.has(raw.id) || !quotes[raw.id]) return raw;
    const q = quotes[raw.id];
    const next = { ...raw, ...q, price_type: 'live_quote' };
    const before = state.flights.find((f) => f.id === raw.id);
    changes.push({ id: raw.id, before_total: before.total, raw: next });
    return next;
  });
  return { updated, changes };
}

/**
 * RESORT-2: every stay check's drops over the windows of this run, counts only: { looked, passed, checks: { S2: 5, … },
 * types: { S4: { Hostels: 3 } } } (a stay that fails two checks counts under both). STAY-1: per source property type too.
 */
export function countStayDrops(stays) {
  const out = { looked: 0, passed: 0, checks: {}, types: {} };
  for (const s of stays) {
    out.looked += 1;
    if (!s.failures.length) out.passed += 1;
    const type = (typeof s.type === 'string' && s.type.replace(/[^A-Za-z -]/g, '').trim().replace(/[ -]+/g, '_').slice(0, 30)) || 'missing';
    for (const id of s.failures) {
      out.checks[id] = (out.checks[id] || 0) + 1;
      const t = (out.types[id] = out.types[id] || {});
      t[type] = (t[type] || 0) + 1;
    }
  }
  return out;
}
function stayDropCounts(state) {
  return countStayDrops([...new Set(state.flights.map((f) => state.staysIn(f.stay_window)))].flatMap((w) => w.stays));
}
const mostFirst = (o) => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
/** The one log line: "stay checks: looked=8 passed=0 S4=5(Hostels:3,Guesthouses:2) S3=1(Hotels:1)". Types and counts only. */
export const stayDropsLine = (d) => `stay checks: looked=${d.looked} passed=${d.passed}${mostFirst(d.checks).map(([id, n]) => ` ${id}=${n}${d.types && d.types[id] ? `(${mostFirst(d.types[id]).map(([t, k]) => `${t}:${k}`).join(',')})` : ''}`).join('')}`;

/**
 * NOPLAN-1: the one log line for flights, counts only: "flight checks: looked=2 passed=0 F1=2 F3=1(too_short:1)".
 * A flight that fails two checks counts under both; F3 by its cause.
 */
export function flightDropsLine(flights) {
  const checks = {};
  const causes = {};
  for (const f of flights || []) for (const id of f.failures || []) {
    checks[id] = (checks[id] || 0) + 1;
    if (id === 'F3' && f.f3_cause) causes[f.f3_cause] = (causes[f.f3_cause] || 0) + 1;
  }
  const passed = (flights || []).filter((f) => !(f.failures || []).length).length;
  return `flight checks: looked=${(flights || []).length} passed=${passed}${mostFirst(checks).map(([id, n]) => ` ${id}=${n}${id === 'F3' && Object.keys(causes).length ? `(${mostFirst(causes).map(([c, k]) => `${c}:${k}`).join(',')})` : ''}`).join('')}`;
}

/** Count each dropped offer under its first failing check (R9). */
export function countDrops(offers, kind, config, brief) {
  const counts = new Map();
  const byId = new Map();
  for (const o of offers) {
    if (o.failures.length === 0) continue;
    const id = o.failures[0];
    counts.set(id, (counts.get(id) || 0) + 1);
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(o);
  }
  return [...counts.entries()].map(([id, count]) => ({ kind, check: id, label: dropLabel(id, byId.get(id), config, brief, kind), count }));
}

/**
 * The How we picked label for one check. Two Loop 4 refinements:
 *   F3 is split by cause (R28): "Flights: risky connection: 3 may be on separate
 *   tickets (mixed airlines), 1 airport change, 1 too short, 2 over 5 h".
 *   A wish the source doesn't state names the source (R25): "Stays: LiteAPI
 *   doesn't say if they allow pets".
 */
function dropLabel(id, offers, config, brief, kind) {
  if (id === 'F3') {
    const n = new Map();
    for (const o of offers) n.set(o.f3_cause, (n.get(o.f3_cause) || 0) + 1);
    return `Flights: risky connection: ${F3_CAUSE_ORDER.filter((c) => n.has(c)).map((c) => `${n.get(c)} ${c === 'too_long' && config.flight_checks.F3_max_layover_min !== 300 ? `over ${config.flight_checks.F3_max_layover_min / 60} h` : F3_CAUSE_NAMES[c]}`).join(', ')}`;
  }
  if (id.startsWith('T_unstated:')) {
    const sources = [...new Set(offers.map((o) => o.source))];
    const who = sources.length === 1 ? sources[0] : 'The source';
    return `Stays: ${who} doesn't say if ${wishIf(id.slice(11))}`;
  }
  return checkLabel(id, config, brief, kind);
}

/** Which check ruled out every flight (or stay)? The one most offers fail; toggles win ties. */
export function blockingCheck(offers, kind, config, brief) {
  const counts = new Map();
  for (const o of offers) for (const id of o.failures) counts.set(id, (counts.get(id) || 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || (b[0].startsWith('T_') ? 1 : 0) - (a[0].startsWith('T_') ? 1 : 0));
  if (ranked.length === 0) return null;
  const id = ranked[0][0];
  return { kind, check: id, name: checkShortName(id, config, brief), label: checkLabel(id, config, brief, kind) };
}

/** Set a dotted config path on a deep copy ("stay_checks.S1_max_minutes_to_anchor"). */
function withConfig(config, changes) {
  const copy = JSON.parse(JSON.stringify(config));
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split('.');
    let o = copy;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys[keys.length - 1]] = value;
  }
  return copy;
}

/**
 * The config after the threshold relaxations the traveler tapped ("Try this").
 * Takes relaxation ids, not values, so a client can only ask for changes the
 * PM's config already offers. Toggle relaxations live in the brief instead.
 */
export function configWithRelaxations(config, ids = []) {
  let out = config;
  for (const id of ids) {
    const r = config.relaxations.find((x) => x.id === id);
    if (r && r.set) out = withConfig(out, r.set);
  }
  return out;
}

/**
 * One relaxation applied to a brief and config, or null when it can't apply
 * (its toggle is off, or already set aside for this run). Returns the changed
 * input, its label and what the page sends back to apply it.
 */
export function relaxStep(r, brief, config, suspended) {
  if (r.turn_off_toggle) {
    const t = brief.toggles[r.turn_off_toggle];
    // A set-aside soft wish already isn't checked: turning it off changes nothing (R23).
    if (!t || !t.on || suspended.has(r.turn_off_toggle)) return null;
    return { brief: { ...brief, toggles: { ...brief.toggles, [r.turn_off_toggle]: { ...t, on: false } } }, config, label: r.label, apply: { turn_off_toggle: r.turn_off_toggle }, touches: r.turn_off_toggle };
  }
  if (r.lower_toggle) {
    // "Allow 3★ and up" for a 4★ class (AC38b): one step down, never below 1★.
    const t = brief.toggles[r.lower_toggle];
    if (!t || !t.on || !(t.min_stars > 1) || suspended.has(r.lower_toggle)) return null;
    const value = { min_stars: t.min_stars - 1 };
    return { brief: { ...brief, toggles: { ...brief.toggles, [r.lower_toggle]: { ...t, ...value } } }, config, label: r.label.replace('{stars}', String(value.min_stars)), apply: { set_toggle: r.lower_toggle, value }, touches: r.lower_toggle };
  }
  if (r.set) {
    // R65: offered only when it loosens the run's own value (a trip that already allows 8 h never sees "up to 6 h").
    if (!Object.entries(r.set).some(([path, v]) => loosens(config, path, v))) return null;
    const looser = Object.fromEntries(Object.entries(r.set).filter(([path, v]) => loosens(config, path, v)));
    return { brief, config: withConfig(config, looser), label: r.label, apply: { set: r.set }, touches: Object.keys(r.set)[0] };
  }
  if (r.widen_walk) {
    // R61: "Allow up to a 30 min walk from Chiado": the trip's walk limit up to
    // its fallback ceiling (2 ×, at most 45). Nothing to offer when a set-aside
    // soft Walkable already allows that much.
    const t = brief.toggles.walkable;
    if (!t || !t.on || t.transit_ok) return null;
    const own = walkLimit(brief, config);
    const to = walkCeiling(own, config);
    if (to <= walkLimit(brief, config, suspended)) return null;
    const value = { max_walk_min: to };
    return { brief: { ...brief, toggles: { ...brief.toggles, walkable: { ...t, ...value } } }, config, label: r.label.replace('{walk}', String(to)), apply: { set_toggle: 'walkable', value }, touches: 'walkable', prefer: r.prefer || 0 };
  }
  if (r.set_toggle_value) {
    // R61: "Allow up to a 30 min walk", "Allow stays up to 30 min by transit".
    // Walkable stays on, so the page still shows the walk. A set-aside soft
    // Walkable still checks the fallback walk, so these rows apply to it too.
    const { toggle: name, value } = r.set_toggle_value;
    const t = brief.toggles[name];
    if (!t || !t.on) return null;
    if (Object.entries(value).every(([k, v]) => t[k] === v)) return null;
    return { brief: { ...brief, toggles: { ...brief.toggles, [name]: { ...t, ...value } } }, config, label: r.label, apply: { set_toggle: name, value }, touches: name, prefer: r.prefer || 0 };
  }
  if (r.allow_unstated) {
    // R25 / §9 Q9: "Include stays that don't say if <wish_if>": not stated passes, "no" still fails.
    const name = r.toggle;
    const t = brief.toggles[name];
    const allowed = t.unstated_ok || [];
    if (!t || !t.on || allowed.includes(r.allow_unstated) || suspended.has(`unstated:${r.allow_unstated}`)) return null;
    const value = { unstated_ok: [...allowed, r.allow_unstated] };
    return { brief: { ...brief, toggles: { ...brief.toggles, [name]: { ...t, ...value } } }, config, label: r.label, apply: { set_toggle: name, value }, touches: `wish:${r.allow_unstated}` };
  }
  if (r.drop_wish) {
    // "Don't require <wish>" for a must-have item (the must-have twin of "Any bed setup").
    const t = brief.toggles.must_haves;
    if (!t || !t.on || !(t.items || []).includes(r.drop_wish)) return null;
    const items = t.items.filter((i) => i !== r.drop_wish);
    const value = { items, on: items.length > 0 };
    return { brief: { ...brief, toggles: { ...brief.toggles, must_haves: { ...t, ...value } } }, config, label: r.label, apply: { set_toggle: 'must_haves', value }, touches: `wish:${r.drop_wish}` };
  }
  return null;
}

/**
 * Config relaxations marked `per_wish` become one row per required stay wish
 * (R25): "Include stays that don't say if they allow pets", "Don't require pets".
 */
export function expandPerWish(relaxations, brief, suspended) {
  const out = [];
  for (const r of relaxations) {
    if (!r.per_wish) { out.push(r); continue; }
    const wishes = [];
    const sb = brief.toggles.separate_beds;
    if (sb && sb.on && !suspended.has('separate_beds')) wishes.push({ wish: 'separate_beds', toggle: 'separate_beds' });
    const mh = brief.toggles.must_haves;
    if (mh && mh.on && !suspended.has('must_haves')) for (const i of mh.items || []) if (!suspended.has(`must_haves:${i}`)) wishes.push({ wish: i, toggle: 'must_haves' });
    for (const { wish, toggle } of wishes) {
      const label = r.label.replace('{wish_if}', wishIf(wish)).replace('{wish}', wishName(wish)); // R53: "if they allow pets"
      if (r.per_wish === 'unstated') out.push({ id: `unstated:${wish}`, applies_to: 'stay', label, allow_unstated: wish, toggle });
      if (r.per_wish === 'drop' && toggle === 'must_haves') out.push({ id: `drop:${wish}`, applies_to: 'stay', label, drop_wish: wish });
    }
  }
  return out;
}

/** "Allow connections up to 6 h" + "Allow flights at any hour" → "Allow connections up to 6 h and flights at any hour". */
export function pairLabel(a, b) {
  const second = b.replace(/^Allow /, '');
  return `${a} and ${second[0].toLowerCase()}${second.slice(1)}`;
}

/**
 * R8: try each relaxation for the blocking kind; keep the ones that produce
 * plans (≤ 3). If none does, try pairs of them (R24): fewest changes first,
 * then the most plans, then the lowest price. Each try is a full curation
 * run on the same offers, so no search is repeated and nothing is spent.
 */
export function findRelaxations(input, blocking, suspended = new Set()) {
  const { brief, config } = input;
  const anchor = (label) => label.replace('{anchor}', brief.anchor.value);
  const steps = expandPerWish(config.relaxations, brief, suspended).filter((r) => !blocking || r.applies_to === blocking.kind);
  const run = (b, c) => runCuration({ ...input, brief: b, config: c, liveCheck: null, skipRelaxations: true });
  // `prefer` (config): the change closest to what was asked comes first (R61: a longer walk before transit).
  const rank = (a, b) => (b.prefer || 0) - (a.prefer || 0) || b.plans - a.plans || a.from - b.from;

  const singles = [];
  for (const r of steps) {
    const st = relaxStep(r, brief, config, suspended);
    if (!st) continue;
    const res = run(st.brief, st.config);
    if (res.plans.length > 0) singles.push({ id: r.id, label: anchor(st.label), plans: res.plans.length, from: res.plans[0].total, apply: st.apply, ...(st.prefer ? { prefer: st.prefer } : {}) });
  }
  if (singles.length) return singles.sort(rank).slice(0, 3);

  const pairs = [];
  for (let i = 0; i < steps.length; i++) {
    for (let j = i + 1; j < steps.length; j++) {
      const a = relaxStep(steps[i], brief, config, suspended);
      if (!a) continue;
      const b = relaxStep(steps[j], a.brief, a.config, suspended);
      if (!b || b.touches === a.touches) continue; // two changes to the same toggle or threshold aren't a pair
      const res = run(b.brief, b.config);
      if (res.plans.length > 0) {
        pairs.push({ id: `${steps[i].id}+${steps[j].id}`, ids: [steps[i].id, steps[j].id], label: anchor(pairLabel(a.label, b.label)), plans: res.plans.length, from: res.plans[0].total, apply: { all: [a.apply, b.apply] } });
      }
    }
  }
  return pairs.sort(rank).slice(0, 3);
}

/** R23: what the offers of the blocking kind fail, each check with its count (every failure counted). */
export function deadEnd(offers, kind, config, brief) {
  const counts = new Map();
  for (const o of offers) for (const id of o.failures) counts.set(id, (counts.get(id) || 0) + 1);
  const fails = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ check: id, name: failName(id, config, brief), count }));
  return { kind, count: offers.length, fails };
}

/**
 * Run the whole curation for one search.
 * input = { brief, flights: raw[], stays: raw[], config, airports, now (ms),
 *           liveCheck: null | { status: 'ok', source, quotes: { offerId: partialRaw } }
 *                           | { status: 'failed', source } }
 */
export function runCuration(input) {
  // Loop 10 (R65): the trip's own limits over the config defaults, once per run.
  input = { ...input, config: effectiveConfig(input.config, input.brief) };
  const notes = [];
  let rawFlights = input.flights;
  // Soft wishes set aside for this run (R22). Kept across the live-check re-pick.
  let base = new Set();
  let state = evaluate(input, rawFlights, base);
  const stayDrops = stayDropCounts(state); // RESORT-2: what each check dropped before anything was set aside
  const aside = [];
  // Set aside the fewest soft toggles of one kind: each alone in §3.3 order
  // (the first that works wins), else all of them. Hard toggles never move.
  // Each soft wish is a unit of steps, tried in order: a stay wish first lets
  // in stays that don't say ("unstated:<wish>", R25), then is set aside.
  const unitsFor = (names) => {
    const tg = input.brief.toggles;
    const units = [];
    for (const n of names) {
      if (n === 'must_haves') {
        for (const i of (tg.must_haves && tg.must_haves.on ? tg.must_haves.items : [])) if (softWish(tg.must_haves, i)) units.push([`unstated:${i}`, `must_haves:${i}`]);
      } else if (isSoft(tg[n])) units.push(n === 'separate_beds' ? ['unstated:separate_beds', 'separate_beds'] : [n]);
    }
    return units.map((u) => u.filter((k) => !base.has(k))).filter((u) => u.length);
  };
  const setAside = (names, works) => {
    const units = unitsFor(names);
    if (!units.length) return;
    for (const u of units) {
      for (let k = 1; k <= u.length; k++) {
        const steps = u.slice(0, k);
        const trial = evaluate(input, rawFlights, new Set([...base, ...steps]));
        if (works(trial)) { state = trial; base = new Set([...base, ...steps]); aside.push(...steps); return; }
      }
    }
    // Nothing works even with all of them aside: they stay aside, and R8 runs on the hard checks (R22, R23).
    const all = units.flat();
    state = evaluate(input, rawFlights, new Set([...base, ...all]));
    base = new Set([...base, ...all]);
    aside.push(...all);
  };
  if (state.flights.length > 0 && state.goodFlights.length === 0) setAside(FLIGHT_TOGGLES, (t) => t.goodFlights.length > 0);
  if (state.goodFlights.length > 0 && state.picked.plans.length === 0) setAside(STAY_TOGGLES, (t) => t.picked.plans.length > 0);
  // RESORT-1: "only resorts" and none passes: said plainly, and the closest stays are shown (never a dead end).
  if (state.goodFlights.length > 0 && state.picked.plans.length === 0 && styleFirm(input.brief)) {
    const trial = evaluate(input, rawFlights, new Set([...base, 'stay_style']));
    if (trial.picked.plans.length) { state = trial; base = new Set([...base, 'stay_style']); }
  }
  // RESORT-2: on a resort trip with no stay left, the check that stands in the way is set aside (the fewest checks, the
  // kind they want first, the most stays), named, and what each shown stay misses is on it. Never a dead end.
  let closestStays = null;
  if (state.goodFlights.length > 0 && state.picked.plans.length === 0 && styleWant(input.brief)) {
    const groups = new Map();
    for (const f of state.goodFlights) for (const s of state.staysIn(f.stay_window).stays) {
      const fails = [...s.failures].sort();
      if (!fails.length || !fails.every((id) => asideStayCheck(id))) continue;
      const k = fails.join(',');
      const g = groups.get(k) || { fails, rank: 0, ids: new Set() };
      g.rank = Math.max(g.rank, styleRank(s, styleWant(input.brief).kind));
      g.ids.add(s.id);
      groups.set(k, g);
    }
    const ranked = [...groups.values()].sort((a, b) => a.fails.length - b.fails.length || b.rank - a.rank || b.ids.size - a.ids.size || a.fails.join().localeCompare(b.fails.join()));
    for (const g of ranked) {
      const steps = new Set([...base, ...g.fails.map((id) => `stay:${id}`)]);
      const trial = evaluate(input, rawFlights, steps);
      if (!trial.picked.plans.length) continue;
      state = trial; base = steps; closestStays = g.fails;
      break;
    }
  }
  const priceChanges = [];
  let live = null;

  // Step 4: live check on the shortlist, applied once (no loop).
  if (input.liveCheck && state.picked.plans.length > 0) {
    if (input.liveCheck.status === 'failed') {
      live = { status: 'failed', source: input.liveCheck.source };
      notes.push({ code: 'live_failed', source: input.liveCheck.source });
    } else {
      const { updated, changes } = applyLiveQuotes(rawFlights, state, input.liveCheck.quotes || {});
      live = { status: 'ok', source: input.liveCheck.source, checked: changes.length };
      rawFlights = updated;
      state = evaluate(input, rawFlights, new Set(base));
      for (const c of changes) {
        const after = state.flights.find((f) => f.id === c.id);
        if (after.total !== c.before_total) priceChanges.push({ id: c.id, before: c.before_total, after: after.total });
      }
      if (priceChanges.length > 0) notes.push({ code: 'repicked' });
    }
  }

  // One note per set-aside wish, flights first (R22; the overnight and class notes keep their §3.3 copy).
  const hc = input.brief.toggles.hotel_class;
  // A wish both let in as "not stated" and then set aside gets only the set-aside note.
  const shown = aside.filter((n) => !(n.startsWith('unstated:') && (aside.includes(`must_haves:${n.slice(9)}`) || (n === 'unstated:separate_beds' && aside.includes('separate_beds')))));
  const asideNotes = shown.map((n) => (n.startsWith('unstated:') ? { code: 'unstated_ok', wish: n.slice(9) }
    : n.startsWith('must_haves:') ? { code: 'soft_aside', toggle: 'must_haves', wish: n.slice(11), kind: 'stay' }
    : n === 'no_overnight' ? { code: 'overnight_fallback' }
    : n === 'hotel_class' ? { code: 'class_fallback', min_stars: hc.min_stars }
    : { code: 'soft_aside', toggle: n, kind: FLIGHT_TOGGLES.includes(n) ? 'flight' : 'stay',
      walk_min: walkLimit(input.brief, input.config), max_min: walkCeiling(walkLimit(input.brief, input.config), input.config) }));
  notes.unshift(...asideNotes);
  if (closestStays) notes.unshift({ code: 'stays_closest', checks: closestStays.map((id) => failName(id, input.config, input.brief)) });
  const style = styleWant(input.brief);
  if (style && state.goodStays.length && !state.goodStays.some((s) => styleFits(s, style.kind))) notes.unshift({ code: 'style_none', many: stylePlural(style.kind) });
  // Missing plan types are no longer separate notes: one R20 line says why (present.js fewerLine).
  let { plans, fewer, qualified, over_budget } = state.picked;
  // Decision #65 (rev 00044): nothing passes every check → the closest plans, each with its caveats.
  // Not inside relaxation trials (they count plans that pass) and not in set-aside trials (evaluate).
  let closest = false;
  if (!plans.length && !input.skipRelaxations) {
    const near = buildClosest({ flights: state.flights, staysIn: state.staysIn, brief: input.brief, config: input.config });
    if (near.length) { plans = near; fewer = []; closest = true; }
  }
  if (over_budget > 0) notes.push({ code: 'over_budget', amount: over_budget });
  // L4-D6: the stay starts on the landing day (AC32), so it can be shorter than
  // the trip the traveler typed. Say why, after the other notes.
  const first = plans[0];
  if (first && input.brief.dates.nights && first.stay.nights < input.brief.dates.nights) {
    notes.push({ code: 'stay_shorter', land: first.stay.check_in_date, out: first.stay.check_out_date, nights: first.stay.nights });
  }

  const { config, brief } = input;
  const result = {
    config_version: config.version,
    plans,
    notes,
    // Decision #65: the plans come closest but none passes every check (the page says so above them).
    closest,
    // NOPLAN-1: they are the only offers found and miss more than the usual closest set (the AI says so, from their caveats).
    only_found: closest && plans.some((p) => p.only_found),
    // R20: every plan type not shown and why (empty with 3 plans or none).
    fewer,
    qualified,
    over_budget,
    price_changes: priceChanges,
    live,
    overnight_fallback: base.has('no_overnight'),
    class_fallback: base.has('hotel_class'),
    // Soft wishes set aside for this run, in the order they were (R22).
    set_aside: aside,
    suspended_toggles: [...state.suspended],
    counts: {
      flights: { looked: state.flights.length, passed: state.goodFlights.length },
      stays: { looked: state.stays.length, passed: state.goodStays.length },
    },
    stay_drops: stayDrops,
    dropped: [...countDrops(state.flights, 'flight', config, brief), ...countDrops(state.stays, 'stay', config, brief)],
    flights: state.flights,
    stays: state.stays,
    // flight → good stays priced for that flight's stay window (for swaps).
    staysFor: state.goodStaysFor,
    // Decision #65: every candidate alternative (the layout call may choose 2 of them).
    options: state.candidates,
    upgrade: state.upgrade ? { cabin: state.upgrade.cabin, looked: state.upgrade.flights.length, passed: state.upgrade.good.length } : null,
    upgrade_flights: state.upgrade ? state.upgrade.flights : [],
    blocking: null,
    relaxations: [],
    dead_end: null,
    // Loop 10 (R65, R68): the thresholds this run used.
    effective_config: input.config,
    // Test mode: stays kept without a booking link (ITINERA_ALLOW_UNLINKED_STAYS).
    unlinked_test_mode: state.stays.some((s) => s.unlinked_test_mode),
    // Stays that passed S4 only because hotels/aparthotels count as private (decision #39).
    bathroom_assumed: state.stays.filter((s) => s.bathroom_assumed && s.failures.length === 0).length,
  };

  // Step 6: nothing passed (closest plans still get the blocking check and the "Try this" rows; never the dead end).
  if (plans.length === 0 || closest) {
    result.blocking = state.goodFlights.length === 0
      ? blockingCheck(state.flights, 'flight', config, brief)
      : blockingCheck(state.stays, 'stay', config, brief);
    if (!input.skipRelaxations) {
      result.relaxations = findRelaxations(input, result.blocking, state.suspended);
      // R23: no change finds a plan → say what the offers fail, never a silent dead end.
      if (result.relaxations.length === 0 && result.blocking && (!closest || result.only_found)) { // NOPLAN-1: what could help, for the AI's note
        result.dead_end = deadEnd(result.blocking.kind === 'flight' ? state.flights : state.stays, result.blocking.kind, config, brief);
      }
    }
  }
  return result;
}
