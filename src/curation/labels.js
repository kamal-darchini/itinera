// Price labels, links and banned words (spec §4, R12, R15; design §6).
//
// Every price carries its source, its type and its age. Words that imply a
// bookable live price are allowed only on a live quote.

import { known, fmtAge } from './time.js';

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

  if (offer.price_type === 'live_quote') {
    const stale = age > staleAfter;
    const main = `Checked live on ${offer.source}, ${ageText} ago`;
    const changed = stale ? ' · may have changed' : '';
    return {
      type: 'live_quote',
      // Roadmap #4: source and age in one short tag for every price row.
      badge: `Live, ${offer.source}, ${ageText} ago${changed}`,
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
  if (has.has('cached')) parts.push('Seen: a price saved from the site, not a quote; it may have changed.');
  if (has.has('live_quote')) parts.push('Checked live: we asked the site during this search.');
  if (!parts.length) return '';
  return `${parts.join(' ')} Confirm the final price on the site.`;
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
export function bookLink(offer) {
  if (offer.price_type === 'live_quote') {
    const url = known(offer.item_url) ? offer.item_url : offer.search_url;
    if (!known(url)) return null; // only a test-mode stay has no link at all
    return { text: `Book on ${offer.source}`, url, is_search: !known(offer.item_url) };
  }
  const url = known(offer.search_url) ? offer.search_url : offer.item_url;
  if (!known(url)) return null; // only a test-mode stay has no link at all
  return { text: `Search on ${offer.source}`, url, is_search: true };
}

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
