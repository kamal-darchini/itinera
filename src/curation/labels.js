// Price labels, links and banned words (spec §4, R12, R15; design §6).
//
// Every price carries its source, its type and its age. Words that imply a
// bookable live price are allowed only on a live quote.

import { known, fmtAge, fmtMoney } from './time.js';

/** Minutes since the price was retrieved (or last seen, for cached). */
export function ageMin(offer, now) {
  return known(offer.retrieved_at) ? Math.max(0, (now - Date.parse(offer.retrieved_at)) / 60000) : Infinity;
}

/**
 * Price label for one offer.
 * Returns { type, full, main, sub, compact, may_have_changed }.
 *   full     the exact spec §4 wording
 *   main/sub the same, split over two lines for tables
 *   compact  the short form for the comparison table, one form for every type
 *            (Loop 5, R32): "Flight: seen 3 h ago", "Flight: checked live 12 min
 *            ago" (+ " · may have changed"), "Flight: our estimate"
 *   short    the same in lower case without the colon, for "As if: …" in sample
 *            mode: "flight seen 3 h ago", "flight checked live 12 min ago"
 */
export function priceLabel(offer, now, config) {
  const kind = offer.kind === 'flight' ? 'Flight' : 'Stay';
  const age = ageMin(offer, now);
  const ageText = fmtAge(age);
  const staleAfter = offer.kind === 'flight'
    ? config.freshness.flight_may_have_changed_after_min
    : config.freshness.stay_may_have_changed_after_min;

  if (offer.price_type === 'live_quote' && offer.price_unconfirmed === true) {
    // PRICE-TRUST: found live, but the source says no seller confirmed it. Never "Live" or "checked live".
    return {
      type: 'live_quote',
      // PRICE-TRUST-2: one wording everywhere (UNCONFIRMED_TEXT).
      // Review 6 (P3, P5): the status line names no provider; one sentence plus one fact (its age).
      badge: `${UNCONFIRMED_TEXT} · ${ageText} ago`,
      full: `Found on ${offer.source} ${ageText} ago, not confirmed by the airline · check the price before you pay`,
      main: `Found on ${offer.source} ${ageText} ago`,
      sub: UNCONFIRMED_TEXT,
      compact: `${kind}: not confirmed by the airline`,
      short: `${kind.toLowerCase()} not confirmed by the airline`,
      may_have_changed: true,
      unconfirmed: true,
    };
  }
  if (offer.price_type === 'live_quote') {
    const stale = age > staleAfter;
    const main = `Checked live on ${offer.source}, ${ageText} ago`;
    const changed = stale ? ' · may have changed' : '';
    return {
      type: 'live_quote',
      // Roadmap #4: source and age in one short tag for every price row.
      // G12 (review 5): an old live quote isn't "Live" ("Live, Ignav, 10 days ago" read as both); it was checked then.
      badge: stale ? `Checked on ${offer.source}, ${ageText} ago${changed}` : `Live, ${offer.source}, ${ageText} ago`,
      full: `${main}${changed}`,
      main,
      sub: stale ? 'May have changed' : '',
      compact: `${kind}: checked live ${ageText} ago${changed}`,
      short: `${kind.toLowerCase()} checked live ${ageText} ago${changed}`,
      may_have_changed: stale,
    };
  }
  if (offer.price_type === 'cached') {
    return {
      type: 'cached',
      // A cache that only tells its oldest age (Aviasales: up to 48 h) says "up to".
      badge: offer.age_is_max ? `Cached, ${offer.source}, up to ${Math.round(age / 60)} h old` : `Cached, ${offer.source}, ${ageText} ago`,
      full: `Seen on ${offer.source} ${ageText} ago — not a quote, may have changed`,
      main: `Seen on ${offer.source} ${ageText} ago`,
      sub: 'Not a quote, may have changed',
      compact: `${kind}: seen ${ageText} ago`,
      short: `${kind.toLowerCase()} seen ${ageText} ago`,
      may_have_changed: true,
    };
  }
  return {
    type: 'estimate',
    badge: 'Estimate, Itinera',
    full: 'Itinera estimate — not a live price',
    main: 'Itinera estimate — not a live price',
    sub: '',
    compact: `${kind}: our estimate`,
    short: `${kind.toLowerCase()}: our estimate`,
    may_have_changed: true,
  };
}

/**
 * Loop 5 (R32): the key line under the comparison. Only the sentences for the
 * price types on the page, then the reminder. Empty when only estimates show.
 */
export function priceKeyLine(types) {
  const has = new Set(types);
  const parts = [];
  if (has.has('unconfirmed')) parts.push(`${UNCONFIRMED_TEXT}: found during this search, but the airline hasn't confirmed the fare; it may cost more.`);
  if (has.has('cached')) parts.push('Seen: a price saved from the site, not a quote; it may have changed.');
  if (has.has('live_quote')) parts.push('Checked live: we asked the site during this search.');
  if (!parts.length) return '';
  return `${parts.join(' ')} Confirm the final price on the site.`;
}

/** PRICE-TRUST-2: the key line's type for a label, so an unconfirmed fare gets its own sentence (never "Checked live"). */
export const keyTypeOf = (l) => (l && l.unconfirmed ? 'unconfirmed' : l.type);

/**
 * PRICE-TRUST-2 (Kamal: the big flight card said nothing about an unverified fare): one wording wherever a flight
 * price is the headline. The card says it under its price, with the per-person figure (airline sites often show one
 * person's fare); a total names the part ("Flight fare not confirmed by the airline"). A confirmed fare: ''.
 */
export const UNCONFIRMED_TEXT = 'Not confirmed by the airline';
/** A flight offer, or its card (mix.js flightCard copies the flag), whose fare no seller confirmed. */
export const isUnconfirmed = (o) => Boolean(o && o.kind !== 'stay' && o.price_unconfirmed === true);
/**
 * Review 6 (P3): the card's line. quiet: the step already says it once (unconfirmedStepLine), so the card keeps only
 * its per-person figure ("about $510 a person"), or "Not confirmed" for one traveler.
 */
export function unconfirmedLine(offer, n, quiet = false) {
  if (!isUnconfirmed(offer)) return '';
  const per = n > 1 && Number.isFinite(offer.total) ? `about ${fmtMoney(offer.total / n)} a person` : '';
  if (quiet) return per || 'Not confirmed';
  return per ? `${UNCONFIRMED_TEXT} · ${per}` : UNCONFIRMED_TEXT;
}
/** The line under a total (a plan's, the selection bar's) when any of its flights is unconfirmed, else ''. */
export function unconfirmedTotalLine(flights) {
  const k = (flights || []).filter(isUnconfirmed).length;
  return k ? `${k > 1 ? 'Fares' : 'Fare'} not confirmed by the airline` : '';
}
/** Review 6 (P3): true when most fares on a step are unconfirmed, so it is said once there and quietly on each card. */
export const mostUnconfirmed = (offers) => {
  const xs = (offers || []).filter(Boolean);
  return xs.length > 0 && xs.filter(isUnconfirmed).length * 2 > xs.length;
};
/** Review 6 (P3): the step's one line when most of its fares are unconfirmed, else ''. */
export function unconfirmedStepLine(offers) {
  if (!mostUnconfirmed(offers)) return '';
  const all = offers.filter(Boolean).every(isUnconfirmed);
  return `${all ? 'These fares are' : 'Most of these fares are'} not confirmed by the airline; check the price before you pay.`;
}

/** The Phase 0 label that replaces freshness on every price (design §4.6). */
export const SAMPLE_LABEL = 'Sample data, not real prices';

/**
 * "View on <source>" link for a row (R15, AC30).
 * Item page preferred; pre-filled search as a labeled fallback; null if neither.
 */
export function viewLink(offer) {
  if (known(offer.item_url)) return { text: `View on ${offer.source}`, url: offer.item_url, link_type: 'item_page' };
  if (known(offer.search_url)) return { text: `View search on ${offer.source}`, url: offer.search_url, link_type: 'prefilled_search' };
  return null;
}

/**
 * "Book on <provider>" link for the Book table (R12, AC27).
 * Only a live quote says "Book on"; cached and estimated prices send the
 * traveler to the provider's search for those dates, labeled as a search.
 */
export function bookLink(offer, city = '') {
  if (offer.price_type === 'live_quote') {
    const url = known(offer.item_url) ? offer.item_url : offer.search_url;
    if (!known(url)) return hotelLink(offer, city); // G1: a stay with no booking link still goes to the hotel
    // PRICE-TRUST: an unconfirmed fare's link is a price check first ("Check price on"), never "Book on".
    if (offer.price_unconfirmed === true) return { text: `Check price on ${offer.source}`, url, is_search: !known(offer.item_url), unconfirmed: true };
    return { text: `Book on ${offer.source}`, url, is_search: !known(offer.item_url) };
  }
  const url = known(offer.search_url) ? offer.search_url : offer.item_url;
  if (!known(url)) return hotelLink(offer, city);
  return { text: `Search on ${offer.source}`, url, is_search: true };
}

/**
 * G1 (review 5): a stay the source gave no booking link for still has a way out, "Book with the hotel": the hotel's
 * own site when the source gives one (`website`, https only), else a web search for the hotel by name and city (a
 * plain URL: no API, no key, no call from here). null for a flight, or a stay with no name.
 */
export const HOTEL_LINK_TEXT = 'Book with the hotel';
export function hotelLink(offer, city = '') {
  if (!offer || offer.kind !== 'stay') return null;
  const name = known(offer.name) ? String(offer.name).trim() : '';
  if (!name) return null;
  const site = known(offer.website) && /^https:\/\/[^\s"'<>]+$/i.test(String(offer.website)) ? String(offer.website) : '';
  if (site) return { text: HOTEL_LINK_TEXT, url: site, is_search: false, hotel: 'site' };
  const where = String(city || '').trim() || (known(offer.address) ? String(offer.address).trim() : '');
  const q = where && !name.toLowerCase().includes(where.toLowerCase()) ? `${name} ${where}` : name;
  return { text: HOTEL_LINK_TEXT, url: `https://www.google.com/search?q=${encodeURIComponent(q)}`, is_search: true, hotel: 'search' };
}

/** "lisbon" / "new_york" → "Lisbon" / "New York": a city key said as a name when no place list is at hand. */
export const cityKeyName = (k) => String(k || '').split(/[_\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** Words allowed only next to a live quote (spec §4), and words never allowed (D4). */
const LIVE_ONLY = ['available', 'live price', 'book now at this price'];
const NEVER = ['bundle', 'package deal', 'package price', 'package protection', 'package'];

/**
 * Returns the banned phrases found in a piece of copy.
 * The spec's own estimate label says "not a live price"; a negation makes no
 * claim, so it is removed before checking the live-only words.
 */
export function bannedWords(text, priceType) {
  const t = text.toLowerCase();
  const found = NEVER.filter((w) => t.includes(w));
  const claims = t.replace(/\bnot a live price\b/g, '');
  if (priceType !== 'live_quote') found.push(...LIVE_ONLY.filter((w) => claims.includes(w)));
  return found;
}
