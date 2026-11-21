// Roadmap #18 "Keep my place": the pure parts, kept out of app.js so they can be tested in Node.
// The Plans page remembers, per run, the chosen flight and hotel, the open step, each "See all"
// list (open, sort, filters, rows shown), the picks being compared (#17), the cabin, the
// scroll position, each city's hotel category and rows shown (#80) and its Grid or Map view,
// in sessionStorage.
// Storage can be off, full or throw (private mode, blocked site data): every read and write
// here is wrapped, and the page works without it. Only ids and view state are kept: no names,
// dates, prices or anything the traveler typed. Roadmap #27: also a 2-city split chosen but not updated yet (pend).

const PLACE_PREFIX = 'itinera-place-';
const PLACE_ID_RE = /^[A-Za-z0-9._:~+-]{1,120}$/;
const PLACE_LIST_RE = /^mix[fh]\d?$/;
const PLACE_KEY_RE = /^[a-z0-9]{1,24}$/;
const PLACE_MAX_PARTS = 4;
const PLACE_MAX_LISTS = 12;
const PLACE_MAX_SHOWN = 500;
const PLACE_MAX_CMP = 2; // roadmap #17: two picks compared per part
const PLACE_MAX_Y = 200000;
// Decision #80: each city's hotel category ('rec', 'five' …) and rows shown, by its step ('mixh', 'mixh1').
const PLACE_CAT_RE = /^mixh\d?$/;

/** The tab's sessionStorage, or null when the browser refuses it (reading it can throw). */
export function sessionStore() {
  try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch { return null; }
}

const placeIdOk = (x) => typeof x === 'string' && PLACE_ID_RE.test(x);
const placeIdsOk = (v) => (Array.isArray(v) ? v.length >= 1 && v.length <= PLACE_MAX_PARTS && v.every(placeIdOk) : placeIdOk(v));

/**
 * A stored place, checked field by field: anything of the wrong shape is dropped, so a
 * hand-edited or older entry can't break the page. → { step, f, s, cabin, lists, cmp, cats, views, y } (each optional) | null.
 */
export function cleanPlace(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const p = {};
  if (raw.step === 'flight' || raw.step === 'hotel') p.step = raw.step;
  if (placeIdsOk(raw.f)) p.f = Array.isArray(raw.f) ? [...raw.f] : raw.f;
  if (placeIdsOk(raw.s)) p.s = Array.isArray(raw.s) ? [...raw.s] : raw.s;
  if (typeof raw.cabin === 'string' && PLACE_KEY_RE.test(raw.cabin.replace(/_/g, ''))) p.cabin = raw.cabin;
  if (raw.lists && typeof raw.lists === 'object' && !Array.isArray(raw.lists)) {
    const lists = {};
    for (const [name, ls] of Object.entries(raw.lists).slice(0, PLACE_MAX_LISTS)) {
      if (!PLACE_LIST_RE.test(name) || !ls || typeof ls !== 'object') continue;
      lists[name] = {
        open: ls.open === true,
        sort: typeof ls.sort === 'string' && PLACE_KEY_RE.test(ls.sort) ? ls.sort : 'rec',
        filters: Array.isArray(ls.filters) ? ls.filters.filter((k) => typeof k === 'string' && PLACE_KEY_RE.test(k)).slice(0, 8) : [],
        shown: Number.isInteger(ls.shown) && ls.shown > 0 ? Math.min(ls.shown, PLACE_MAX_SHOWN) : 0,
      };
      // Decision #75: a hotel list opened from a shelf's header keeps that shelf's filter.
      if (typeof ls.shelf === 'string' && PLACE_KEY_RE.test(ls.shelf)) lists[name].shelf = ls.shelf;
    }
    p.lists = lists;
  }
  // Roadmap #17: the picks being compared, per part: up to 2 ids each.
  if (raw.cmp && typeof raw.cmp === 'object' && !Array.isArray(raw.cmp)) {
    const cmp = {};
    for (const [name, ids] of Object.entries(raw.cmp).slice(0, PLACE_MAX_LISTS)) {
      if (!PLACE_LIST_RE.test(name) || !Array.isArray(ids)) continue;
      cmp[name] = ids.filter(placeIdOk).filter((x, i, a) => a.indexOf(x) === i).slice(0, PLACE_MAX_CMP);
    }
    p.cmp = cmp;
  }
  if (raw.cats && typeof raw.cats === 'object' && !Array.isArray(raw.cats)) {
    const cats = {};
    for (const [name, c] of Object.entries(raw.cats).slice(0, PLACE_MAX_PARTS)) {
      if (!PLACE_CAT_RE.test(name) || !c || typeof c !== 'object' || typeof c.key !== 'string' || !PLACE_KEY_RE.test(c.key)) continue;
      cats[name] = { key: c.key, shown: Number.isInteger(c.shown) && c.shown > 0 ? Math.min(c.shown, PLACE_MAX_SHOWN) : 0 };
    }
    p.cats = cats;
  }
  // The map-first hotel step (Designer option): each city's hotel view, 'grid' (the default) or 'map'.
  if (raw.views && typeof raw.views === 'object' && !Array.isArray(raw.views)) {
    const views = {};
    for (const [name, v] of Object.entries(raw.views).slice(0, PLACE_MAX_PARTS)) {
      if (PLACE_CAT_RE.test(name) && (v === 'map' || v === 'grid')) views[name] = v;
    }
    p.views = views;
  }
  if (Number.isFinite(raw.y) && raw.y >= 0) p.y = Math.min(Math.round(raw.y), PLACE_MAX_Y);
  // Roadmap #27: a 2-city split chosen on the stepper but not updated yet (nights per city).
  if (Array.isArray(raw.pend) && raw.pend.length === 2 && raw.pend.every((n) => Number.isInteger(n) && n >= 1 && n <= 99)) p.pend = [...raw.pend];
  return p;
}

/** The place kept for run `runId` in `storage`, or null (none, unreadable, or storage off). Never throws. */
export function readPlace(storage, runId) {
  if (!storage || !runId) return null;
  try {
    const raw = storage.getItem(PLACE_PREFIX + runId);
    return raw ? cleanPlace(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Keep `place` for run `runId`. → true when stored; false when storage is off or full. Never throws. */
export function writePlace(storage, runId, place) {
  if (!storage || !runId) return false;
  const clean = cleanPlace(place);
  if (!clean) return false;
  try {
    storage.setItem(PLACE_PREFIX + runId, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/** The one calm line when a kept or shared pick can't be shown as it was. kind: unknown | cabin | cabin_off (no cabin control). */
export function placeNote(kind, cabinName, baseName = 'Economy') {
  if (kind === 'cabin') return `${cabinName} prices aren't loaded in this tab, so this shows ${baseName}. Tap ${cabinName} to see its price.`;
  if (kind === 'cabin_off') return `${cabinName} prices aren't available here, so this shows ${baseName}.`;
  return "That pick isn't part of this trip's results, so this shows our suggestion.";
}
