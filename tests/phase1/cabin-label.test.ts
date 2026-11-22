// Kamal, round 6: "flight cards: show the cabin". One quiet label per flight, from the data only:
// the fare brand when the source names one, else each flight's cabin when the source lists it, else the
// fare's cabin as the source states it, else the cabin it was searched in, else the trip's. Fixtures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapIgnavItinerary, mapRecheck } from '../../lib/providers/ignav.ts';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { flightCabinLabel, flightCabinKey, fareBrandText, cabinKey, MIXED_CABINS_TEXT } from '../../src/curation/cabin-label.js';
import { flightCard } from '../../src/curation/mix.js';
import { cabinOf } from '../../src/curation/handoff.js';
import { data, NOW, recorded } from './helpers.ts';

const brief = (cabin = 'economy'): any => ({ travelers: { adults: 2, children: [] }, toggles: {}, prefs: {}, cabin: { value: cabin }, dates: { start: '2027-10-04', end: '2027-10-11', nights: 7 } });
const SEA_LIS = recorded('ignav-sea-lis.json');
const RECHECK = recorded('ignav-booking-links-recheck.json');
const seg = (cabin?: string) => ({ flight_no: 'UA 1', from: 'SEA', to: 'EWR', ...(cabin ? { cabin } : {}) });

test('Round 6: the label, from the data only (brand, each flight, the fare, the search, the trip)', () => {
  assert.equal(flightCabinLabel({}, brief()), 'Economy', 'the trip\'s cabin');
  assert.equal(flightCabinLabel({}, null), 'Economy', 'Economy when nothing says');
  assert.equal(flightCabinLabel({}, brief('premium_economy')), 'Premium economy');
  assert.equal(flightCabinLabel({ cabin: 'business' }, brief()), 'Business', 'a flight searched in another cabin (#73)');
  assert.equal(flightCabinLabel({ provider_cabin: 'first', cabin: 'business' }, brief()), 'First', 'the source\'s own word first');
  assert.equal(flightCabinLabel({ directions: [{ segments: [seg('business'), seg('business')] }] }, brief()), 'Business', 'every flight in one cabin');
  assert.equal(flightCabinLabel({ directions: [{ segments: [seg('business'), seg('economy')] }] }, brief()), MIXED_CABINS_TEXT, 'never one cabin for a mixed itinerary');
  assert.equal(flightCabinLabel({ directions: [{ segments: [seg(), seg()] }] }, brief('business')), 'Business', 'no per-flight cabin: the search\'s');
  assert.equal(flightCabinLabel({ fare_brand: 'Basic Economy' }, brief()), 'Basic Economy', 'the brand as the source says it');
  assert.equal(flightCabinLabel({ fare_brand: 'BASIC ECONOMY' }, brief()), 'Basic Economy', 'all caps calmed');
  assert.equal(flightCabinLabel({ fare_brand: 'Blue Basic' }, brief()), 'Economy · Blue Basic', 'a brand that names no cabin stands beside it');
  assert.equal(flightCabinLabel({ fare_brand: '  ' }, brief()), 'Economy');
  assert.equal(flightCabinKey({ directions: [{ segments: [seg('BUSINESS')] }] }, brief()), 'business');
  assert.deepEqual(['economy', 'Premium Economy', 'premium-economy', 'coach', 7].map(cabinKey), ['economy', 'premium_economy', 'premium_economy', null, null]);
  assert.equal(fareBrandText('unknown'), '');
  assert.equal(cabinOf({ fare_brand: 'Business Saver' }, brief()), 'Business Saver', 'the Book drawer and compare say the same');
});

test('Round 6: Ignav\'s cabin_class is kept (it is the asked cabin); a re-check names the fare priced exactly at it ("Basic Economy")', () => {
  const raw: any = mapIgnavItinerary(SEA_LIS.itineraries[0], brief(), SEA_LIS.observed_at);
  assert.equal(raw.cabin_class, 'economy');
  assert.equal(raw.fare_brand, undefined, 'a search result names no brand: none is made up');
  const n: any = normalizeFlight(raw, brief(), data.config, data.airports);
  assert.equal(n.provider_cabin, 'economy');
  assert.equal(n.fare_brand, null);
  const card = flightCard(n, { brief: brief(), config: data.config, now: NOW, sample: false });
  assert.equal(card.cabin, 'Economy');
  // The recorded live re-check: $2,091 is the "Basic Economy" link's price; the $2,323 links are "Economy".
  const r = mapRecheck(RECHECK, '518c743533b84c0387fa03aa671d602a', brief(), '2026-11-21T10:00:00Z', true);
  assert.equal(r.flight.fare_brand, 'Basic Economy');
  const nr: any = normalizeFlight(r.flight, brief(), data.config, data.airports);
  assert.equal(flightCard(nr, { brief: brief(), config: data.config, now: NOW, sample: false }).cabin, 'Basic Economy');
  // Links that disagree at that price: no brand.
  const mixed = JSON.parse(JSON.stringify(RECHECK));
  mixed.booking_options[0].links[1].price.amount = 2091;
  mixed.booking_options[0].links[1].fare_name = 'Economy';
  assert.equal(mapRecheck(mixed, '518c743533b84c0387fa03aa671d602a', brief(), 'x', true).flight.fare_brand, undefined);
  // A segment that lists its cabin keeps it.
  const it = JSON.parse(JSON.stringify(SEA_LIS.itineraries[0]));
  it.outbound.segments[0].cabin_class = 'business';
  const withSeg: any = mapIgnavItinerary(it, brief(), SEA_LIS.observed_at);
  assert.equal(withSeg.directions[0].segments[0].cabin, 'business');
  assert.equal(flightCabinLabel(normalizeFlight(withSeg, brief(), data.config, data.airports), brief()), MIXED_CABINS_TEXT, 'only one of them said business');
});
