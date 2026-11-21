// Decision #72 (Kamal round 7): mix and match flights and hotels. Sample data only, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mixOneCity, mixTwoCity, hotelPrice, hotelCard, flightCard, mapsUrl, cityWindowFor, cityPool, MIX_HOTELS, UNPRICED_TEXT } from '../src/curation/mix.js';
import { flightTimeline } from '../src/curation/present.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { config, places, airports, offers, NOW, TODAY, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');

test('#72: 1 city: flights then hotels, the suggested pair preselected, every hotel priced for the chosen flight', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const m = mixOneCity(result, ctx, 'Lisbon');
  assert.ok(m.flights.length >= 3 && m.flights.length <= 5);
  assert.ok(m.hotels.length >= 3 && m.hotels.length <= MIX_HOTELS);
  assert.deepEqual(m.flights.slice(0, 1).map((f) => f.id), [result.plans[0].flight.id], 'the suggested plans come first');
  assert.deepEqual(m.pick, { flightId: result.plans[0].flight.id, stayId: result.plans[0].stay.id });
  assert.deepEqual(m.suggestions.map((s) => s.key), result.plans.map((p) => p.key));
  // Each priced hotel adds up to the plan total when it is the plan's pair.
  const base = result.plans[0];
  const pr = hotelPrice(m.hotels.find((h) => h.id === base.stay.id), m.staysFor(base.flight), ctx);
  assert.equal(base.flight.total + pr.total, base.total);
  assert.match(pr.badge, /^Sample, /);
  // A flight whose dates were not searched: every hotel says so, never a guessed price.
  assert.deepEqual(hotelPrice(m.hotels[0], [], ctx), { unpriced: 'not_searched' });
  assert.deepEqual(hotelPrice({ id: 'nope' }, m.staysFor(base.flight), ctx), { unpriced: 'not_available' });
  assert.equal(UNPRICED_TEXT.not_searched, "We didn't search hotels for these dates.");
  const fc = flightCard(base.flight, ctx);
  assert.ok(fc.dirs.length === 2 && fc.price && fc.badge);
});

test('#72: each hotel has one photo, its facts and an "Open in Google Maps" search link (new tab, noopener)', () => {
  assert.equal(mapsUrl('Hotel Rua Nova', 'Chiado, Lisbon'), 'https://www.google.com/maps/search/?api=1&query=Hotel%20Rua%20Nova%2C%20Chiado%2C%20Lisbon');
  assert.equal(mapsUrl('A & B "Inn"', '1 Rua X, Porto'), `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('A & B "Inn", 1 Rua X, Porto')}`);
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const card = hotelCard(result.plans[0].stay, 'Chiado', 'Lisbon');
  assert.ok(card.photo && card.name && card.stars && card.rating && card.walk && card.cancel);
  assert.match(card.maps, /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
  // Audit 2: on a card the map snapshot is the Google Maps link; the actions read "Details · Compare".
  assert.match(app, /<a class="msnap msnap-\$\{size\}" href="\$\{esc\(card\.maps\)\}" target="_blank" rel="noopener" aria-label=/);
  assert.match(app, /data-photo="\$\{esc\(card\.id\)\}" aria-haspopup="dialog" aria-label="\$\{esc\(`Details: \$\{card\.name\}`\)\}">Details</);
  assert.match(app, /class="ul ext shmaps" href="\$\{esc\(mapsFor\(row, city\)\)\}" target="_blank" rel="noopener">Open in Google Maps/, 'on the Plan page');
  assert.match(app, /row\.maps \? `<p class="pdmaps"><a class="ul ext" href="\$\{esc\(row\.maps\)\}" target="_blank" rel="noopener">/, 'in the pop-up');
  void ctx;
});

test('#72: 2 cities: flights per leg, hotels per city, each city priced for the window its flights give', () => {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  const m = mixTwoCity(result, dates);
  assert.equal(m.legs.length, 3);
  assert.equal(m.cities.length, 2);
  assert.ok(m.legs.every((l) => l.flights.length >= 1) && m.cities.every((c) => c.hotels.length >= 1));
  const base = result.plans[0];
  const ctx = { sample: true, now: NOW, config };
  const total = base.flights.reduce((t, f) => t + f.total, 0) + m.cities.reduce((t, c, i) => t + hotelPrice(c.hotels.find((h) => h.id === base.stays[i].id), cityPool(c, cityWindowFor(i, base.flights, dates, m.between)), ctx).total, 0);
  assert.equal(total, base.total, 'the preselected pair adds up to Lowest price');
});

test('#72: the page: suggested chips, radio groups, a sticky bar with Review plan; the comparison folds below', () => {
  assert.match(app, /<div class="sugs" role="group" aria-label="Suggested pairs"><span class="small ash">Suggested:<\/span>/);
  // Decision #74: one radio group per step, its heading the label (the flight step's is mfH).
  assert.match(app, /role="radiogroup" aria-labelledby="\$\{hid\}">/);
  assert.match(app, /flightBlock\(all, flight, 'mixf', 'mfH', flabels, 'trip'\)/);
  assert.match(app, /<h3 class="mixh" id="mhH" tabindex="-1">Choose your hotel<\/h3>/);
  assert.match(app, /<div class="mixbar" role="region" aria-label="Your selection">/);
  assert.match(app, /id="mixReview"\$\{pick\.total === null \? ' disabled' : ''\}>Review plan →<\/button>/);
  assert.match(app, /<details class="cmpfold"><summary class="ul">Compare the suggested plans side by side<\/summary>/);
  assert.match(css, /\.mixbar\{position:sticky;bottom:0/);
  assert.match(css, /\.hlinks \.ul,\.shlinks \.ul\{display:inline-flex;align-items:center;min-height:44px/);
});

test('#72: the flight line reads Arrive → Layover → Depart at a connection; outbound and return are their own blocks', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const tl = flightTimeline(result.plans[0].flight, ctx);
  assert.match(tl.directions[0].head, /^Outbound · \w{3} \w{3} \d+$/);
  assert.match(tl.directions[1].head, /^Return · \w{3} \w{3} \d+$/);
  // In the node: the arrival head, the day and city, then the layover, then "departs".
  assert.match(app, /<\/small>\$\{x\.lay \? lay\(x\.lay\) : ''\}\$\{x\.dep \? `<small class="tdep">departs/);
  assert.match(app, /\$\{d\.head \? `<p class="tdh">\$\{esc\(d\.head\)\}<\/p>` : ''\}/);
});

test('#72: when the run carries the server picks (result.hotels, result.flight_choices), they follow the plan items', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const pool = ctx.staysFor(result.plans[0].flight);
  const last = pool[pool.length - 1];
  const fl = result.flights.filter((f) => !(f.failures || []).length);
  const withServer = { ...result, hotels: [{ hotel_id: 'x', windows: { [result.plans[0].flight.stay_window.key]: { offer_id: last.id } } }], flight_choices: [{ id: fl[fl.length - 1].id }] };
  const m = mixOneCity(withServer, ctx, 'Lisbon');
  assert.equal(m.hotels[m.hotels.length - 1].id, last.id);
  assert.equal(m.flights[m.flights.length - 1].id, fl[fl.length - 1].id);
});
