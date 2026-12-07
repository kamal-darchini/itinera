// ============================================================================
// TRIP PREFERENCES (Loop 10, spec R63–R68, decisions #57/#58)
//
// The Claude intake reads the traveler's own limits ("very walkable", "long
// layovers are fine if it's cheaper", "great reviews only") into `prefs`, each
// with the words it came from. Here:
//   - PREF_SPEC: each pref's bounds, its config default and the threshold it sets;
//   - checkPrefs(): bounds and quotes; an out-of-bounds value falls back to the
//     default with a note; a value with no quote is ignored (not said);
//   - effectiveConfig(): config defaults overlaid with the trip's prefs, once per
//     run; relaxations then loosen these values, never tighten them;
//   - prefChips() / prefLines(): words for the page and How we picked.
// Facts stay hard: prices, bag estimates, labels, freshness, caps and the F3
// minimum connection are never prefs (R64).
// brief.prefs = { <key>: { value, said, source: 'claude' | 'keywords' | 'set' } }
// ============================================================================

/** Each pref: the reading's value and quote fields, bounds, its config path(s) and default. */
export const PREF_SPEC = {
  // R61 walkable: Engineer C builds the walk check; the pref is read and bounded here.
  walk_max_min: { said: 'walk_said', min: 5, max: 45, int: true, path: null, def: (c) => c.toggles.walkable_max_walk_min, usual: (d) => `${d} min walk` },
  stay_max_min: { said: 'stay_said', min: 10, max: 60, int: true, path: 'stay_checks.S1_max_minutes_to_anchor', def: (c) => c.stay_checks.S1_max_minutes_to_anchor, usual: (d) => `${d} min to where you'll spend your time` },
  max_stops: { said: 'stops_said', min: 0, max: 2, int: true, path: 'flight_checks.F1_max_stops', def: (c) => c.flight_checks.F1_max_stops, usual: (d) => `limit of ${d} stop${d === 1 ? '' : 's'}` },
  journey_ratio: { said: 'journey_said', min: 1.2, max: 2.5, int: false, path: 'flight_checks.F2_max_journey_ratio', def: (c) => c.flight_checks.F2_max_journey_ratio, usual: (d) => `limit of ${d} × the fastest journey` },
  max_layover_min: { said: 'layover_said', min: 120, max: 600, int: true, path: 'flight_checks.F3_max_layover_min', def: (c) => c.flight_checks.F3_max_layover_min, usual: (d) => `connections of up to ${hours(d)}` },
  min_review: { said: 'review_said', min: 6.0, max: 9.5, int: false, path: 'stay_checks.S2_min_score_out_of_10', def: (c) => c.stay_checks.S2_min_score_out_of_10, usual: (d) => `reviews of ${d.toFixed(1)} or more` },
  any_hour: { said: 'times_said', bool: true },
  checked_bag: { said: 'bags_said', choice: ['yes', 'no'] },
  area: { said: 'area_said', area: true },
  // Decision #65: open to paying for a better cabin (one extra flight search, #64). Not a threshold.
  upgrade_interest: { said: 'upgrade_said', bool: true },
  // Kamal: "ask if user wants the price of the fare with seat selection". Not a threshold: it changes
  // what the flight step tells them about seat fees (src/curation/mix.js seatLine / seatStepNote).
  seats: { said: 'seats_said', choice: ['choose', 'any'] },
};
export const PREF_KEYS = Object.keys(PREF_SPEC);
/** The seats pref in words, on its chip and in its menu. */
export const SEATS_TEXT = { choose: 'Seat choice: included', any: 'Any seat' };

function hours(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** The named areas of a city (places.json `areas`), the anchor first. */
export function cityAreas(places, cityKey) {
  const c = places.cities[cityKey];
  if (!c) return [];
  const own = c.anchor && Number.isFinite(c.anchor_lat) ? [{ key: c.anchor.toLowerCase(), name: c.anchor, lat: c.anchor_lat, lng: c.anchor_lng }] : [];
  const more = Object.entries(c.areas || {}).map(([key, a]) => ({ key, name: a.name, lat: a.lat, lng: a.lng }));
  return [...own, ...more.filter((a) => !own.some((o) => o.key === a.key))];
}

/**
 * Where distances are measured to (R65, row 3): the area the traveler named, else the city's anchor. A named
 * area of the city's list takes its coordinates from places.json; HOTEL-1: a place the AI read from their words
 * ("near Sagrada Família", "the suburbs") carries its own point, radius and core, checked again here
 * (checkStayArea: within STAY_AREA_MAX_KM of the city's centre).
 */
export function anchorPoint(places, brief, cityKey = brief.destination.value) {
  const c = places.cities[cityKey];
  const pa = brief.prefs && brief.prefs.area && cityKey === brief.destination.value ? brief.prefs.area : null;
  const ai = pa && pa.ai ? checkStayArea(pa, places, cityKey) : null;
  if (ai) return { name: ai.name, lat: ai.lat, lng: ai.lng, radius_km: ai.radius_km, avoid_core_km: ai.avoid_core_km, ai: true, ...(ai.spread ? { spread: true } : {}), ...(ai.more ? { more: ai.more } : {}) };
  const a = pa ? findArea(places, cityKey, pa.value) : null;
  return a ? { name: a.name, lat: a.lat, lng: a.lng } : c ? { name: c.anchor || c.name, lat: c.anchor_lat, lng: c.anchor_lng } : null;
}

/** HOTEL-1: how far from the city's centre a stay area may lie, and the radius bounds. */
export const STAY_AREA_MAX_KM = 30;
export const STAY_AREA_RADIUS = { min: 0.5, max: 30 };
/** RESORT-1: a trip spread over an island or a coast: its resort areas may lie this far from the place's centre (RESORT-2: as far as its gateway airport may, 150 km). */
export const SPREAD_AREA_MAX_KM = 150;
/** RESORT-2: the stay region's other areas, beside the main one. */
export const MORE_AREAS_MAX = 3;
/** RESORT-2: a place this near a stay region's main area is the same stay (Bahamas read as Nassau). */
export const SAME_REGION_KM = 20;
export const kmApart = (aLat, aLng, bLat, bLng) => {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};
/**
 * HOTEL-1 (Kamal: "'suburbs of Barcelona' ignored"): the AI's reading of where to stay, checked by code.
 * raw: { name, lat, lng, radius_km, avoid_core_km, said?, source? } → the area pref ({ value: 'ai', …, ai: true }) or
 * null when the point is not within STAY_AREA_MAX_KM of this city's centre, or a number is out of bounds.
 */
/** @returns {any} */
export function checkStayArea(raw, places, cityKey) {
  const c = places && places.cities && places.cities[cityKey];
  if (!raw || typeof raw !== 'object' || !c || !Number.isFinite(c.anchor_lat)) return null;
  const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim() : '';
  const { lat, lng } = raw;
  if (!name || name.length > 60 || /[<>{}]/.test(name) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const off = kmApart(lat, lng, c.anchor_lat, c.anchor_lng);
  const spread = raw.spread === true;
  if (off > (spread ? SPREAD_AREA_MAX_KM : STAY_AREA_MAX_KM)) return null;
  const radius = Number(raw.radius_km);
  if (!Number.isFinite(radius) || radius < STAY_AREA_RADIUS.min || radius > STAY_AREA_RADIUS.max) return null;
  const core = Number.isFinite(raw.avoid_core_km) && raw.avoid_core_km > 0 ? Math.min(raw.avoid_core_km, radius - 0.5) : 0;
  const r1 = (x) => Math.round(x * 10) / 10;
  // RESORT-1: the other stay areas (Palm Beach and Eagle Beach; RESORT-2: up to 3), checked the same way; one that fails is dropped.
  const second = spread && Array.isArray(raw.more) ? raw.more.slice(0, MORE_AREAS_MAX).map((m) => (m && typeof m === 'object' ? checkStayArea({ ...m, spread: true, more: null, avoid_core_km: 0 }, places, cityKey) : null)).filter(Boolean) : [];
  return {
    value: 'ai', name, lat: Math.round(lat * 1e4) / 1e4, lng: Math.round(lng * 1e4) / 1e4, radius_km: r1(radius), avoid_core_km: core > 0 ? r1(core) : 0,
    said: typeof raw.said === 'string' ? raw.said.trim().slice(0, 40) : '', source: ['claude', 'keywords', 'set'].includes(raw.source) ? raw.source : 'claude', ai: true,
    ...(spread ? { spread: true } : {}), ...(second.length ? { more: second.map((m) => ({ name: m.name, lat: m.lat, lng: m.lng, radius_km: m.radius_km })) } : {}),
  };
}

/** RESORT-2: how far a stay region may be from its gateway airport (as a place from its airport). */
export const GATEWAY_MAX_KM = 150;
/**
 * The gateway airport as the AI named it, checked by code: an IATA code, a country, a real time zone, a point within
 * reach of the stay region's main area. It drives the flights only. null when anything fails (the place's own airport).
 */
/** NOAIR-4: anyDistance = an airport the AI itself offered for the place (its distance is the AI's call, no km rule).
 * @returns {any} */
export function checkGateway(raw, areas, anyDistance = false) {
  const main = Array.isArray(areas) ? areas[0] : areas;
  if (!raw || typeof raw !== 'object' || !main || !Number.isFinite(main.lat) || !Number.isFinite(main.lng)) return null;
  const { airport, country, tz, lat, lng } = raw;
  const city = typeof raw.city === 'string' ? raw.city.replace(/\s+/g, ' ').trim() : '';
  if (typeof airport !== 'string' || !/^[A-Z]{3}$/.test(airport) || typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) return null;
  if (!city || city.length > 60 || /[<>{}]/.test(city) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (typeof tz !== 'string' || !/^[A-Za-z_]+\/[A-Za-z_/-]+$/.test(tz)) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { return null; }
  if (!anyDistance && kmApart(lat, lng, main.lat, main.lng) > GATEWAY_MAX_KM) return null;
  const g = groundOf(raw); // NOAIR-2: an airport picked after "no flights" keeps the AI's ground estimate
  return { airport, city, country, tz, lat: Math.round(lat * 1e4) / 1e4, lng: Math.round(lng * 1e4) / 1e4, ...(g.minutes ? g : {}) };
}
/**
 * The airport a trip's flights use: its gateway on a resort-region trip (one destination), or (NOAIR-1, with `places`) the
 * airport the traveler chose for a place with no airport of its own; else null (the city's own).
 */
/** @param {any} brief @param {any} [places] @returns {any} */
export function gatewayOf(brief, places = null) {
  if (!brief || !brief.gateway || (Array.isArray(brief.cities) && brief.cities.length > 1)) return null;
  const a = brief.prefs && brief.prefs.area;
  if (a && a.ai && a.spread) return checkGateway(brief.gateway, [a]);
  return placeGateway(brief.gateway, places, brief.destination && brief.destination.value);
}

/** NOAIR-1/4: how the AI says the place is reached from that airport: whole positive minutes and a way, or nothing. */
export function groundOf(raw) {
  const m = raw && Number.isInteger(raw.minutes) && raw.minutes > 0 ? raw.minutes : 0;
  return { minutes: m, mode: m && raw && ['train', 'bus', 'car', 'ferry'].includes(raw.mode) ? raw.mode : '' };
}
/**
 * NOAIR-1 (Kamal: "if a location traveler searches does not have an airport, find the closest airport, ask traveler if
 * that airport works, but keep the hotel in the city/location the traveler requested"): the airport chosen for a place
 * with none of its own, checked again (a real airport within reach of the place), with the AI's ground estimate.
 * Hotels never move: they are searched around the place as always. null when anything fails.
 */
export function placeGateway(raw, places, key) {
  const city = places && places.cities && key ? places.cities[key] : null;
  // NOAIR-2: also a place with an airport of its own, when the traveler picked one of the bigger airports near it.
  const alt = city && raw && Array.isArray(city.alt_airports) && city.alt_airports.some((o) => o && o.airport === raw.airport);
  // NOAIR-3 (Kamal: "traveler may suggest another airport"): an airport they named themselves (named), within reach.
  const named = Boolean(raw && raw.named === true);
  if (!raw || !city || !(city.no_airport || alt || named) || raw.for !== key || !Number.isFinite(city.anchor_lat)) return null;
  // NOAIR-4 (Kamal: "drop the 150 km condition"): one of the place's own AI-offered airports passes at any distance.
  const offered = [...(city.no_airport && Array.isArray(city.no_airport.options) ? city.no_airport.options : []), ...(Array.isArray(city.alt_airports) ? city.alt_airports : [])].some((o) => o && o.airport === raw.airport);
  const g = checkGateway(raw, [{ lat: city.anchor_lat, lng: city.anchor_lng }], offered);
  return g ? { ...g, ...groundOf(raw), for: key, ...(named ? { named: true } : {}) } : null;
}

/** HOTEL-1: the stay area in words, as the page shows its interpretation ("Suburbs of Barcelona · 4–15 km from the centre"). */
export function stayAreaText(a, centre = 'the centre') {
  if (!a || !a.ai) return a && a.name ? `Near ${a.name}` : '';
  const r = (x) => (x < 1 ? `${Math.round(x * 1000)} m` : `${x} km`);
  if (a.spread) { const n = [a.name, ...(a.more || []).map((m) => m.name)]; return n.length < 2 ? n[0] : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`; }
  return a.avoid_core_km > 0 ? `${a.name} · ${a.avoid_core_km}–${a.radius_km} km from ${centre}` : `Near ${a.name} · within ${r(a.radius_km)}`;
}

/** HOTEL-1: the minutes (by transit) a stay at the edge of the area is from its point: S1 lets every stay in the area pass. */
export function stayAreaMinutes(a) {
  if (!a || !a.ai || !Number.isFinite(a.radius_km)) return null;
  const r = Math.max(a.radius_km, ...(a.more || []).map((m) => m.radius_km));
  return Math.min(a.spread ? 180 : 90, Math.round(8 + ((r * 1.3) / 18) * 60));
}

/** Same estimate as lib/geo.ts: straight line × 1.3, walking 4.8 km/h; transit 8 min + 18 km/h. */
export function minutesFrom(lat, lng, to) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(to.lat - lat) / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - lng) / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.3;
  return { walk_min: Math.round((km / 4.8) * 60), transit_min: Math.round(8 + (km / 18) * 60) };
}

/** An area the reading named, matched to the city's list by key or name (case and accents ignored), or null. */
export function findArea(places, cityKey, words) {
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  return cityAreas(places, cityKey).find((a) => norm(a.key) === norm(words) || norm(a.name) === norm(words)) || null;
}

/**
 * Bounds and quotes for the prefs of one reading (R63, R64). `raw` uses null for
 * "not said" (after fromWire). Returns { prefs, notes }: a value with no quote is
 * ignored; out of bounds → dropped (so the default applies) with a note.
 */
export function checkPrefs(raw, { config, places, cityKey, anchorName, source = 'claude' }) {
  const prefs = {};
  const notes = [];
  if (!raw || typeof raw !== 'object') return { prefs, notes };
  const quote = (k) => (typeof raw[k] === 'string' ? raw[k].trim().slice(0, 40) : '');
  for (const [key, s] of Object.entries(PREF_SPEC)) {
    if (key === 'walk_max_min') continue; // R61 (Engineer C) reads the walk onto the Walkable toggle
    const v = raw[key];
    const said = quote(s.said);
    if (v === null || v === undefined || v === false || v === '' || !said) continue; // not said (R63)
    if (s.bool) { if (v === true) prefs[key] = { value: true, said, source }; continue; }
    if (s.choice) { if (s.choice.includes(v)) prefs[key] = { value: v, said, source }; continue; }
    if (s.area) {
      // HOTEL-1: an area the AI read with its own point (stay_area) is checked there (checkStayArea).
      if (v && typeof v === 'object') { const ai = checkStayArea({ ...v, said, source }, places, cityKey); if (ai) prefs.area = ai; else notes.push(`We measure distances to ${anchorName}: "${String(v.name || said).slice(0, 40)}" is not a place we can search in this city.`); continue; }
      const a = findArea(places, cityKey, v);
      // Coordinates from places.json, so distances never rest on the model (R63).
      if (a) prefs.area = { value: a.key, name: a.name, lat: a.lat, lng: a.lng, said, source };
      else notes.push(`We measure distances to ${anchorName}, not "${String(v).slice(0, 40)}", for now.`);
      continue;
    }
    const ok = typeof v === 'number' && Number.isFinite(v) && v >= s.min && v <= s.max && (!s.int || Number.isInteger(v));
    if (ok) prefs[key] = { value: v, said, source };
    else notes.push(`We used our usual ${s.usual(s.def(config))}.`);
  }
  return { prefs, notes };
}

/**
 * brief.prefs sent back by the browser (untrusted): keep only known keys with a
 * value of the right type and in bounds, a known source and a short quote. An
 * area is looked up again in places.json, so its coordinates are ours.
 */
export function sanitizePrefs(input, places, cityKey) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [key, s] of Object.entries(PREF_SPEC)) {
    const p = input[key];
    if (!p || typeof p !== 'object' || !['claude', 'keywords', 'set'].includes(p.source)) continue;
    const said = typeof p.said === 'string' ? p.said.slice(0, 40) : '';
    if (s.bool) { if (p.value === true) out[key] = { value: true, said, source: p.source }; continue; }
    if (s.choice) { if (s.choice.includes(p.value)) out[key] = { value: p.value, said, source: p.source }; continue; }
    if (s.area) {
      if (p.ai) { const ai = checkStayArea({ ...p, said, source: p.source }, places, cityKey); if (ai) out.area = ai; continue; }
      const a = findArea(places, cityKey, p.value);
      if (a) out.area = { value: a.key, name: a.name, lat: a.lat, lng: a.lng, said, source: p.source };
      continue;
    }
    if (typeof p.value === 'number' && Number.isFinite(p.value) && p.value >= s.min && p.value <= s.max && (!s.int || Number.isInteger(p.value))) out[key] = { value: p.value, said, source: p.source };
  }
  return out;
}

/** The F3 minimum is a safety floor (R64, row 11): asking for less gets this note, nothing else. */
export const MIN_CONNECTION_NOTE = 'We keep at least 60 min for connections (90 min if you change terminals or go through immigration).';

/**
 * Config defaults overlaid with the trip's prefs (R65), applied once per run:
 * the result is marked `_effective`, so relaxations (which copy it) loosen these
 * values and a re-run doesn't overlay them again.
 */
export function effectiveConfig(config, brief) {
  if (!config || config._effective) return config;
  const prefs = (brief && brief.prefs) || {};
  const out = JSON.parse(JSON.stringify(config));
  out._effective = true;
  // Our usual values, kept for "differs from the default" and "Our usual (15 min)" (R66).
  out._usual = Object.fromEntries(Object.entries(PREF_SPEC).filter(([, s]) => s.def).map(([k, s]) => [k, s.def(config)]));
  const set = (path, value) => {
    const keys = path.split('.');
    let o = out;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys[keys.length - 1]] = value;
  };
  for (const [key, s] of Object.entries(PREF_SPEC)) {
    if (!s.path || !prefs[key]) continue;
    set(s.path, prefs[key].value);
  }
  // HOTEL-1: an area the AI read with a radius ("the suburbs", ≈ 15 km): every stay inside it may pass the location check.
  const areaMin = stayAreaMinutes(prefs.area);
  if (areaMin !== null && areaMin > out.stay_checks.S1_max_minutes_to_anchor) set('stay_checks.S1_max_minutes_to_anchor', areaMin);
  if (prefs.any_hour && prefs.any_hour.value === true) {
    set('flight_checks.F4_earliest_departure', '00:00');
    set('flight_checks.F4_earliest_arrival', '00:00');
  }
  return out;
}

/** For relaxations (R65): does setting `path` to `value` loosen the run's current value? */
const LOOSER_WHEN_LOWER = new Set(['stay_checks.S2_min_score_out_of_10', 'flight_checks.F4_earliest_departure', 'flight_checks.F4_earliest_arrival']);
export function loosens(config, path, value) {
  const keys = path.split('.');
  let cur = config;
  for (const k of keys) cur = cur == null ? cur : cur[k];
  if (cur === undefined || cur === null) return true;
  return LOOSER_WHEN_LOWER.has(path) ? value < cur : value > cur;
}

/** Why a value is what it is, for chips and How we picked (R66). */
export function reasonText(p) {
  if (!p) return '(our usual)';
  if (p.source === 'set') return '(you set it)';
  if (p.source === 'keywords') return '(read by keywords)';
  return `(you said "${p.said}")`;
}

/**
 * The interpreted prefs as chips (R66), a view model for the page: only prefs
 * that were said or set; outlined (`inferred`) unless set on the page.
 * Copy is the PM's draft; the Designer finalizes it.
 */
export function prefChips(brief) {
  const p = (brief && brief.prefs) || {};
  const chips = [];
  const add = (id, text, pref) => chips.push({ id: `pref:${id}`, text: `${text} ${reasonText(pref)}`, mark: pref.source === 'set' ? 'set' : 'inferred', key: id });
  const anchor = brief.anchor && brief.anchor.value;
  // R61: the walk limit lives on the Walkable toggle (max_walk_min, said).
  const w = brief.toggles && brief.toggles.walkable;
  if (w && w.on && w.max_walk_min && w.said) add('walk_max_min', `Walk to ${anchor} · up to ${w.max_walk_min} min`, { said: w.said, source: w.mark === 'set' ? 'set' : brief.reader === 'keywords' ? 'keywords' : 'claude' });
  if (p.area) add('area', p.area.ai ? stayAreaText(p.area) : `Near ${p.area.name}`, p.area);
  if (p.stay_max_min) add('stay_max_min', `Within ${p.stay_max_min.value} min of ${anchor}`, p.stay_max_min);
  if (p.journey_ratio) add('journey_ratio', `Journeys up to ${p.journey_ratio.value}× the fastest`, p.journey_ratio);
  if (p.max_layover_min) add('max_layover_min', `Connections up to ${hours(p.max_layover_min.value)}`, p.max_layover_min);
  if (p.max_stops) add('max_stops', p.max_stops.value === 0 ? 'Nonstop only' : `Up to ${p.max_stops.value} stop${p.max_stops.value === 1 ? '' : 's'}`, p.max_stops);
  if (p.any_hour) add('any_hour', 'Flights at any hour', p.any_hour);
  if (p.upgrade_interest) add('upgrade_interest', 'Also show a better cabin', p.upgrade_interest);
  if (p.min_review) add('min_review', `Reviews ${p.min_review.value.toFixed(1)} or more`, p.min_review);
  if (p.checked_bag) add('checked_bag', p.checked_bag.value === 'no' ? 'Carry-on only' : 'A checked bag each', p.checked_bag);
  if (p.seats) add('seats', SEATS_TEXT[p.seats.value], p.seats);
  const hc = brief.toggles && brief.toggles.hotel_class;
  if (hc && hc.on && hc.said) chips.push({ id: 'pref:hotel_class', text: `Hotel class ${hc.min_stars}★ or more ${brief.reader === 'keywords' ? '(read by keywords)' : hc.mark === 'set' ? '(you set it)' : `(you said "${hc.said}")`}`, mark: hc.mark === 'set' ? 'set' : 'inferred', key: 'hotel_class' });
  return chips;
}

/** Menu choices for a pref chip (R66): 3–4 nearby values plus our usual one. */
export function prefMenu(key, brief, config) {
  const s = PREF_SPEC[key];
  if (!s || s.bool || s.choice || s.area) return [];
  const usual = s.def(config);
  const near = {
    walk_max_min: [5, 10, 15, 20, 30], stay_max_min: [10, 20, 30, 45], max_stops: [0, 1, 2],
    journey_ratio: [1.25, 1.5, 2], max_layover_min: [180, 300, 480], min_review: [7.5, 8, 8.5, 9],
  }[key];
  const cur = brief.prefs && brief.prefs[key] ? brief.prefs[key].value : usual;
  return [...near.filter((v) => v !== usual).map((v) => ({ value: v, current: v === cur })), { value: null, usual: true, current: !(brief.prefs && brief.prefs[key]), label: `Our usual (${usual})` }];
}

/**
 * AI pages phase 2 (AQ5): the full menu for a pref chip on Check your trip,
 * [{label, value, current}], value for setBriefField('pref:<key>', value);
 * null = our usual. Numbers use prefMenu(); yes/no, any hour and area are lists here.
 */
export function prefMenuItems(key, brief, config, places) {
  const p = (brief.prefs && brief.prefs[key]) || null;
  const cur = p ? p.value : null;
  const s = PREF_SPEC[key];
  if (!s) return [];
  const anchor = brief.anchor && brief.anchor.value;
  if (key === 'seats') return [{ label: SEATS_TEXT.choose, value: 'choose', current: cur === 'choose' }, { label: SEATS_TEXT.any, value: 'any', current: cur === 'any' }];
  if (key === 'upgrade_interest') return [{ label: 'Also show a better cabin', value: true, current: cur === true }, { label: 'Economy only', value: null, current: cur !== true }];
  if (s.bool) return [{ label: 'Flights at any hour', value: true, current: cur === true }, { label: 'Our usual flight hours', value: null, current: cur !== true }];
  if (s.choice) return [{ label: 'Carry-on only', value: 'no', current: cur === 'no' }, { label: 'A checked bag each', value: 'yes', current: cur === 'yes' }, { label: 'Our usual bags', value: null, current: cur === null }];
  if (s.area) {
    const city = places && places.cities[brief.destination.value];
    const areas = places ? cityAreas(places, brief.destination.value) : [];
    return [...areas.filter((a) => !city || a.name !== city.anchor).map((a) => ({ label: `Near ${a.name}`, value: a.key, current: cur === a.key })),
      { label: `Our usual (${(city && city.anchor) || anchor})`, value: null, current: cur === null }];
  }
  return prefMenu(key, brief, config).map((m) => ({ label: m.usual ? `Our usual: ${prefValueText(key, s.def(config), anchor)}` : prefValueText(key, m.value, anchor), value: m.value, current: m.current }));
}

/** A pref's value in words, as on its chip ("Connections up to 3 h"). */
export function prefValueText(key, v, anchor) {
  return {
    walk_max_min: () => `Up to ${v} min walk`, stay_max_min: () => `Within ${v} min of ${anchor}`,
    journey_ratio: () => `Journeys up to ${v}× the fastest`, max_layover_min: () => `Connections up to ${hours(v)}`,
    max_stops: () => (v === 0 ? 'Nonstop only' : `Up to ${v} stop${v === 1 ? '' : 's'}`), min_review: () => `Reviews ${Number(v).toFixed(1)} or more`,
  }[key]?.() ?? String(v);
}

/** How we picked (R66): each effective value that differs from the default, with its reason. */
export function prefLines(brief, config) {
  const p = (brief && brief.prefs) || {};
  const lines = [];
  for (const chip of prefChips(brief)) {
    const k = chip.key;
    const s = PREF_SPEC[k];
    const usual = config && config._usual ? config._usual[k] : config && s && s.def ? s.def(config) : undefined;
    if (s && s.def && p[k] && p[k].value === usual) continue; // same as our usual
    lines.push(chip.text);
  }
  return lines;
}
