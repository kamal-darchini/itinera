// ============================================================================
// THE CURATION ENGINE — the one place where a search becomes ≤ 3 plans.
//
//   runCuration(input) → result
//
//   1. Normalize every raw offer into one shape           (normalize.js)
//   2. Run the 5 flight + 5 stay checks and the toggles   (checks.js)
//      - Stays are priced per stay window: from the day the outbound
//        flight lands to the day the return leaves (spec §4, AC32).
//      - Overnight fallback: an *inferred* "No overnight flights" that rules
//        out every flight is suspended, with a note (spec §3.3, AC28a).
//      - Hotel class fallback: an *inferred* "Hotel class N★ or more"
//        that leaves no plan is suspended too, with a note (§3.3, AC38a).
//   3. Pick Cheapest good + ≤ 2 of Fastest, Best located,
//      More comfort, and say why any type is missing      (pick.js)
//   4. Live check on the shortlist (if a live source is given):
//      apply the new prices once and re-pick (AC20); if the live source
//      failed, say so and keep the cached prices (AC24).
//   5. Count what was dropped, per check, for "How we picked" (R9, AC23).
//   6. If nothing passed: name the blocking check and find ≤ 3 one-tap
//      relaxations, each with its plan count and starting price (R8, AC22).
//
// Everything here is plain code: no LLM decides a price, a check or a plan.
// ============================================================================

import { normalizeFlight, normalizeStay, stayWindow, briefWindow } from './normalize.js';
import { flightFailures, stayFailures, fastestPerDirection, checkLabel, checkShortName } from './checks.js';
import { pickPlans } from './pick.js';

/** Steps 1–3 for one set of raw offers. Returns the intermediate state. */
function evaluate(input, rawFlights, suspended) {
  const { brief, config, airports, now } = input;
  const flights = rawFlights.map((r) => normalizeFlight(r, brief, config, airports));
  const fastest = fastestPerDirection(flights);

  const judge = (susp) => {
    const ctx = { config, brief, now, fastest, suspended: susp };
    for (const f of flights) f.failures = flightFailures(f, ctx);
    return flights.filter((f) => f.failures.length === 0);
  };

  let goodFlights = judge(suspended);
  let overnightFallback = false;
  const nightToggle = brief.toggles.no_overnight;
  if (goodFlights.length === 0 && nightToggle && nightToggle.on && nightToggle.mark === 'inferred') {
    const trial = new Set(suspended);
    trial.add('no_overnight');
    const relaxed = judge(trial);
    if (relaxed.length > 0) {
      goodFlights = relaxed;
      overnightFallback = true;
      suspended = trial;
    } else {
      judge(suspended); // restore the failure lists with the toggle on
    }
  }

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
      for (const st of list) st.failures = stayFailures(st, stayCtx);
      byWindow.set(w.key, { stays: list, good: list.filter((st) => st.failures.length === 0) });
    }
    return byWindow.get(w.key);
  };
  const goodStaysFor = (f) => staysIn(f.stay_window).good;

  const picked = pickPlans(goodFlights, goodStaysFor, brief, config);
  // "How we picked" and the no-plan view count stays in one window: the one
  // the plans use, else the most common one among the flights, else the trip dates.
  const main = picked.plans.length ? picked.plans[0].flight.stay_window : commonWindow(goodFlights.length ? goodFlights : flights) || briefWindow(brief);
  const { stays, good: goodStays } = staysIn(main);
  return { flights, stays, goodFlights, goodStays, goodStaysFor, fastest, picked, overnightFallback, suspended };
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

/** Count each dropped offer under its first failing check (R9). */
function countDrops(offers, kind, config, brief) {
  const counts = new Map();
  for (const o of offers) {
    if (o.failures.length === 0) continue;
    const id = o.failures[0];
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return [...counts.entries()].map(([id, count]) => ({ kind, check: id, label: checkLabel(id, config, brief, kind), count }));
}

/** Which check ruled out every flight (or stay)? The one most offers fail; toggles win ties. */
function blockingCheck(offers, kind, config, brief) {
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

/** R8: try each relaxation from the config; keep the ones that produce plans (≤ 3). */
export function findRelaxations(input, blocking) {
  const { brief, config } = input;
  const tries = [];
  for (const r of config.relaxations) {
    let next = { ...input, liveCheck: null, skipRelaxations: true };
    let label = r.label;
    let apply = null;
    if (r.turn_off_toggle) {
      const t = brief.toggles[r.turn_off_toggle];
      if (!t || !t.on) continue;
      const toggles = { ...brief.toggles, [r.turn_off_toggle]: { ...t, on: false } };
      next = { ...next, brief: { ...brief, toggles } };
      apply = { turn_off_toggle: r.turn_off_toggle };
    } else if (r.lower_toggle) {
      // "Allow 3★ and up" for a 4★ class (AC38b): one step down, never below 1★.
      const t = brief.toggles[r.lower_toggle];
      if (!t || !t.on || !(t.min_stars > 1)) continue;
      const value = { min_stars: t.min_stars - 1 };
      next = { ...next, brief: { ...brief, toggles: { ...brief.toggles, [r.lower_toggle]: { ...t, ...value } } } };
      label = label.replace('{stars}', String(value.min_stars));
      apply = { set_toggle: r.lower_toggle, value };
    } else if (r.set) {
      next = { ...next, config: withConfig(config, r.set) };
    }
    if (blocking && r.applies_to !== blocking.kind) continue;
    const res = runCuration(next);
    if (res.plans.length > 0) {
      tries.push({
        id: r.id,
        label: label.replace('{anchor}', brief.anchor.value),
        plans: res.plans.length,
        from: res.plans[0].total,
        apply: apply || { set: r.set },
      });
    }
  }
  tries.sort((a, b) => b.plans - a.plans || a.from - b.from);
  return tries.slice(0, 3);
}

/**
 * Run the whole curation for one search.
 * input = { brief, flights: raw[], stays: raw[], config, airports, now (ms),
 *           liveCheck: null | { status: 'ok', source, quotes: { offerId: partialRaw } }
 *                           | { status: 'failed', source } }
 */
export function runCuration(input) {
  const notes = [];
  let rawFlights = input.flights;
  // Toggles suspended for this run (the inferred fallbacks). Kept across the live-check re-pick.
  let base = new Set();
  let state = evaluate(input, rawFlights, base);
  // Hotel class fallback (spec §3.3, AC38a): same rule as the overnight one,
  // for an *inferred* class (e.g. "luxury" → 4★). A class the traveler set
  // stays hard and leads to the R8 relaxations instead.
  let classFallback = false;
  const hc = input.brief.toggles.hotel_class;
  if (state.picked.plans.length === 0 && state.goodFlights.length > 0 && hc && hc.on && hc.mark === 'inferred') {
    const trial = evaluate(input, rawFlights, new Set(['hotel_class']));
    if (trial.picked.plans.length > 0) {
      state = trial;
      base = new Set(['hotel_class']);
      classFallback = true;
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

  if (classFallback) notes.unshift({ code: 'class_fallback', min_stars: hc.min_stars });
  if (state.overnightFallback) notes.unshift({ code: 'overnight_fallback' });
  // Missing plan types are no longer separate notes: one R20 line says why (present.js fewerLine).
  const { plans, fewer, qualified, over_budget } = state.picked;
  if (over_budget > 0) notes.push({ code: 'over_budget', amount: over_budget });

  const { config, brief } = input;
  const result = {
    config_version: config.version,
    plans,
    notes,
    // R20: every plan type not shown and why (empty with 3 plans or none).
    fewer,
    qualified,
    over_budget,
    price_changes: priceChanges,
    live,
    overnight_fallback: state.overnightFallback,
    class_fallback: classFallback,
    suspended_toggles: [...state.suspended],
    counts: {
      flights: { looked: state.flights.length, passed: state.goodFlights.length },
      stays: { looked: state.stays.length, passed: state.goodStays.length },
    },
    dropped: [...countDrops(state.flights, 'flight', config, brief), ...countDrops(state.stays, 'stay', config, brief)],
    flights: state.flights,
    stays: state.stays,
    // flight → good stays priced for that flight's stay window (for swaps).
    staysFor: state.goodStaysFor,
    blocking: null,
    relaxations: [],
    // Test mode: stays kept without a booking link (ITINERA_ALLOW_UNLINKED_STAYS).
    unlinked_test_mode: state.stays.some((s) => s.unlinked_test_mode),
    // Stays that passed S4 only because hotels/aparthotels count as private (decision #39).
    bathroom_assumed: state.stays.filter((s) => s.bathroom_assumed && s.failures.length === 0).length,
  };

  // Step 6: nothing passed.
  if (plans.length === 0) {
    result.blocking = state.goodFlights.length === 0
      ? blockingCheck(state.flights, 'flight', config, brief)
      : blockingCheck(state.stays, 'stay', config, brief);
    if (!input.skipRelaxations) result.relaxations = findRelaxations(input, result.blocking);
  }
  return result;
}
