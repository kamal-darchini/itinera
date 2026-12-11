// Roadmap #7: the plan's total says what it covers, from the offers' own facts only. One wording family for the plan
// card, the selection bar, the plan page and the Book drawer (src/curation/present.js planIncludes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planIncludes, totalCovers } from '../src/curation/present.js';

const brief = { travelers: { adults: 2, children: [] } };
const round = (extra = {}) => ({ source: 'Ignav', directions: [{}, {}], bags: { total: 180, status: 'estimated', checked_included: true }, ...extra });
const oneWay = (extra = {}) => ({ source: 'Ignav', directions: [{}], bags: { total: 90, status: 'estimated', checked_included: true }, ...extra });
const stay = (extra = {}) => ({ nights: 6, fees_known: true, fees_total: 0, ...extra });

test('flights + hotel: round trip for the party, bags, hotel nights, taxes and fees as LiteAPI lists them', () => {
  assert.equal(planIncludes({ flight: round(), stay: stay() }, brief),
    'Round-trip flights for 2 with carry-on and checked bags (estimated) · 6 hotel nights, taxes and fees included · Not stated: flight taxes');
  // Fees paid at the hotel are in the total, and said.
  assert.equal(planIncludes({ flight: round(), stay: stay({ fees_total: 48 }) }, brief),
    'Round-trip flights for 2 with carry-on and checked bags (estimated) · 6 hotel nights, taxes and fees included ($48 paid at the hotel) · Not stated: flight taxes');
  // A fare whose source says it includes taxes (Aviasales), bags from the airline, 2 cities.
  assert.equal(planIncludes({ flights: [oneWay({ source: 'Aviasales', bags: { total: 0, status: 'known', checked_included: true } }), oneWay({ source: 'Aviasales', bags: { total: 0, status: 'known', checked_included: true } })], stays: [stay({ nights: 3 }), stay({ nights: 3 })] }, brief),
    'Two one-way flights for 2 with carry-on and checked bags, taxes included · 6 nights in 2 hotels, taxes and fees included');
});

test('flights only: one round-trip fare, no hotel part; checked bags the total leaves out are said', () => {
  assert.equal(planIncludes({ flights: [round({ bags: { total: 0, status: 'estimated', checked_included: false } })], stays: [] }, brief),
    'Round-trip flights for 2 with carry-on bags (estimated) · Not stated: flight taxes · Not included: checked bags');
  assert.equal(planIncludes({ flights: [oneWay()], stays: [] }, { travelers: { adults: 1, children: [] } }),
    'One-way flight for 1 with carry-on and checked bags (estimated) · Not stated: flight taxes');
});

test('hotels only: the nights and what the rate lists; no flight part', () => {
  assert.equal(planIncludes({ flights: [], stays: [stay({ nights: 7 })] }, brief), '7 hotel nights, taxes and fees included');
});

test('the selection bar\'s short form: the parts and what isn\'t stated, one line', () => {
  assert.equal(planIncludes({ flight: round(), stay: stay() }, brief, '', true), 'Round-trip flights + 6 hotel nights · flight taxes not stated');
  assert.equal(planIncludes({ flights: [oneWay(), oneWay(), oneWay()], stays: [stay({ nights: 3, fees_known: false }), stay({ nights: 3 })] }, brief, 'premium economy on the flight out', true),
    'Three one-way flights (premium economy on the flight out) + 6 nights in 2 hotels · flight taxes, hotel taxes and fees not stated');
  assert.equal(planIncludes({ flights: [], stays: [stay()] }, brief, '', true), '6 hotel nights');
});

test('"not stated": a rate that lists no taxes or fees, a fare that doesn\'t say; never guessed', () => {
  assert.equal(planIncludes({ flight: round(), stay: stay({ fees_known: false, fees_total: 'missing' }) }, brief),
    'Round-trip flights for 2 with carry-on and checked bags (estimated) · 6 hotel nights · Not stated: flight taxes, hotel taxes and fees');
  // The budget tail stays on the plan page's line.
  assert.equal(totalCovers({ total: 3600, flight: round(), stay: stay({ fees_known: false }) }, { amount: 4000 }, '', brief),
    'Round-trip flights for 2 with carry-on and checked bags (estimated) · 6 hotel nights · Not stated: flight taxes, hotel taxes and fees · $400 under your $4,000');
});
