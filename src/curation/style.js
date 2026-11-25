// RESORT-1 (Kamal: "Aruba is similar to the Caribbean. I would look for resorts, not cities, so the AI needs to
// understand it"): the kind of stay a trip is about, as the AI read it (lib/stay-style.ts), and what each hotel is
// judged to be (lib/hotel-stories.ts, once per hotel). Code only checks and orders; it never reads the traveler's words.
//
//   brief.toggles.stay_style = { on, kind, strength: 'hard' | 'soft', mark, said, lean? }
//     hard = said plainly: only those (none found: said so, the closest shown); soft = those first;
//     lean = not said: the AI's assumption from the place (Aruba), soft, shown and changeable.
//   stay.stay_kinds = ['resort', 'beachfront', 'all_inclusive', 'villa'] the AI's stored judgment, or absent when the
//     hotel wasn't judged: then only what the source's own property type says.
// 2-city trips keep today's hotel step (styleWant is null there).
// RESORT-2 (decision 114): one decision per trip (lib/stay-style.ts) gives the stay region (brief.prefs.area, spread:
// 1-4 areas, hotels only) and the gateway airport (brief.gateway, flights only).

export const STYLE_KINDS = ['resort', 'beach_resort', 'all_inclusive', 'villa'];
/** What a hotel can be judged to be. */
export const HOTEL_KINDS = ['resort', 'beachfront', 'all_inclusive', 'villa'];
const STYLE_LABEL = { resort: 'Resorts', beach_resort: 'Resorts', all_inclusive: 'All-inclusive', villa: 'Villas and lodges' };
const STYLE_PLURAL = { resort: 'resorts', beach_resort: 'resorts', all_inclusive: 'all-inclusive stays', villa: 'villas and lodges' };
export const styleLabel = (kind) => STYLE_LABEL[kind] || 'Resorts';
export const stylePlural = (kind) => STYLE_PLURAL[kind] || 'resorts';

/** The kind of stay this trip wants, or null (none, switched off, a 2-city trip). */
export function styleWant(brief) {
  const t = brief && brief.toggles && brief.toggles.stay_style;
  if (!t || !t.on || !STYLE_KINDS.includes(t.kind) || (Array.isArray(brief.cities) && brief.cities.length > 1)) return null;
  return t;
}
export const styleFirm = (brief) => { const t = styleWant(brief); return Boolean(t && t.strength === 'hard'); };
/** A trip spread over an island or a coast (the AI's stay areas), not centred on a town. */
export function styleSpread(brief) {
  const a = brief && brief.prefs && brief.prefs.area;
  return Boolean(a && a.ai && a.spread === true);
}

/** The source's own property type as a kind (data, not the traveler's words): used when a hotel was never judged. */
export function kindsOfType(type) {
  const t = typeof type === 'string' ? type.toLowerCase() : '';
  const out = [];
  if (/resort/.test(t)) out.push('resort');
  if (/all[- ]inclusive/.test(t)) out.push('all_inclusive');
  if (/villa|lodge/.test(t)) out.push('villa');
  return out;
}
/** What a hotel is: the source's own type, and the AI's stored judgment when there is one. */
export const hotelKinds = (s) => { const own = kindsOfType(s && s.type); return s && Array.isArray(s.stay_kinds) ? HOTEL_KINDS.filter((k) => own.includes(k) || s.stay_kinds.includes(k)) : own; };
/** Every board of the offer is all-inclusive: the rate's own data. */
const rateAllIn = (s) => Boolean(s && s.board_all_inclusive === true);

/**
 * 2 = what they want; 1 = close to it (a beachfront hotel, a resort that isn't all-inclusive); 0 = another kind.
 * RESORT-2 (Kamal: a resort on the beach in the Bahamas returned "No plan"): a "beach resort" is a resort in the stay
 * region (its areas are beaches). Being on the sand, as its listing says, orders it first and never drops a resort
 * whose short text just doesn't say so (live: Baha Mar, The Reef at Atlantis).
 */
export function styleRank(s, kind) {
  const k = hotelKinds(s);
  const has = (x) => k.includes(x);
  if (kind === 'all_inclusive') return has('all_inclusive') || rateAllIn(s) ? 2 : has('resort') ? 1 : 0;
  if (kind === 'beach_resort') return has('resort') ? 2 : has('beachfront') ? 1 : 0;
  if (kind === 'villa') return has('villa') ? 2 : 0;
  return has('resort') ? 2 : has('beachfront') || has('all_inclusive') || rateAllIn(s) ? 1 : 0;
}
export const styleFits = (s, kind) => styleRank(s, kind) === 2;
/** (a, b) → the stays they want first (0 when the trip wants no kind). */
export function styleFirst(brief) {
  const t = styleWant(brief);
  const on = (s) => styleRank(s, t.kind) + (t.kind === 'beach_resort' && hotelKinds(s).includes('beachfront') ? 0.5 : 0);
  return t ? (a, b) => on(b) - on(a) : () => 0;
}
/** The pool the picks and plans come from: the stays that fit when any does, else the closest to it, else all. */
export function stylePool(stays, brief) {
  const t = styleWant(brief);
  if (!t) return stays;
  const top = Math.max(0, ...stays.map((s) => styleRank(s, t.kind)));
  return top > 0 ? stays.filter((s) => styleRank(s, t.kind) === top) : stays;
}

/**
 * A card's kinds in words, only what was judged or the source's type says: "Beachfront resort · all-inclusive offered".
 * by: 'ai' → the page labels it AI; 'type' → the source's own property type.
 */
export function kindsText(s) {
  const k = hotelKinds(s);
  if (!k.length) return null;
  const main = k.includes('resort') ? (k.includes('beachfront') ? 'Beachfront resort' : 'Resort') : k.includes('villa') ? (k.includes('beachfront') ? 'Beachfront villa or lodge' : 'Villa or lodge') : k.includes('beachfront') ? 'Beachfront' : '';
  const text = [main, k.includes('all_inclusive') ? (main ? 'all-inclusive offered' : 'All-inclusive offered') : ''].filter(Boolean).join(' · ');
  return { text, by: Array.isArray(s.stay_kinds) ? 'ai' : 'type' };
}

/**
 * On a spread-out trip, the beach, resort area or town a stay is in ("in the Palm Beach area"), as judged once per hotel
 * from its listing; '' when not known, or on any other trip. Never a distance: the AI's points are only good enough to
 * search around (live: Palm Beach came 2.7 km off), so no km or minutes are claimed from them.
 */
export function nearAreaText(s) {
  const n = s && s.near_area;
  return n && typeof n.name === 'string' && n.name ? `in the ${n.name} area` : '';
}
/** The stay is on a spread-out trip: measured to no centre. */
export const inSpread = (s) => Boolean(s && s.near_area);

/** RESORT-2: a stay shown on an "only resorts" trip that is not one, as far as its listing says: said on its card. */
export function notKindText(s, brief) {
  const t = styleWant(brief);
  if (!t || t.strength !== 'hard' || styleFits(s, t.kind)) return '';
  return { all_inclusive: 'Not listed as all-inclusive', villa: 'Not listed as a villa or lodge' }[t.kind] || 'Not listed as a resort';
}
/** The chip: 'Only resorts (you said "resorts")', 'Resorts first (our guess for Aruba)'. */
export function styleChipText(t, place = '') {
  const many = stylePlural(t.kind);
  const what = t.kind === 'beach_resort' ? (t.strength === 'hard' ? 'Only resorts, beachfront first' : 'Beachfront resorts first') : t.strength === 'hard' ? `Only ${many}` : `${many.charAt(0).toUpperCase()}${many.slice(1)} first`;
  const why = t.mark === 'set' ? ' (you set it)' : t.lean ? ` (our guess${place ? ` for ${place}` : ''})` : t.said ? ` (you said "${t.said}")` : '';
  return `${what}${why}`;
}
/** The menu under the chip. */
export function styleMenu(t) {
  return [
    { label: `Only ${stylePlural(t.kind)}`, value: { on: true, kind: t.kind, strength: 'hard' }, current: t.on && t.strength === 'hard' },
    ...STYLE_KINDS.map((k) => ({ label: `${k === 'beach_resort' ? 'Beachfront resorts' : styleLabel(k)} first`, value: { on: true, kind: k, strength: 'soft' }, current: t.on && t.kind === k && t.strength !== 'hard' })),
    { label: 'Any kind of stay', value: { on: false }, current: !t.on },
  ];
}

/** Checked: the toggle as the browser sends it, or null when its shape is wrong. */
export function checkStyle(t) {
  if (!t || typeof t !== 'object' || typeof t.on !== 'boolean' || !STYLE_KINDS.includes(t.kind)) return null;
  if (!['hard', 'soft'].includes(t.strength) || !['read', 'inferred', 'set'].includes(t.mark)) return null;
  return { on: t.on, kind: t.kind, strength: t.strength, mark: t.mark, said: typeof t.said === 'string' ? t.said.replace(/[<>{}]/g, ' ').slice(0, 40) : '', ...(t.lean === true ? { lean: true } : {}) };
}
