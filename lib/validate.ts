// A brief sent back by the browser is untrusted: check every field the search
// reads before it can drive a paid call. Returns a clean brief or throws.

import { finishBrief, CABINS, defaultHotelClass } from '../src/intake/parse.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TOGGLES = ['nonstop_only', 'no_overnight', 'depart_after', 'arrive_before', 'checked_bags', 'walkable', 'free_cancellation_only', 'separate_beds', 'must_haves'];
const MUST = new Set(['parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac', 'breakfast']);
const MARKS = new Set(['read', 'inferred', 'default', 'set']);

export class BadBrief extends Error {}

export function validateBrief(input: any, places: any, today: string): any {
  const fail = (m: string): never => { throw new BadBrief(m); };
  if (!input || typeof input !== 'object') fail('brief missing');
  const b = structuredClone(input);
  if (!(b.origin?.value in places.cities)) fail('unknown origin');
  if (!(b.destination?.value in places.cities)) fail('unknown destination');
  if (b.origin.value === b.destination.value) fail('origin equals destination');
  const d = b.dates || {};
  if (!ISO.test(d.start) || !ISO.test(d.end) || d.end <= d.start || d.start < today) fail('bad dates');
  d.nights = Math.round((Date.parse(d.end) - Date.parse(d.start)) / 86400000);
  if (d.nights < 1 || d.nights > 21) fail('nights out of range');
  const t = b.travelers || {};
  if (!Number.isInteger(t.adults) || t.adults < 1) fail('bad adults');
  if (!Array.isArray(t.children) || t.children.some((a: any) => !Number.isInteger(a) || a < 0 || a > 17)) fail('bad children');
  if (t.adults + t.children.length > 6) fail('too many travelers');
  if (b.budget?.amount !== null && b.budget?.amount !== undefined && !(Number.isFinite(b.budget.amount) && b.budget.amount > 0)) fail('bad budget');
  if (!CABINS.includes(b.cabin?.value) || !MARKS.has(b.cabin?.mark)) fail('bad cabin');
  // Hotel class (Loop 1, R16): absent on a page from before Loop 1 → the default (no check).
  if (b.toggles && b.toggles.hotel_class === undefined) b.toggles.hotel_class = defaultHotelClass();
  const hc = b.toggles?.hotel_class;
  if (hc && hc.strength !== undefined && hc.strength !== 'soft' && hc.strength !== 'hard') fail('bad hotel class');
  if (hc && hc.said !== undefined && (typeof hc.said !== 'string' || hc.said.length > 30)) fail('bad hotel class');
  if (!hc || typeof hc.on !== 'boolean' || !MARKS.has(hc.mark) || typeof hc.budget !== 'boolean'
    || !Number.isInteger(hc.min_stars) || hc.min_stars < 1 || hc.min_stars > 5 || (hc.on && hc.budget)) fail('bad hotel class');
  for (const k of TOGGLES) {
    const g = b.toggles?.[k];
    if (!g || typeof g.on !== 'boolean' || !MARKS.has(g.mark)) fail(`bad toggle ${k}`);
    // R22: soft or hard, if said; anything else is refused.
    if (g.strength !== undefined && g.strength !== 'soft' && g.strength !== 'hard') fail(`bad toggle ${k}`);
  }
  for (const k of ['depart_after', 'arrive_before']) if (!/^\d{2}:\d{2}$/.test(b.toggles[k].value)) fail(`bad ${k}`);
  if (!Array.isArray(b.toggles.must_haves.items) || b.toggles.must_haves.items.some((i: any) => !MUST.has(i))) fail('bad must-haves');
  const city = places.cities[b.destination.value];
  b.anchor = { value: city.anchor || city.name, mark: MARKS.has(b.anchor?.mark) ? b.anchor.mark : 'default', said: null };
  b.extra_destinations = [];
  b.notes = Array.isArray(b.notes) ? b.notes.filter((n: any) => typeof n === 'string').slice(0, 5) : [];
  b.text = typeof b.text === 'string' ? b.text.slice(0, 1000) : '';
  // R17 wishes are only shown back, never searched: keep short strings, drop anything else.
  b.wishes = Array.isArray(b.wishes) ? b.wishes.filter((w: any) => typeof w === 'string' && w.trim()).map((w: string) => w.slice(0, 60)).slice(0, 10) : [];
  const out = finishBrief(b, places);
  if (out.unsupported) fail(`not supported: ${out.unsupported}`);
  return out;
}
