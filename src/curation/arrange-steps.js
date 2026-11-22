// The AI owns the page, phase 1: the card grids of a result, as the arrangement model reads them
// (src/curation/arrange.js). The server builds them for the AI layout call (what the model may arrange)
// and for the chat's `arrange` tool (a check before the page draws it); the page builds its own from what
// it draws (src/ui/app.js), with the same picks and the same tests. Pure: no DOM, no calls.

import { flightPicks, hotelPicks, onePerHotel, rankOptsFor } from './rank.js';
import { offerAirline } from './present.js';
import { arrFlightFacts, arrHotelFacts, flightTest, hotelTester } from './arrange.js';

/** Cards per scope the model is told about (picks first, then the best by the page's own score). */
export const STEP_CARDS = { flight: 10, hotel: 12 };

const ok = (o) => Number.isFinite(o && o.total) && !((o && o.failures) || []).length;
const uniq = (list) => list.filter((x, i, a) => x && a.findIndex((y) => y && y.id === x.id) === i);

/** The flight scope's step from a list of judged flights (the search's, or one leg's). */
export function flightStep(scope, flights, brief, config, result = null) {
  const all = uniq(flights || []).filter((f) => Number.isFinite(f.total));
  const fp = flightPicks(all, brief, rankOptsFor(result, brief, config));
  const pass = all.filter(ok);
  const pool = pass.length ? pass : fp.picks.map((p) => p.offer);
  const score = fp.score || ((f) => f.total);
  const labels = new Map(fp.picks.map((p) => [p.offer.id, p.labels]));
  const sorted = [...pool].sort((a, b) => (labels.has(b.id) ? 1 : 0) - (labels.has(a.id) ? 1 : 0) || score(a) - score(b) || a.total - b.total);
  const cards = sorted.map((f) => ({ id: f.id, offer: f, labels: labels.get(f.id) || [], ...arrFlightFacts(f, offerAirline(f)) }));
  return { kind: 'flight', scope, cards, picks: fp.picks.map((p) => p.offer.id), sel: null, asked: [], test: (b) => flightTest(b), words: String((brief && brief.text) || '') };
}

/** The hotel scope's step from the window's stays (one card per hotel, priced and passing). opts: shelfTest's. */
export function hotelStep(scope, stays, brief, config, result = null, opts = {}) {
  const pool = onePerHotel((stays || []).filter((s) => s && s.name)).filter(ok);
  const ro = rankOptsFor(result, brief, config);
  const hp = hotelPicks(pool, brief, ro);
  const score = hp.score || ((s) => s.total);
  const labels = new Map((hp.picks || []).map((p) => [p.offer.id, p.labels]));
  const sorted = [...pool].sort((a, b) => (labels.has(b.id) ? 1 : 0) - (labels.has(a.id) ? 1 : 0) || score(a) - score(b) || a.total - b.total);
  const cards = sorted.map((s) => ({ id: s.id, offer: s, labels: labels.get(s.id) || [], ...arrHotelFacts(s) }));
  const so = { ...ro, brief, ...opts };
  const byHotel = new Map();
  for (const s of stays || []) if (s && s.hotel_id && s.hotel_id !== 'missing') byHotel.set(s.id, `${s.source}|${s.hotel_id}`);
  const keyOf = new Map(pool.map((s) => [s.hotel_id && s.hotel_id !== 'missing' ? `${s.source}|${s.hotel_id}` : s.id, s.id]));
  return {
    kind: 'hotel', scope, cards, picks: (hp.picks || []).map((p) => p.offer.id), sel: null, asked: [],
    test: hotelTester(pool, so), words: String((brief && brief.text) || ''),
    // A ref to the same hotel at another rate or window is this pool's card.
    resolve: (id) => { const k = byHotel.get(id); return k && keyOf.has(k) ? keyOf.get(k) : null; },
  };
}

/** The 1-city stays of the window the first plan's flight lands in (the Flights step's own pick, as a rule). */
function oneCityStays(result) {
  const f = result.plans && result.plans[0] && result.plans[0].flight;
  const k = f && f.stay_window && f.stay_window.key;
  if (k && result.stays_by_window && result.stays_by_window[k]) return result.stays_by_window[k];
  if (f && typeof result.staysFor === 'function') return result.staysFor(f) || [];
  return result.stays || [];
}

/** City i's stays for the dates the first plan stays there. */
function cityStays(result, i) {
  const c = (result.cities || [])[i] || {};
  const st = Array.isArray(c.stays) ? c.stays : Object.values(c.stays || {}).flat();
  const p = ((result.plans || [])[0] || {}).stays || [];
  const s = p[i];
  return s && s.check_in_date ? st.filter((x) => x.check_in_date === s.check_in_date && x.check_out_date === s.check_out_date) : st;
}

/** The city keys of a result, in trip order. */
export function resultCities(result, brief) {
  if (result && result.multi) return (brief && brief.cities ? brief.cities.map((c) => c.value) : (result.cities || []).map((c) => c.city)).filter(Boolean);
  return [brief && brief.destination && brief.destination.value].filter(Boolean);
}

/** Every card grid of a result: flights (or flights-1…), then hotels-<city>. */
export function resultScopes(result, brief) {
  if (!result || !(result.plans || []).length) return [];
  const flights = result.multi ? (result.legs || []).map((_, i) => `flights-${i + 1}`) : ['flights'];
  return [...flights, ...resultCities(result, brief).map((k) => `hotels-${k}`)];
}

/** The step of one scope of a result (null when the result has no such grid). opts: { stories } for the story basis. */
export function stepFromResult(result, brief, config, scope, opts = {}) {
  if (!result || !(result.plans || []).length) return null;
  const m = /^flights(?:-(\d))?$/.exec(scope);
  if (m) {
    if (result.multi) { const leg = (result.legs || [])[Number(m[1] || 1) - 1]; return leg ? flightStep(scope, leg.flights || [], brief, config, result) : null; }
    if (m[1]) return null;
    // The cabin the search asked (the page's Flights step shows it first; another cabin is a tap away).
    const cab = (brief && brief.cabin && brief.cabin.value) || 'economy';
    const fits = (f) => f && (!f.cabin || f.cabin === cab);
    return flightStep(scope, [...(result.plans || []).map((p) => p.flight), ...(result.flights || [])].filter(fits), brief, config, result);
  }
  const h = /^hotels-(.+)$/.exec(scope);
  if (!h) return null;
  const cities = resultCities(result, brief);
  const i = cities.indexOf(h[1]);
  if (i < 0) return null;
  return hotelStep(scope, result.multi ? cityStays(result, i) : oneCityStays(result), brief, config, result, opts);
}

/** The plan's parts a result draws (in the page's default order): the city's stays one by one on 2 cities. */
export function resultPlanParts(result, brief) {
  const stays = result && result.multi ? resultCities(result, brief).map((k) => `stay-${k}`) : ['stay'];
  return ['journey', 'guides', 'flight', ...stays, 'costs', 'before-you-go'];
}
