// Kamal, round 6: "flight cards: show the cabin". One short, quiet label per flight, from the data only:
// the fare brand when the source names one ("Basic Economy", said as it comes), else the cabin each
// flight is booked in when the source lists it per flight, else the fare's cabin as the source states
// it, else the cabin the flight was searched in (#73 cabin flights), else the trip's (Economy when unsaid).
// Never a guess: a brand that names no cabin is shown beside the cabin it was searched in.

export const CABIN_WORDS = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };
export const MIXED_CABINS_TEXT = 'Mixed cabins';

const isCabin = (c) => typeof c === 'string' && Object.hasOwn(CABIN_WORDS, c);

/** A cabin value as the sources send it ("economy", "PREMIUM_ECONOMY", "Business") → our key, or null. */
export function cabinKey(v) {
  if (typeof v !== 'string') return null;
  const k = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return isCabin(k) ? k : null;
}

/** A fare brand as one calm label: trimmed, at most 32 characters; ALL CAPS becomes "Basic Economy". */
export function fareBrandText(v) {
  if (typeof v !== 'string') return '';
  let t = v.replace(/\s+/g, ' ').trim().slice(0, 32).trim();
  if (!t || /^(unknown|undefined|null|missing|n\/a)$/i.test(t)) return '';
  if (t === t.toUpperCase() && /[A-Z]{3}/.test(t)) t = t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return t;
}

/**
 * The cabin a flight is in, as our key (or 'mixed'): the fare's (the source's word, else the cabin it was
 * searched in, else the trip's), checked against each flight's own when the source lists them. Flights that
 * list no cabin are taken to be in the fare's; any disagreement is "Mixed cabins", never one of them.
 */
export function flightCabinKey(f, brief) {
  const fare = cabinKey(f && f.provider_cabin) || cabinKey(f && f.cabin) || cabinKey(brief && brief.cabin && brief.cabin.value) || 'economy';
  const segs = ((f && f.directions) || []).flatMap((d) => (d && d.segments) || []).map((s) => cabinKey(s && s.cabin));
  const listed = segs.filter(Boolean);
  if (!listed.length) return fare;
  const all = new Set(listed.length === segs.length ? listed : [...listed, fare]);
  return all.size > 1 ? 'mixed' : [...all][0];
}

/** The one label: "Economy", "Business", "Basic Economy", "Economy · Blue Basic", "Mixed cabins". */
export function flightCabinLabel(f, brief) {
  const key = flightCabinKey(f, brief);
  const cabin = key === 'mixed' ? MIXED_CABINS_TEXT : CABIN_WORDS[key];
  const brand = fareBrandText(f && f.fare_brand);
  if (!brand) return cabin;
  // A brand that names a cabin says it all ("Basic Economy", "Business Saver"); else it stands beside the cabin.
  return /\b(economy|premium|business|first|coach)\b/i.test(brand) ? brand : `${cabin} · ${brand}`;
}

/**
 * CABIN-3: the code's neutral line when the asked cabin came back short and economy was searched too (the AI's
 * note, layout.closest_note, replaces it when it lands). fb: the result's cabin_fallback. '' when there is none.
 */
export function cabinFallbackText(fb) {
  if (!fb || typeof fb !== 'object') return '';
  const asked = (CABIN_WORDS[fb.asked_cabin] || 'That cabin').toLowerCase();
  const legs = Array.isArray(fb.legs) && fb.legs.length ? fb.legs : null;
  const none = legs ? legs.every((l) => !l.found) : !fb.found;
  const where = legs ? ` for ${legs.length === 1 ? 'one flight' : 'some flights'} of this trip` : ' for these dates';
  return none ? `No ${asked} fares came back${where}, so economy fares are shown; each flight says its cabin.`
    : `Few ${asked} fares came back${where}, so economy fares are shown too; each flight says its cabin.`;
}
