// ============================================================================
// PROFILE: "What Itinera knows about you" (PROFILE-1, docs/specs/profile.md; Kamal approved the spec
// and its three answers: asked in the chat right after the first trip's plans, ≤ 3 skippable questions;
// loyalty programme names only, never member numbers; learned from picks, ≤ 1 "Remember …?" per trip,
// saved only on the traveler's tap or typed yes).
//
// Pure code, shared by the page and the server (lib/prefs.ts keeps it in prefs_<user>, owner-only):
//   cleanProfile(p)               → the stored shape, only known fields and values (≤ 4 KB)
//   profileOp(p, op, today)       → the profile after one tap (set, forget, skip, later, no_ask, pick…)
//   profileBlock(p, places)       → ≤ 400 characters the AI reads as facts ("saved profile; the trip's words win")
//   profileRank(p)                → the ranking multipliers (priorities 2.0 / 1.6 / 1.3 / 1.0, budget style)
//   applyProfile(brief, p, …)     → the trip with the profile's answers where the trip's words left them open
//   profileOverrides(brief, p)    → "Any stops this trip (usually nonstop)"
//   profileQuestions(p, …)        → the ≤ 3 questions after the first trip's plans (none once asked)
//   learnProposal(p, run)         → one "Remember …?" from the last 3 trips' picks, or null
//
// #57: the profile is never a hidden hard rule. The trip's words > the trip's edited chips > the profile >
// code defaults. Accessibility is never learned or proposed (only the traveler sets it).
// ============================================================================

export const PROFILE_VERSION = 1;
export const PROFILE_MAX_BYTES = 4096;
export const PROFILE_BLOCK_MAX = 400;

const opts = (list) => list.map(([value, label]) => ({ value, label }));

/** The 15 fields in their 6 groups (spec §1). kind: one (a choice), many (a set), order (ranked), words, notes, home, party, airlines, access. */
export const PROFILE_GROUPS = [
  { key: 'from', title: 'Where from', fields: [
    { key: 'home', label: 'Home airports', kind: 'home', learn: true },
  ] },
  { key: 'who', title: 'Who travels', fields: [
    { key: 'party', label: 'Usual party', kind: 'party', learn: true },
  ] },
  { key: 'flights', title: 'Flights', fields: [
    { key: 'stops', label: 'Stops', kind: 'one', learn: true, options: opts([['nonstop', 'Nonstop only'], ['if_possible', 'Nonstop if possible'], ['any', 'Any']]) },
    { key: 'cabin', label: 'Cabin', kind: 'one', learn: true, options: opts([['economy', 'Economy'], ['premium_economy', 'Premium'], ['business', 'Business'], ['first', 'First']]) },
    { key: 'times', label: 'Flight times', kind: 'many', learn: true, options: opts([['no_red_eye', 'No red-eyes'], ['after_7', 'No departures before 7 am'], ['land_evening', 'Land by evening']]) },
    { key: 'airlines', label: 'Airlines', kind: 'airlines', learn: true },
  ] },
  { key: 'stays', title: 'Stays', fields: [
    { key: 'stay_kind', label: 'Kind of stay', kind: 'one', learn: true, options: opts([['city_hotel', 'City hotel'], ['resort', 'Resort'], ['all_inclusive', 'All-inclusive'], ['apartment', 'Apartment'], ['villa_lodge', 'Villa or lodge'], ['any', 'Any']]) },
    { key: 'hotel_class', label: 'Hotel class', kind: 'one', learn: true, options: opts([['any', 'Any'], ['3', '3★ and up'], ['4', '4★ and up'], ['5', '5★']]) },
    { key: 'location', label: 'Location style', kind: 'one', learn: true, options: opts([['central', 'Central and walkable'], ['quiet', 'Quiet'], ['nature', 'By the beach or nature'], ['none', 'No preference']]) },
    { key: 'must_haves', label: 'Must-haves', kind: 'many', learn: true, options: opts([['free_cancellation', 'Free cancellation'], ['breakfast', 'Breakfast'], ['pool', 'Pool'], ['gym', 'Gym'], ['parking', 'Parking'], ['kitchen', 'Kitchen'], ['ac', 'Air conditioning']]) },
  ] },
  { key: 'matters', title: 'What matters most', fields: [
    { key: 'priorities', label: 'Priorities', kind: 'order', learn: true, options: opts([['price', 'Price'], ['rating', 'Rating'], ['location', 'Location'], ['comfort', 'Comfort'], ['flexibility', 'Flexibility'], ['nonstop', 'Nonstop']]) },
    { key: 'budget_style', label: 'Budget style', kind: 'one', learn: true, options: opts([['saver', 'Saver'], ['balanced', 'Balanced'], ['comfort', 'Comfort'], ['treat', 'Treat']]) },
    { key: 'drive', label: 'Driving from the airport', kind: 'words', learn: true, max: 80 },
  ] },
  { key: 'needs', title: 'Avoid and needs', fields: [
    { key: 'avoid', label: 'Avoid', kind: 'notes', learn: true, max: 60, count: 5 },
    { key: 'access', label: 'Accessibility', kind: 'access', learn: false, options: opts([['step_free', 'Step-free'], ['lift', 'Lift'], ['accessible_room', 'Accessible room'], ['airport_assistance', 'Airport assistance']]) },
  ] },
];
export const PROFILE_FIELDS = PROFILE_GROUPS.flatMap((g) => g.fields);
export const PROFILE_KEYS = PROFILE_FIELDS.map((f) => f.key);
export const PROFILE_SOURCES = ['asked', 'said', 'confirmed'];
const FIELD = Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, f]));
export const profileField = (key) => FIELD[key] || null;
/** Never learned or proposed from behaviour (spec §1, §5). */
export const NEVER_LEARNED = ['access'];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CITY_RE = /^[a-z0-9_]{2,40}$/;
const RUN_RE = /^[0-9a-f-]{36}$/;
const words = (v, max) => (typeof v === 'string' ? v.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Q2 (Kamal: names only): a loyalty programme or airline name, never a member number (5+ digits in a row is a number). */
const nameOnly = (v, max = 40) => { const w = words(v, max); return w && !/\d{5,}/.test(w.replace(/[\s-]/g, '')) ? w : ''; };
const uniq = (xs) => [...new Set(xs)];
const optIn = (f, v) => f.options.some((o) => o.value === v);

/** One field's value, cleaned; null when it isn't one. */
export function cleanFieldValue(key, v) {
  const f = FIELD[key];
  if (!f || v === null || v === undefined) return null;
  if (f.kind === 'one') return typeof v === 'string' && optIn(f, v) ? v : null;
  if (f.kind === 'many' || f.kind === 'order') {
    if (!Array.isArray(v)) return null;
    const out = uniq(v.filter((x) => typeof x === 'string' && optIn(f, x))).slice(0, f.options.length);
    return out.length ? out : null;
  }
  if (f.kind === 'words') { const w = words(v, f.max); return w || null; }
  if (f.kind === 'notes') {
    const list = (Array.isArray(v) ? v : [v]).map((x) => words(x, f.max)).filter(Boolean);
    return list.length ? uniq(list).slice(0, f.count) : null;
  }
  if (f.kind === 'home') {
    const list = (Array.isArray(v) ? v : [v]).filter((h) => h && typeof h === 'object' && CITY_RE.test(String(h.city || '')))
      .map((h) => ({ city: h.city, name: words(h.name, 60) || h.city }));
    const seen = new Set();
    const out = list.filter((h) => !seen.has(h.city) && seen.add(h.city)).slice(0, 3);
    return out.length ? out : null;
  }
  if (f.kind === 'party') {
    if (!v || typeof v !== 'object' || !Number.isInteger(v.adults) || v.adults < 1 || v.adults > 9) return null;
    const children = (Array.isArray(v.children) ? v.children : []).filter((a) => Number.isInteger(a) && a >= 0 && a <= 17).slice(0, 8);
    return { adults: v.adults, children };
  }
  if (f.kind === 'airlines') {
    if (!v || typeof v !== 'object') return null;
    const list = (x) => uniq((Array.isArray(x) ? x : []).map((s) => nameOnly(s)).filter(Boolean)).slice(0, 5);
    const out = { prefer: list(v.prefer), avoid: list(v.avoid), programmes: list(v.programmes) };
    return out.prefer.length || out.avoid.length || out.programmes.length ? out : null;
  }
  if (f.kind === 'access') {
    if (!v || typeof v !== 'object') return null;
    const needs = uniq((Array.isArray(v.needs) ? v.needs : []).filter((x) => typeof x === 'string' && optIn(f, x)));
    const note = words(v.note, 80);
    return needs.length || note ? { needs, ...(note ? { note } : {}) } : null;
  }
  return null;
}

/**
 * The chat's profile tool fills `value` as a short string (its template, #58): an id, ids joined by commas, "2,7,5" for
 * a party (adults, then children's ages), "prefer:…;avoid:…;programmes:…" for airlines, else their words. This only
 * splits that template; it never reads the traveler's words. cityOf(name) → a city key for home. null when it isn't one.
 * @param {string} key @param {string} s @param {(name: string) => (string | null)} [cityOf] @param {any} [now]
 */
export function valueFromTool(key, s, cityOf = () => null, now = null) {
  const f = FIELD[key];
  const t = words(s, 200);
  if (!f || !t) return null;
  const list = () => t.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  if (f.kind === 'one') return cleanFieldValue(key, t);
  if (f.kind === 'many' || f.kind === 'order') return cleanFieldValue(key, list());
  if (f.kind === 'words') return cleanFieldValue(key, t);
  if (f.kind === 'notes') return cleanFieldValue(key, [...((now && now.f && now.f[key] && now.f[key].v) || []), t]);
  if (f.kind === 'party') { const n = t.split(/[,\s]+/).map(Number).filter(Number.isInteger); return cleanFieldValue(key, { adults: n[0], children: n.slice(1) }); }
  if (f.kind === 'home') return cleanFieldValue(key, list().map((name) => ({ city: cityOf(name), name })).filter((h) => h.city));
  if (f.kind === 'airlines') {
    const part = (k) => { const m = new RegExp(`${k}\\s*:([^;]*)`, 'i').exec(t); return m ? m[1].split(',') : []; };
    return cleanFieldValue(key, { prefer: part('prefer'), avoid: part('avoid'), programmes: part('programmes') });
  }
  if (f.kind === 'access') {
    const ids = list().filter((x) => optIn(f, x));
    const note = list().filter((x) => !optIn(f, x)).join(', ');
    return cleanFieldValue(key, { needs: ids, note });
  }
  return null;
}

const keysIn = (v) =>uniq((Array.isArray(v) ? v : []).filter((k) => PROFILE_KEYS.includes(k)));

/**
 * The stored shape: { v, f: { <key>: { v: value, src, at } }, asked?, skip[], no_ask[], later{}, trips, picks[], offered? }.
 * Only known fields and values; picks are the last 3 trips' (code counts them); null when nothing is kept.
 */
export function cleanProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const f = {};
  for (const key of PROFILE_KEYS) {
    const e = p.f && p.f[key];
    if (!e || typeof e !== 'object') continue;
    const v = cleanFieldValue(key, e.v);
    if (v === null) continue;
    f[key] = { v, src: PROFILE_SOURCES.includes(e.src) ? e.src : 'confirmed', ...(DAY_RE.test(String(e.at || '')) ? { at: e.at } : {}) };
  }
  const later = {};
  for (const [k, n] of Object.entries(p.later && typeof p.later === 'object' ? p.later : {})) if (PROFILE_KEYS.includes(k) && Number.isInteger(n) && n >= 0) later[k] = n;
  const picks = (Array.isArray(p.picks) ? p.picks : []).filter((x) => x && RUN_RE.test(String(x.run || ''))).slice(-3)
    .map((x) => ({ run: x.run, ...(Number.isInteger(x.stops) && x.stops >= 0 && x.stops <= 3 ? { stops: x.stops } : {}), ...(typeof x.cabin === 'string' && optIn(FIELD.cabin, x.cabin) ? { cabin: x.cabin } : {}) }));
  const out = {
    v: PROFILE_VERSION, f,
    ...(DAY_RE.test(String(p.asked || '')) ? { asked: p.asked } : {}),
    skip: keysIn(p.skip), no_ask: keysIn(p.no_ask), later,
    trips: Number.isInteger(p.trips) && p.trips >= 0 ? Math.min(p.trips, 9999) : 0,
    picks,
    ...(RUN_RE.test(String(p.offered || '')) ? { offered: p.offered } : {}),
  };
  return JSON.stringify(out).length <= PROFILE_MAX_BYTES ? out : null;
}

export const emptyProfile = () => cleanProfile({});
const has = (p, key) => Boolean(p && p.f && p.f[key]);
export const profileValue = (p, key) => (has(p, key) ? p.f[key].v : null);

/**
 * One change from a tap (the page) or a confirmed chat yes (the server's profile tool). Never throws; an unknown op
 * or value leaves the profile as it was. op: { set: { key: value }, src } | { forget: [keys] } | { skip: [keys] } |
 * { asked: true } | { later: key } | { no_ask: key } | { pick: { run, stops, cabin } } | { offered: run }.
 * @returns {any}
 */
export function profileOp(profile, op, today) {
  const p = cleanProfile(profile) || emptyProfile();
  const at = DAY_RE.test(String(today || '')) ? today : new Date().toISOString().slice(0, 10);
  if (!op || typeof op !== 'object') return p;
  const next = JSON.parse(JSON.stringify(p));
  if (op.set && typeof op.set === 'object') {
    const src = PROFILE_SOURCES.includes(op.src) ? op.src : 'confirmed';
    for (const [key, val] of Object.entries(op.set)) {
      const v = cleanFieldValue(key, val);
      if (v !== null) { next.f[key] = { v, src, at }; next.skip = next.skip.filter((k) => k !== key); }
    }
  }
  for (const key of keysIn(op.forget)) delete next.f[key];
  if (Array.isArray(op.skip)) { next.skip = uniq([...next.skip, ...keysIn(op.skip)]); next.asked = next.asked || at; }
  if (op.asked === true) next.asked = next.asked || at;
  if (PROFILE_KEYS.includes(op.later)) next.later[op.later] = next.trips; // Not now: waits 3 trips
  if (PROFILE_KEYS.includes(op.no_ask)) next.no_ask = uniq([...next.no_ask, op.no_ask]); // Don't ask: per field, for good
  if (op.pick && typeof op.pick === 'object' && RUN_RE.test(String(op.pick.run || ''))) {
    const one = cleanProfile({ picks: [op.pick] });
    const entry = one && one.picks[0];
    if (entry) {
      const was = next.picks.findIndex((x) => x.run === entry.run);
      if (was >= 0) next.picks[was] = entry; else { next.picks = [...next.picks, entry].slice(-3); next.trips += 1; }
    }
  }
  if (RUN_RE.test(String(op.offered || ''))) next.offered = op.offered;
  return cleanProfile(next) || p;
}

// ---- Words, for the page and the AI ----------------------------------------------------------------

const label = (key, v) => { const o = FIELD[key].options.find((x) => x.value === v); return o ? o.label : String(v); };
const partyText = (v) => `${v.adults} adult${v.adults === 1 ? '' : 's'}${v.children.length ? `, ${v.children.length} child${v.children.length === 1 ? '' : 'ren'} (${v.children.join(', ')})` : ''}`;
const iataOf = (places, city) => (places && places.cities && places.cities[city] && places.cities[city].airport) || '';

/** One field's value in plain words ("Nonstop only", "Rating, then location"). */
export function fieldText(key, v, places = null) {
  const f = FIELD[key];
  if (!f || v === null || v === undefined) return '';
  if (f.kind === 'one') return label(key, v);
  if (f.kind === 'many') return v.map((x) => label(key, x)).join(', ');
  if (f.kind === 'order') return v.map((x, i) => (i ? label(key, x).toLowerCase() : label(key, x))).join(', then ');
  if (f.kind === 'words') return v;
  if (f.kind === 'notes') return v.join('; ');
  if (f.kind === 'home') return v.map((h) => { const a = iataOf(places, h.city); return a ? `${h.name}, ${a}` : h.name; }).join(' · ');
  if (f.kind === 'party') return partyText(v);
  if (f.kind === 'airlines') return [v.prefer.length ? `prefer ${v.prefer.join(', ')}` : '', v.avoid.length ? `avoid ${v.avoid.join(', ')}` : '', v.programmes.length ? `programmes ${v.programmes.join(', ')}` : ''].filter(Boolean).join('; ');
  if (f.kind === 'access') return [...v.needs.map((x) => label(key, x)), v.note || ''].filter(Boolean).join(', ');
  return '';
}

/** Where a value came from, in grey on the page: "asked · Nov 25". */
export function sourceText(e) {
  if (!e) return '';
  const src = { asked: 'you answered', said: 'you said', confirmed: 'you confirmed' }[e.src] || 'you confirmed';
  if (!e.at) return src;
  const d = new Date(`${e.at}T12:00:00Z`);
  return `${src} · ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/**
 * The compact block the trip reading, Discover and the chat read as facts (spec §3): ≤ 400 characters, labelled.
 * Accessibility and Avoid are always passed (first, so a long profile never cuts them); '' when nothing is set.
 * omit: fields the code applies itself (the trip reading: home, party, stops, cabin, so a saved value is never read as said).
 */
export const CODE_APPLIED = ['home', 'party', 'stops', 'cabin'];
export function profileBlock(profile, places = null, omit = []) {
  const p = cleanProfile(profile);
  if (!p || !Object.keys(p.f).length) return '';
  const order = ['access', 'avoid', 'priorities', 'party', 'home', 'stops', 'cabin', 'budget_style', 'stay_kind', 'hotel_class', 'location', 'must_haves', 'times', 'airlines', 'drive'];
  const head = "Saved profile (facts; this trip's words win; never quote it as their words):";
  let out = head;
  for (const key of order) {
    if (!has(p, key) || omit.includes(key)) continue;
    const part = ` ${FIELD[key].label.toLowerCase()}: ${fieldText(key, p.f[key].v, places)};`;
    if ((out + part).length > PROFILE_BLOCK_MAX) {
      if (key === 'access' || key === 'avoid') out = (out + part).slice(0, PROFILE_BLOCK_MAX); // never dropped
      continue;
    }
    out += part;
  }
  return out === head ? '' : out.slice(0, PROFILE_BLOCK_MAX);
}

// ---- Ranking (spec §3: a code formula) -------------------------------------------------------------

export const PRIORITY_MULT = [2.0, 1.6, 1.3];
export const BUDGET_PRICE_MULT = { saver: 1.5, balanced: 1, comfort: 0.75, treat: 0.5 };
export const PRIORITY_WORDS = { price: 'price', rating: 'rating', location: 'location', comfort: 'comfort', flexibility: 'flexibility', nonstop: 'nonstop' };

/**
 * The multipliers for rank.js rankWeights: each priority 1st ×2.0, 2nd ×1.6, 3rd ×1.3, others ×1.0; the budget style
 * scales price on top. null when the profile ranks nothing (no priorities, Balanced or no budget style): the code's
 * own weights stand and nothing is said.
 */
export function profileRank(profile) {
  const p = cleanProfile(profile);
  const order = (p && profileValue(p, 'priorities')) || [];
  const style = (p && profileValue(p, 'budget_style')) || 'balanced';
  if (!order.length && style === 'balanced') return null;
  const m = Object.fromEntries(Object.keys(PRIORITY_WORDS).map((k) => [k, 1]));
  order.forEach((k, i) => { m[k] = PRIORITY_MULT[i] || 1; });
  return { order, mult: m, price: m.price * BUDGET_PRICE_MULT[style], style };
}

/** "Ranked for you: rating, then location" (the step says it once). kind: which priorities rank that step. */
export function rankedForText(rank, kind = 'hotel') {
  if (!rank || !rank.order.length) return '';
  const own = kind === 'flight' ? ['price', 'comfort', 'nonstop'] : ['price', 'rating', 'location', 'comfort', 'flexibility'];
  const list = rank.order.filter((k) => own.includes(k)).slice(0, 3).map((k) => PRIORITY_WORDS[k]);
  if (!list.length) return '';
  return `Ranked for you: ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')}, then ${list[list.length - 1]}`}`;
}

// ---- The trip (spec §3: the trip's words win) ------------------------------------------------------

const said = (m) => m === 'read' || m === 'inferred' || m === 'set';
/** The trip's words (or the traveler's own chip) settled stops: a nonstop wish read, a stops limit read, or an answer. */
const stopsOwn = (b) => {
  const t = b.toggles && b.toggles.nonstop_only;
  return Boolean((t && (t.on || t.mark === 'set')) || (b.prefs && b.prefs.max_stops) || (b.ai_answered || []).includes('stops'));
};
const STOPS_ANSWER = { nonstop: 0, if_possible: 1, any: 2 }; // the stops question's options, in order

/**
 * The trip with the profile's answers where the trip's own words (and edited chips) left them open (spec §3, AC5, AC6):
 * where from (home, first), who (usual party), stops (the stops question's own answers) and cabin. Each is the trip's
 * then, shown "from your profile"; the words always win. deps: { setBriefField, answerAiQuestion, places }.
 * → { brief, used: [field keys] }. Never throws.
 */
export function applyProfile(brief, profile, deps) {
  const p = cleanProfile(profile);
  const used = [];
  if (!brief || !p || !deps) return { brief, used };
  const { setBriefField, answerAiQuestion, places } = deps;
  let b = brief;
  const tryDo = (fn) => { try { const n = fn(); if (n) { b = n; return true; } } catch { /* the question asks */ } return false; };
  const home = profileValue(p, 'home');
  if (home && b.origin && !b.origin.value && !(b.unknown_places || []).some((u) => u.role === 'origin') && places.cities[home[0].city]) {
    if (tryDo(() => setBriefField(b, 'origin', home[0].city, places))) used.push('home');
  }
  const party = profileValue(p, 'party');
  if (party && b.travelers && !said(b.travelers.mark)) {
    if (tryDo(() => setBriefField(b, 'travelers', { adults: party.adults, children: party.children }, places))) used.push('party');
  }
  const stops = profileValue(p, 'stops');
  const q = (b.questions || []).find((x) => x.ai === 'stops');
  if (stops && q && !stopsOwn(b)) {
    if (tryDo(() => answerAiQuestion(b, q, STOPS_ANSWER[stops], places))) used.push('stops');
  }
  const cabin = profileValue(p, 'cabin');
  if (cabin && cabin !== 'economy' && b.cabin && !said(b.cabin.mark)) {
    if (tryDo(() => setBriefField(b, 'cabin', cabin, places))) used.push('cabin');
  }
  return { brief: b, used };
}

/** The trip's words beat the profile; said once in the summary (AC5): "Any stops this trip (usually nonstop)". */
export function profileOverrides(brief, profile) {
  const p = cleanProfile(profile);
  if (!brief || !p) return [];
  const out = [];
  const stops = profileValue(p, 'stops');
  if (stops) {
    const t = brief.toggles && brief.toggles.nonstop_only;
    const ms = brief.prefs && brief.prefs.max_stops;
    const fromWords = Boolean((t && t.on && t.mark !== 'set' && t.mark !== 'default') || (ms && ms.said));
    if (fromWords) {
      const tripAny = !(t && t.on) && ms && ms.value >= 1;
      const tripNon = (t && t.on && t.strength !== 'soft') || (ms && ms.value === 0);
      if (stops === 'nonstop' && tripAny) out.push(`${ms.value >= 2 ? 'Any stops' : 'Up to 1 stop'} this trip (usually nonstop)`);
      else if (stops === 'any' && tripNon) out.push('Nonstop this trip (usually any stops)');
    }
  }
  const cabin = profileValue(p, 'cabin');
  if (cabin && brief.cabin && (brief.cabin.mark === 'read' || brief.cabin.mark === 'inferred') && brief.cabin.value !== cabin) {
    out.push(`${label('cabin', brief.cabin.value === 'premium_economy' ? 'premium_economy' : brief.cabin.value)} this trip (usually ${label('cabin', cabin).toLowerCase()})`);
  }
  return out;
}

// ---- Asked once, in the chat; learned with a yes (spec §2) -----------------------------------------

export const PROFILE_INTRO = { 1: 'One quick one so next time is faster.', 2: 'Two quick ones so next time is faster.', 3: 'Three quick ones so next time is faster.' };

/**
 * The questions after the first trip's plans land (AC1): at most 3, each skippable, never again once asked.
 * trip: { party, home } of this trip, for the confirms ("Usually 2 adults?", "Seattle, SEA?").
 */
export function profileQuestions(profile, trip = {}, places = null) {
  const p = cleanProfile(profile) || emptyProfile();
  if (p.asked) return [];
  const qs = [];
  const open = (key) => !has(p, key) && !p.skip.includes(key);
  if (open('priorities')) qs.push({ key: 'priorities', kind: 'order', text: 'What matters most when we rank? Tap in order.', options: FIELD.priorities.options });
  if (open('party') && trip.party && Number.isInteger(trip.party.adults)) {
    const v = cleanFieldValue('party', trip.party);
    if (v) qs.push({ key: 'party', kind: 'confirm', text: `Do you usually travel as ${partyText(v)}?`, value: v, yes: 'Yes, usually' });
  }
  if (open('home') && trip.home && CITY_RE.test(String(trip.home.city || ''))) {
    const v = cleanFieldValue('home', [trip.home]);
    if (v) { const a = iataOf(places, v[0].city); qs.push({ key: 'home', kind: 'confirm', text: `Is ${v[0].name}${a ? `, ${a}` : ''} your home airport?`, value: v, yes: 'Yes' }); }
  }
  return qs.slice(0, 3);
}

/**
 * One "Remember …?" from the last 3 trips' picks (AC3): nonstop picked on 2 of them, or the same cabin above Economy.
 * Never for a field already set, one they said Don't ask to, one waiting after Not now (3 trips), accessibility, or a
 * trip already offered one (at most one per trip). → { key, value, text } or null.
 */
export function learnProposal(profile, run) {
  const p = cleanProfile(profile);
  if (!p || (run && p.offered === run)) return null;
  const free = (key) => !has(p, key) && !p.no_ask.includes(key) && !NEVER_LEARNED.includes(key) && !(key in p.later && p.trips < p.later[key] + 3);
  const last = p.picks.slice(-3);
  if (free('stops') && last.filter((x) => x.stops === 0).length >= 2) return { key: 'stops', value: 'nonstop', text: 'Remember that you prefer nonstop?' };
  if (free('cabin')) {
    for (const c of ['premium_economy', 'business', 'first']) {
      if (last.filter((x) => x.cabin === c).length >= 2) return { key: 'cabin', value: c, text: `Remember that you usually fly ${label('cabin', c).toLowerCase()}?` };
    }
  }
  return null;
}
