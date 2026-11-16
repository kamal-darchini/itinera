// Test helpers: load the real config and fixtures, and build small synthetic
// offers for the acceptance criteria that name exact numbers (AC6–AC17).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrip, setBriefField } from '../src/intake/parse.js';
import { searchSample } from '../src/search/sample-adapter.js';
import { runCuration } from '../src/curation/engine.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

export const config = readJson('config/good-criteria.json');
export const places = readJson('fixtures/places.json');
export const airports = readJson('fixtures/airports.json');
export const offers = readJson('fixtures/sample-offers.json');

/** A fixed "now" so price ages are stable: 2026-11-15 10:00 Pacific. */
export const NOW = Date.parse('2026-11-15T18:00:00Z');
export const TODAY = '2026-11-15';

const toggleOff = () => ({ on: false, mark: 'default' });

/** A minimal valid brief. Override any part. */
export function makeBrief(over = {}) {
  const base = {
    origin: { value: 'seattle', mark: 'read' },
    destination: { value: 'lisbon', mark: 'read', ambiguous: null },
    extra_destinations: [],
    dates: { start: '2027-03-12', end: '2027-03-16', nights: 4, mark: 'read' },
    travelers: { adults: 2, children: [], mark: 'read', ages_missing: false },
    budget: { amount: null, mark: 'default' },
    anchor: { value: 'Chiado', mark: 'default', said: null },
    cabin: { value: 'economy', mark: 'default' },
    toggles: {
      nonstop_only: toggleOff(), no_overnight: toggleOff(),
      depart_after: { on: false, mark: 'default', value: '09:00' },
      arrive_before: { on: false, mark: 'default', value: '21:00' },
      checked_bags: toggleOff(), walkable: toggleOff(), free_cancellation_only: toggleOff(),
      separate_beds: toggleOff(), must_haves: { on: false, mark: 'default', items: [] },
    },
    notes: [],
  };
  const b = { ...base, ...over };
  b.toggles = { ...base.toggles, ...(over.toggles || {}) };
  return b;
}

/** A segment: seg('SEA', '2027-03-12T10:00', '-07:00', 'ORD', '2027-03-12T16:00', '-05:00'). */
export function seg(from, dep, depTz, to, arr, arrTz, extra = {}) {
  return { carrier: 'ZZ', airline: 'Test Air', flight_no: `ZZ ${from}${to}`, from, to, dep, dep_tz: depTz, arr, arr_tz: arrTz, ...extra };
}

/** A raw flight offer. directions = [{ segments, layovers? }, ...]. */
export function rawFlight(id, directions, over = {}) {
  return {
    id, kind: 'flight', source: 'FareSite', price_type: 'cached',
    retrieved_at: new Date(NOW - 60 * 60000).toISOString(), expires_at: new Date(NOW + 86400000).toISOString(),
    currency: 'USD', item_url: null, search_url: `https://faresite.example/search?f=${id}`,
    carrier_type: 'full_service', ticketing: 'single',
    fare: { adult: 300, child: 300 }, bags: { carry_on: 0, checked: 0 },
    directions, ...over,
  };
}

/** A raw stay offer. */
export function rawStay(id, over = {}) {
  return {
    id, kind: 'stay', source: 'StaySite', price_type: 'cached',
    retrieved_at: new Date(NOW - 60 * 60000).toISOString(), expires_at: new Date(NOW + 86400000).toISOString(),
    currency: 'USD', item_url: `https://staysite.example/stay/${id}`, search_url: `https://staysite.example/search?p=${id}`,
    name: `Stay ${id}`, type: 'Hotel', area: 'Centre', lat: 0, lng: 0,
    to_anchor: { walk_min: 10, transit_min: 12 }, airport_transfer_min: 30,
    review: { score: 9, scale: 10, count: 200 },
    room: { type: 'Double room', rooms: 1, sleeps: 2, beds: '1 double bed', separate_beds: false, bathroom: 'private' },
    price: { nightly: 100, taxes_total: 0, fees_per_night: 0 },
    cancellation: { free: true, deadline: '2027-03-05' },
    amenities: [], check_in: '15:00', check_out: '11:00',
    ...over,
  };
}

/** A simple domestic nonstop round trip SEA–BOS with a given outbound time. */
export function nonstop(id, depOut = '2027-03-12T10:00', arrOut = '2027-03-12T18:30', over = {}) {
  return rawFlight(id, [
    { segments: [seg('SEA', depOut, '-08:00', 'BOS', arrOut, '-05:00')] },
    { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] },
  ], over);
}

export function curate(brief, flights, stays, extra = {}) {
  return runCuration({ brief, flights, stays, config, airports, now: NOW, ...extra });
}

/** Run a sample route end to end, the way the page does. */
export function runSample(text, dates, edits = []) {
  let brief = parseTrip(text, places, TODAY);
  if (dates) brief = setBriefField(brief, 'dates', dates, places);
  for (const [field, value] of edits) brief = setBriefField(brief, field, value, places);
  const found = searchSample(brief, offers, airports, NOW);
  const result = runCuration({ brief, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config, airports, now: NOW });
  return { brief, found, result, ctx: { brief, config, airports, now: NOW, sample: true, priceChanges: result.price_changes, overBudget: result.over_budget, overnightFallback: result.overnight_fallback, staysFor: result.staysFor } };
}

export const LISBON_TEXT = 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in. We love food and walkable neighborhoods. No red-eyes, please.';
export const LISBON_DATES = { start: '2027-10-04', end: '2027-10-11' };
export const MEXICO_TEXT = 'Denver to Mexico City, 5 nights in March, just me, near Roma Norte.';
export const MEXICO_DATES = { start: '2027-03-15', end: '2027-03-20' };
export const OSAKA_TEXT = 'Boston to Osaka, Apr 3 – 10, 2 adults and 2 kids (8 and 11), nonstop only.';
