// Roadmap #20: hotel facts in plain rows. Every fact comes from a field the recorded
// LiteAPI responses already carry (no new endpoint, no new call); a field the source
// didn't give drops its row; the free-cancellation date is the hotel's local date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liteapiStays, mapLiteapiHotel, boardText } from '../../lib/providers/liteapi.ts';
import { localDateIn } from '../../lib/time.ts';
import { normalizeStay } from '../../src/curation/normalize.js';
import { hotelFacts, stayFacts, stayExtras, cancellationText, hotelClock } from '../../src/curation/present.js';
import { stayHandoff } from '../../src/curation/handoff.js';
import { hotelCard } from '../../src/curation/mix.js';
import { parseTrip } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const WIN = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };
const ANCHOR = { lat: 38.7106, lng: -9.1422 };
const brief = () => parseTrip('Lisbon from Seattle, Feb 25 – 27, 2 adults', data.places, TODAY);
const NO_UNKNOWN = /unknown|undefined|missing|null/i;

test('(a) the fields are in the recorded responses we already fetch: boardName and refundableTag in real /hotels/rates; checkinCheckoutTimes only in the docs-shaped /data/hotels', () => {
  const realRates = recorded('real-liteapi-rates.json').data.flatMap((h: any) => h.roomTypes.flatMap((rt: any) => rt.rates));
  assert.ok(realRates.length >= 9);
  assert.ok(realRates.every((r: any) => typeof r.boardName === 'string' && r.boardName), 'every real rate names its board');
  assert.deepEqual([...new Set(realRates.map((r: any) => r.boardName))].sort(), ['Breakfast Included', 'Room Only']);
  assert.ok(realRates.every((r: any) => ['RFN', 'NRFN'].includes(r.cancellationPolicies.refundableTag)));
  // Refundable rates list when a charge starts: cancelTime "YYYY-MM-DD HH:MM:SS" with its own timezone ("GMT").
  const infos = realRates.filter((r: any) => r.cancellationPolicies.refundableTag === 'RFN').flatMap((r: any) => r.cancellationPolicies.cancelPolicyInfos);
  assert.ok(infos.length >= 2);
  assert.ok(infos.every((c: any) => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(c.cancelTime) && c.timezone === 'GMT'));
  // Check-in times: not in the real /data/hotels list (that field comes from /data/hotel, a call we don't make).
  assert.ok(recorded('real-liteapi-hotels.json').data.every((h: any) => !('checkinCheckoutTimes' in h)));
  assert.deepEqual(recorded('liteapi-data-hotels.json').data[0].checkinCheckoutTimes, { checkin: '15:00', checkout: '12:00' });
  // Bed type: no field in either response; the room name is all we have (and it is shown as the room).
  assert.ok(realRates.every((r: any) => !('bedTypes' in r) && !('beds' in r)));
});

test('(a) real LiteAPI responses → each stay carries its board in LiteAPI\'s words and a refundable one its last free day', async () => {
  const { budget } = budgetFor(liveSettings());
  const f = fakeFetch([
    { match: (u: string) => u.includes('/data/hotels?latitude='), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ]);
  const b = brief();
  const stays = await liteapiStays('k', null, true).search(b, WIN, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 } });
  assert.equal(f.calls.length, 3, 'no new call: content, types, rates');
  assert.ok(stays.length >= 3);
  for (const s of stays) assert.ok(['Room Only', 'Breakfast Included'].includes(s.board), `${s.name}: ${s.board}`);
  // A charge from "2027-01-24 00:00:00" GMT → free through Jan 23 in Lisbon (WET, +00:00); "09:59:00" → Jan 24.
  const days = stays.filter((x: any) => x.cancellation.free).map((x: any) => x.cancellation.deadline);
  assert.ok(days.length >= 1);
  assert.ok(days.every((d: any) => d === null || ['2027-01-23', '2027-01-24'].includes(d)), days.join(','));
  assert.ok(days.includes('2027-01-23') || days.includes('2027-01-24'));
  const n = normalizeStay(stays[0], b, WIN);
  const facts = hotelFacts(n);
  assert.deepEqual(facts.map((x: any) => x.key), ['board'], 'no check-in time in the real list response → no check-in row');
  assert.ok(facts.every((x: any) => !NO_UNKNOWN.test(x.text)));
});

test('boardText: LiteAPI\'s own words, each once; no boardName → null (never the code)', () => {
  assert.equal(boardText([{ boardName: 'Breakfast Included', boardType: 'BI' }, { boardName: 'Breakfast Included' }]), 'Breakfast Included');
  assert.equal(boardText([{ boardName: 'Room Only' }, { boardName: 'Half Board' }]), 'Room Only / Half Board');
  assert.equal(boardText([{ boardType: 'BI' }, { boardName: '  ' }]), null);
  assert.equal(boardText([]), null);
});

test('(c) the free-cancellation date is the hotel\'s local date', () => {
  // Lisbon: WEST (+01:00) in October, WET (+00:00) in February.
  assert.equal(localDateIn('2027-10-02T23:59:00Z', 'Europe/Lisbon'), '2027-10-03');
  assert.equal(localDateIn('2027-02-20T23:59:00Z', 'Europe/Lisbon'), '2027-02-20');
  // West of UTC moves the other way.
  assert.equal(localDateIn('2027-03-01T03:00:00Z', 'America/Los_Angeles'), '2027-02-28');
  assert.equal(localDateIn('2027-03-01T03:00:00+0100', 'Asia/Tokyo'), '2027-03-01');
  // LiteAPI's real shape: a bare stamp plus its own timezone field.
  assert.equal(localDateIn('2027-02-21 23:30:00', 'Asia/Tokyo', { zone: 'GMT' }), '2027-02-22');
  // A stamp without any zone is the provider's own clock; no hotel zone keeps the stamp's date.
  assert.equal(localDateIn('2027-10-02 23:59:00', 'Asia/Tokyo'), '2027-10-02');
  assert.equal(localDateIn('2027-10-02T23:59:00Z', null), '2027-10-02');
  assert.equal(localDateIn('2027-10-02T23:59:00Z', 'Not/AZone'), '2027-10-02');
  assert.equal(localDateIn('soon', 'Europe/Lisbon'), null);
  // lastFree: a charge from midnight means the day before is the last free one.
  assert.equal(localDateIn('2027-01-24 00:00:00', 'Europe/Lisbon', { zone: 'GMT', lastFree: true }), '2027-01-23');
  assert.equal(localDateIn('2027-01-24 09:59:00', 'Europe/Lisbon', { zone: 'GMT', lastFree: true }), '2027-01-24');

  const b = brief();
  const rates = { roomTypes: [{ rates: [{ name: 'Double Room', boardName: 'Room Only', maxOccupancy: 2, retailRate: { total: [{ amount: 300, currency: 'USD' }] },
    cancellationPolicies: { refundableTag: 'RFN', cancelPolicyInfos: [{ cancelTime: '2027-02-21 23:30:00', timezone: 'GMT' }] } }] }] };
  const hotel = { id: 'h1', name: 'Hotel Uno', latitude: 38.711, longitude: -9.142, rating: 9, reviewCount: 300, typeName: 'Hotel' };
  const [inTokyo] = mapLiteapiHotel(hotel, rates, b, WIN, ANCHOR, NOW, null, true, 'Asia/Tokyo');
  assert.equal(inTokyo.cancellation.deadline, '2027-02-22');
  const [inLisbon] = mapLiteapiHotel(hotel, rates, b, WIN, ANCHOR, NOW, null, true, 'Europe/Lisbon');
  assert.equal(inLisbon.cancellation.deadline, '2027-02-21');
  assert.equal(cancellationText(normalizeStay(inLisbon, b, WIN)), 'Free until Feb 21');
  // No zone known for the hotel: the provider's own date.
  const [noZone] = mapLiteapiHotel(hotel, rates, b, WIN, ANCHOR, NOW, null, true);
  assert.equal(noZone.cancellation.deadline, '2027-02-21');
});

/** A stay through the real mapping and normalize, with chosen content fields. */
function stayWith(hotelExtra: any, rateExtra: any = {}) {
  const b = brief();
  const rates = { roomTypes: [{ rates: [{ name: 'Deluxe, King, City View', maxOccupancy: 2, retailRate: { total: [{ amount: 600, currency: 'USD' }] },
    cancellationPolicies: { refundableTag: 'NRFN', cancelPolicyInfos: [] }, ...rateExtra }] }] };
  const hotel = { id: 'h1', name: 'Hotel Uno', latitude: 38.711, longitude: -9.142, rating: 9, reviewCount: 300, typeName: 'Hotel', ...hotelExtra };
  const [raw] = mapLiteapiHotel(hotel, rates, b, WIN, ANCHOR, NOW, 'https://stays.example/{hotelId}', false, 'Europe/Lisbon');
  return { s: normalizeStay(raw, b, WIN), b };
}

const factRow = (s: any) => ({ cancellation: cancellationText(s), class_cell: { main: '4★', sub: '' }, reviews: { main: '9.0', sub: '' }, area: 'Chiado',
  to_anchor: { main: '5 min walk', sub: '' }, room: { main: s.room.type, sub: '' }, total: { main: '$600', sub: '' }, source: {}, ...stayExtras(s) });

test('(b) every field present: check-in, check-out and meals on the card, the Plan stay sheet and the Book hand-off', () => {
  const { s, b } = stayWith({ checkinCheckoutTimes: { checkin: '15:00', checkout: '11:00:00' } }, { boardName: 'Breakfast Included', boardType: 'BI' });
  assert.deepEqual(hotelFacts(s), [
    { key: 'check_in', label: 'Check-in', text: 'from 3:00 pm' },
    { key: 'check_out', label: 'Check-out', text: 'by 11:00 am' },
    { key: 'board', label: 'Meals', text: 'Breakfast Included' },
  ]);
  assert.deepEqual(hotelCard(s, 'Chiado', 'Lisbon').facts.map((f: any) => f.key), ['check_in', 'check_out', 'board']);
  const room = stayFacts(factRow(s), 'To Chiado', 'Total').find((g: any) => g.group === 'Room')!.items;
  assert.deepEqual(room.map((i: any) => i.label), ['Room and beds', 'Check-in', 'Check-out', 'Meals']);
  assert.deepEqual(room.at(-1), { label: 'Meals', main: 'Breakfast Included', sub: 'As LiteAPI lists it' });
  assert.equal(room[1].sub, 'from 3:00 pm');
  const lines = stayHandoff(s, { brief: b }, '2 · Stay').lines;
  assert.deepEqual(lines.find((l: any) => l.label === 'Meals'), { label: 'Meals', text: 'Breakfast Included', sub: 'As LiteAPI lists it' });
  assert.equal(lines.find((l: any) => l.label === 'Check-in')!.sub, 'From 3:00 pm');
});

test('(b) a missing field drops its row: no "Unknown", no empty label, anywhere', () => {
  const { s, b } = stayWith({});
  assert.deepEqual(hotelFacts(s), []);
  assert.deepEqual(hotelCard(s, 'Chiado', 'Lisbon').facts, []);
  const groups = stayFacts(factRow(s), 'To Chiado', 'Total');
  const room = groups.find((g: any) => g.group === 'Room')!.items;
  assert.ok(!room.some((i: any) => i.label === 'Meals'));
  assert.ok(room.filter((i: any) => /^Check-/.test(i.label)).every((i: any) => i.sub === ''), 'the day stays, the time line drops');
  const lines = stayHandoff(s, { brief: b }, '2 · Stay').lines;
  assert.ok(!lines.some((l: any) => l.label === 'Meals'));
  for (const l of lines) assert.ok(!NO_UNKNOWN.test(`${l.text} ${l.sub}`), JSON.stringify(l));
  // A time that isn't a clock time drops too.
  assert.deepEqual([hotelClock('noon'), hotelClock(''), hotelClock('9:30')], ['', '', '9:30 am']);
});
