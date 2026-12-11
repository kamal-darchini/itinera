// PRICE-TRUST (Kamal, live 2026-12-10): SEA→SIN business for 2. The card showed $7,648 for 2 (SQ27/SQ28 nonstop);
// Book opened Singapore Airlines at about $8K a person. Ignav's own booking-links answer marked that price
// "unverified" and gave the airline link no price. Stub data reproduces it; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapIgnavItinerary, pickBooking, needsPriceNote, priceNotePage, goLink, ignavBookingPick } from '../../lib/providers/ignav.ts';
import { normalizeFlight, partyFare } from '../../src/curation/normalize.js';
import { priceLabel, bookLink } from '../../src/curation/labels.js';
import { handoffButton, flightHandoff } from '../../src/curation/handoff.js';
import { ignavIdOf } from '../../src/curation/sticky.js';
import { data, NOW, recorded, lisbonBrief, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

const SQ_ID = '5a893a4db893d54d119dae9443a6dbb2';
const seg = (no: string, from: string, to: string, dep: string, arr: string) => ({
  marketing_carrier_code: 'SQ', flight_number: no, departure_airport: from, arrival_airport: to,
  departure_time_utc: dep, arrival_time_utc: arr, departure_timezone: from === 'SEA' ? 'America/Los_Angeles' : 'Asia/Singapore', arrival_timezone: to === 'SEA' ? 'America/Los_Angeles' : 'Asia/Singapore',
});
const sqItinerary = (status: string) => ({
  ignav_id: SQ_ID, price: { amount: 7648, currency: 'USD', status }, cabin_class: 'business', has_mixed_carriers: false,
  outbound: { carrier: 'Singapore Airlines', segments: [seg('27', 'SEA', 'SIN', '2027-02-20T16:40:00Z', '2027-02-21T08:40:00Z')] },
  inbound: { carrier: 'Singapore Airlines', segments: [seg('28', 'SIN', 'SEA', '2027-02-27T00:55:00Z', '2027-02-27T15:25:00Z')] },
});
const twoAdults = async () => ({ ...(await lisbonBrief()), cabin: { value: 'business', mark: 'read' } }); // 2 adults, no children

test('PRICE-TRUST: Ignav amount is the party total (live: adults=2 is exactly 2x adults=1); per person and total stay consistent', async () => {
  const brief = await twoAdults();
  assert.equal(brief.travelers.adults, 2);
  const raw = mapIgnavItinerary(sqItinerary('verified'), brief, new Date(NOW).toISOString());
  assert.equal(raw.fare.adult, 3824, 'per person = total / 2');
  assert.equal(partyFare(raw, brief), 7648, 'the card total is the amount Ignav gave for the party');
  assert.equal(raw.item_url, `/api/go/ignav/${SQ_ID}?seen=7648&n=2`, 'the Book link carries the fare shown and the party size');
  assert.equal(ignavIdOf({ id: 'tp-1', item_url: raw.item_url }), SQ_ID, 'the id is still read from a link with the query');
  assert.equal(goLink('abc', NaN, 2), '/api/go/ignav/abc', 'no fare, no query');
});

test('PRICE-TRUST: an "unverified" Ignav fare is never labeled live; its link says check the price, not book', async () => {
  const brief = await twoAdults();
  const cfg = data.config;
  const f: any = normalizeFlight(mapIgnavItinerary(sqItinerary('unverified'), brief, new Date(NOW - 5 * 60000).toISOString()), brief, cfg, data.airports);
  assert.equal(f.price_unconfirmed, true);
  assert.equal(f.fare_total, 7648);
  const l = priceLabel(f, NOW, cfg);
  assert.ok(!/live/i.test(l.badge) && !/live/i.test(l.full) && !/live/i.test(l.compact), `no "live" claim: ${l.badge} | ${l.full}`);
  assert.match(l.badge, /^Not confirmed by the airline · \d+ min ago$/, 'review 6: no provider name');
  assert.match(l.full, /not confirmed by the airline/);
  assert.equal(l.may_have_changed, true);
  assert.equal(bookLink(f)!.text, 'Check price on Ignav');
  assert.equal(handoffButton(f)!.text, 'Check the fare and book');
  const block = flightHandoff(f, { brief, now: NOW, config: cfg, airports: data.airports }, 'Flight', ['Outbound', 'Return']);
  const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;
  assert.equal(block.price.main, `${usd(f.total)} for 2`, 'the fare (plus any bag estimate) for the party');
  assert.ok(block.price.subs.includes(`About ${usd(f.total / 2)} a person`), block.price.subs.join(' | '));
  assert.doesNotMatch(block.hint || '', /confirmed/, 'review 6: no second caution under the button');
  // A verified fare keeps its live label and Book link.
  const v: any = normalizeFlight(mapIgnavItinerary(sqItinerary('verified'), brief, new Date(NOW - 5 * 60000).toISOString()), brief, cfg, data.airports);
  assert.equal(v.price_unconfirmed, undefined);
  assert.match(priceLabel(v, NOW, cfg).badge, /^Live, Ignav/);
  assert.equal(bookLink(v)!.text, 'Book on Ignav');
});

test('PRICE-TRUST: Kamal\'s Book click (recorded): unverified, no airline price → a check-the-price page, not a silent redirect', () => {
  const pick = pickBooking(recorded('ignav-booking-links-sea-sin-unverified.json'));
  assert.equal(pick.seller, 'Singapore Airlines');
  assert.equal(pick.price, 7648);
  assert.equal(pick.verified, false);
  assert.equal(pick.cabin, 'business');
  const u = new URL(pick.url!);
  assert.equal(u.searchParams.get('numAdults'), '2', 'the airline link carries the party');
  assert.equal(u.searchParams.get('cabinClassCode'), 'J', 'and the cabin');
  assert.equal(needsPriceNote(pick, 7648), true);
  const html = priceNotePage(pick, 7648, 2);
  assert.match(html, /Itinera showed \$7,648 for 2 travelers \(about \$3,824 each\)/);
  assert.match(html, /Singapore Airlines hasn&#39;t confirmed this fare yet, so the price there may be higher\./);
  assert.match(html, /Not confirmed by the airline/);
  assert.match(html, /Back to your plan/);
  assert.doesNotMatch(html, /Ignav/, 'review 6: no provider name on the page');
  assert.match(html, /compare per person/);
  assert.match(html, /Continue to Singapore Airlines/);
  assert.ok(html.includes(pick.url!.replace(/&/g, '&amp;')), 'the link is one tap away');
});

test('PRICE-TRUST: a verified seller price equal to the card goes straight on; a different one gets the page; an old link (no fare) goes straight on', () => {
  const body = recorded('ignav-booking-links.json'); // United, $1,530, verified
  const pick = pickBooking(body);
  assert.equal(pick.url, 'https://www.united.com/en/us/book-flight/ua1288', 'exact flight preferred');
  assert.equal(pick.verified, true);
  assert.equal(needsPriceNote(pick, 1530), false);
  assert.equal(needsPriceNote(pick, 1400), true);
  assert.match(priceNotePage(pick, 1400, 2), /now shows \$1,530 for 2 travelers, \$130 more/);
  assert.equal(needsPriceNote(pick, null), false);
});

test('PRICE-TRUST: the on-click pick is one capped Ignav call', async () => {
  const settings = liveSettings({});
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: (u: string) => u === 'https://ignav.com/api/fares/booking-links', respond: () => ({ body: recorded('ignav-booking-links-sea-sin-unverified.json') }) }]);
  const pick = await ignavBookingPick('test-ig', SQ_ID, { budget, fetch: f.fn as any, timeoutMs: 1000, now: NOW, data } as any);
  assert.equal(pick.verified, false);
  assert.equal(f.calls.length, 1);
  assert.equal((await budget.usage()).calls_today.ignav, 1);
});
