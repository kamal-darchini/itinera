// Decision #73: the cabin choice above "Choose your flight". Sample data and source checks only, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabinButton, cabinOptions, cabinFlightList, baseCabin, cabinErrorText, hotelPrice, mixOneCity, MIX_FLIGHTS } from '../src/curation/mix.js';
import { judgeCabinFlights } from '../src/curation/engine.js';
import { config, airports, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const remote = fs.readFileSync(path.join(ROOT, 'src/ui/backend-remote.js'), 'utf8');

test('#73: button labels: the cheapest fare for the party when known, else "See price"', () => {
  assert.deepEqual(cabinButton('premium_economy', { status: 'ready', flights: [{ total: 3100 }, { total: 2940 }] }), { name: 'Premium economy', sub: 'from $2,940', text: 'Premium economy · from $2,940' });
  assert.equal(cabinButton('business', undefined).text, 'Business · See price');
  assert.equal(cabinButton('business', { status: 'error' }).text, 'Business · See price', 'a failure can be tapped again');
  assert.equal(cabinButton('business', { status: 'loading' }).text, 'Business · Loading…');
  assert.equal(cabinButton('business', { status: 'ready', flights: [] }).text, 'Business · None found');
  assert.equal(cabinErrorText('business'), "Couldn't load Business prices. Try again");
});

test('#73: the cabins offered, and the default is the cabin the brief asked for', () => {
  const { brief } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.equal(baseCabin(brief), 'economy');
  assert.deepEqual(cabinOptions(brief), ['economy', 'premium_economy', 'business']);
  const biz = { ...brief, cabin: { value: 'business', mark: 'read' } };
  assert.equal(baseCabin(biz), 'business');
  assert.deepEqual(cabinOptions({ ...brief, cabin: { value: 'first', mark: 'set' } }), ['economy', 'premium_economy', 'business', 'first']);
  assert.match(app, /cabin: baseCabin\(S\.brief\)/, 'the mix starts on the brief\'s cabin');
});

test('#73: a cabin\'s cards: passing fares cheapest first (≤ MIX_FLIGHTS); near misses only when none pass', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const l = cabinFlightList(result.flights, brief);
  assert.equal(l.closest, false);
  assert.ok(l.flights.length > 0 && l.flights.length <= MIX_FLIGHTS);
  assert.ok(l.flights.every((f) => f.failures.length === 0));
  assert.deepEqual(l.flights.map((f) => f.total), [...l.flights.map((f) => f.total)].sort((a, b) => a - b));
  const none = cabinFlightList(result.flights.map((f) => ({ ...f, failures: ['F4'] })), brief);
  assert.equal(none.closest, true, 'no passing fare: the closest ones, each card says what it misses');
});

test('#73: flights in another cabin are judged like the search\'s and re-price hotels from the windows already searched', () => {
  const { brief, found, result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const raws = found.flights.map((r) => ({ ...r, id: `business:${r.id}` }));
  const biz = judgeCabinFlights(raws, { brief, config, airports, now: NOW, fastest: result.flights[0].fastest_journey_min, suspended: new Set(result.suspended_toggles), cabin: 'business' });
  assert.ok(biz.every((f) => f.cabin === 'business' && f.stay_window && Array.isArray(f.failures)));
  // Same schedules as economy → same checks, same windows: a hotel prices the same for the same dates.
  const m = mixOneCity(result, ctx, 'Lisbon');
  const eco = result.flights.find((f) => f.failures.length === 0);
  const twin = biz.find((f) => f.id === `business:${eco.id}`);
  assert.deepEqual(twin.failures, eco.failures);
  const h = m.hotels[0];
  // On the page, stays come per searched window (stays_by_window), as backend-remote.js reads them.
  const byWin = { [eco.stay_window.key]: m.staysFor(eco) };
  const pageStays = (f) => byWin[f.stay_window.key] || [];
  assert.equal(hotelPrice(h, pageStays(twin), ctx).total, hotelPrice(h, pageStays(eco), ctx).total);
  assert.ok(Number.isFinite(hotelPrice(h, pageStays(twin), ctx).total));
  // A window the search didn't cover says so, never a guessed price.
  assert.deepEqual(hotelPrice(h, pageStays({ ...twin, stay_window: { key: '2099-01-01>2099-01-05' } }), ctx), { unpriced: 'not_searched' });
});

test('#73: the page: a radiogroup of 44 px buttons above the flight cards, loading and failure states, on-tap call only', () => {
  assert.match(app, /<div class="seg cabseg" role="radiogroup" aria-label="Cabin">/);
  assert.match(app, /role="radio" data-cabin="\$\{esc\(c\)\}"\$\{[^}]*data-paid="a fare check for this cabin"[^}]*\} aria-checked="\$\{on\}" tabindex="\$\{on \? 0 : -1\}"/);
  assert.match(app, /aria-busy="true"/);
  assert.match(app, /data-cabretry=/);
  assert.match(app, /<h3 class="mixh" id="mfH" tabindex="-1">Choose your flight<\/h3>\n\s+\$\{cabinsHtml\(st\)\}/);
  assert.match(app, /a load is never started by an arrow/);
  assert.match(css, /\.cabseg \.cab\{flex:1 1 0;min-width:0;min-height:44px/);
  assert.match(remote, /fetch\('\/api\/cabin'/);
  // The only caller of searchCabin is chooseCabin (a tap, Space/Enter, or Try again).
  assert.equal((app.match(/BACKEND\.searchCabin\(/g) || []).length + (app.match(/call\.call\(BACKEND, runId, cabin/g) || []).length, 1, 'one loader (UX-4: the yes goes around the free-press gate)');
  // CABIN-2: 2-city trips have the control on each flight (its own radiogroup); the one loader is shared.
  assert.match(app, /aria-label="Cabin for this flight"/);
  assert.match(app, /\$\{legCabinsHtml\(st, i\)\}/);
});
