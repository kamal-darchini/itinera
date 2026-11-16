// ============================================================================
// THE CURATION ENGINE — the one place where a search becomes ≤ 3 plans.
//
//   runCuration(input) → result
//
//   1. Normalize every raw offer into one shape           (normalize.js)
//   2. Run the 5 flight + 5 stay checks and the toggles   (checks.js)
//      - Overnight fallback: an *inferred* "No overnight flights" that rules
//        out every flight is suspended, with a note (spec §3.3, AC28a).
//   3. Pick Cheapest good, Fastest, Best located          (pick.js)
//   4. Live check on the shortlist (if a live source is given):
//      apply the new prices once and re-pick (AC20); if the live source
//      failed, say so and keep the cached prices (AC24).
//   5. Count what was dropped, per check, for "How we picked" (R9, AC23).
//   6. If nothing passed: name the blocking check and find ≤ 3 one-tap
//      relaxations, each with its plan count and starting price (R8, AC22).
//
// Everything here is plain code: no LLM decides a price, a check or a plan.
// ============================================================================

import { normalizeFlight, normalizeStay } from './normalize.js';
import { flightFailures, stayFailures, fastestPerDirection, checkLabel, checkShortName } from './checks.js';
import { pickPlans } from './pick.js';

/** Steps 1–3 for one set of raw offers. Returns the intermediate state. */
function evaluate(input, rawFlights, suspended) {
  const { brief, config, airports, now } = input;
  const flights = rawFlights.map((r) => normalizeFlight(r, brief, config, airports));
  const stays = input.stays.map((r) => normalizeStay(r, brief));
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

  const stayCtx = { config, brief, now, suspended };
  for (const s of stays) s.failures = stayFailures(s, stayCtx);
  const goodStays = stays.filter((s) => s.failures.length === 0);

  const picked = pickPlans(goodFlights, goodStays, brief, config);
  return { flights, stays, goodFlights, goodStays, fastest, picked, overnightFallback, suspended };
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

/** R8: try each relaxation from the config; keep the ones that produce plans (≤ 3). */
export function findRelaxations(input, blocking) {
  const { brief, config } = input;
  const tries = [];
  for (const r of config.relaxations) {
    let next = { ...input, liveCheck: null, skipRelaxations: true };
    if (r.turn_off_toggle) {
      const t = brief.toggles[r.turn_off_toggle];
      if (!t || !t.on) continue;
      const toggles = { ...brief.toggles, [r.turn_off_toggle]: { ...t, on: false } };
      next = { ...next, brief: { ...brief, toggles } };
    } else if (r.set) {
      next = { ...next, config: withConfig(config, r.set) };
    }
    if (blocking && r.applies_to !== blocking.kind) continue;
    const res = runCuration(next);
    if (res.plans.length > 0) {
      tries.push({
        id: r.id,
        label: r.label.replace('{anchor}', brief.anchor.value),
        plans: res.plans.length,
        from: res.plans[0].total,
        apply: r.turn_off_toggle ? { turn_off_toggle: r.turn_off_toggle } : { set: r.set },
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
  let state = evaluate(input, rawFlights, new Set());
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
      state = evaluate(input, rawFlights, new Set());
      for (const c of changes) {
        const after = state.flights.find((f) => f.id === c.id);
        if (after.total !== c.before_total) priceChanges.push({ id: c.id, before: c.before_total, after: after.total });
      }
      if (priceChanges.length > 0) notes.push({ code: 'repicked' });
    }
  }

  if (state.overnightFallback) notes.unshift({ code: 'overnight_fallback' });
  const { plans, fewer, over_budget } = state.picked;
  for (const f of fewer) notes.push({ code: f });
  if (over_budget > 0) notes.push({ code: 'over_budget', amount: over_budget });

  const { config, brief } = input;
  const result = {
    config_version: config.version,
    plans,
    notes,
    over_budget,
    price_changes: priceChanges,
    live,
    overnight_fallback: state.overnightFallback,
    suspended_toggles: [...state.suspended],
    counts: {
      flights: { looked: state.flights.length, passed: state.goodFlights.length },
      stays: { looked: state.stays.length, passed: state.goodStays.length },
    },
    dropped: [...countDrops(state.flights, 'flight', config, brief), ...countDrops(state.stays, 'stay', config, brief)],
    flights: state.flights,
    stays: state.stays,
    blocking: null,
    relaxations: [],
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
