// Roadmap #15 (Book it: a clear hand-off) and #16 (day-by-day trip timeline) on the Plan page.
// Fixtures only: the sample offers and synthetic offers; no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handoffBlocks, multiHandoffBlocks, tripDays, multiTripDays, cabinOf, handoffButton, HANDOFF_PRICE_NOTE } from '../src/curation/handoff.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { swapPart } from '../src/curation/pick.js';
import { config, places, airports, offers, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const BAD = /undefined|null|missing|unknown|NaN/i;

function oneCity() {
  const r = runSample(LISBON_TEXT, LISBON_DATES);
  const ctx = { ...r.ctx, places, sample: false };
  return { r, plan: r.result.plans[0], ctx };
}

function twoCity(mode = 'flight') {
  const TEXT = 'From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.';
  const b = setBriefField(setBriefField(parseTrip(TEXT, places, '2026-11-19', { multiCity: true }), 'city_nights', [4, 3], places), 'between', mode, places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { plan: result.plans[0], ctx: { brief: b, config, airports, places, now: NOW, sample: false } };
}

const allText = (blocks) => JSON.stringify(blocks.map((x) => ({ ...x, button: x.button && x.button.text })));

// ---- #15 -----------------------------------------------------------------------------------

test('#15: 1 city: a flight block (airline, numbers, dates and times per direction, cabin) and a stay block (hotel, room, dates, nights, cancellation)', () => {
  const { plan, ctx } = oneCity();
  const [f, s] = handoffBlocks(plan, ctx);
  assert.equal(f.kind, 'flight');
  const dirs = f.lines.filter((l) => /^(Outbound|Return) · /.test(l.label));
  assert.equal(dirs.length, 2);
  for (const [i, d] of plan.flight.directions.entries()) {
    for (const sg of d.segments) assert.ok(dirs[i].text.includes(sg.flight_no), `${sg.flight_no} named`);
    assert.match(dirs[i].sub, /\d:\d\d [ap]m .+ → \d:\d\d [ap]m /);
  }
  assert.match(dirs[0].sub, /\(\+1, \w{3} \w{3} \d+\)$/); // the overnight arrival says the day it lands
  assert.deepEqual(f.lines.find((l) => l.label === 'Cabin'), { label: 'Cabin', text: 'Economy', sub: '' });
  assert.match(f.price.main, /^\$[\d,]+ for 2$/);
  assert.ok(f.price.subs[0].includes(plan.flight.source), 'the price names its source and age');
  assert.equal(f.note, HANDOFF_PRICE_NOTE);
  assert.equal(HANDOFF_PRICE_NOTE, 'Prices may differ there; check the total before paying.');
  assert.match(f.button.text, /^Open (a search )?on /);
  // Decision #78: the room's beds have their own line when the stay lists them (the sample stay does).
  assert.deepEqual(s.lines.map((l) => l.label), ['Hotel', 'Room', 'Beds', 'Check-in', 'Check-out', 'Nights', 'Cancellation']);
  assert.equal(s.lines[0].text, plan.stay.name);
  assert.equal(s.lines[2].text, plan.stay.room.beds);
  assert.equal(s.lines[5].text, `${plan.stay.nights} nights`);
  assert.equal(s.lines[6].sub, `As ${plan.stay.source} lists it`);
  assert.doesNotMatch(allText([f, s]), BAD);
});

test('#15: a missing field drops its line, never "unknown" or "undefined"', () => {
  const { plan, ctx } = oneCity();
  const bare = {
    ...plan,
    stay: { ...plan.stay, room: { ...plan.stay.room, type: 'missing' }, check_in: 'missing', check_out: null, cancellation: undefined, unconfirmed: [] },
    flight: { ...plan.flight, directions: plan.flight.directions.map((d) => ({ ...d, segments: d.segments.map((sg) => ({ ...sg, flight_no: 'missing', airline: 'missing', carrier: 'missing' })) })) },
  };
  const [f, s] = handoffBlocks(bare, ctx);
  assert.equal(s.lines.find((l) => l.label === 'Room'), undefined);
  assert.equal(s.lines.find((l) => l.label === 'Cancellation'), undefined);
  assert.equal(s.lines.find((l) => l.label === 'Check-in').sub, '');
  assert.equal(s.lines.find((l) => l.label === 'Check-out').sub, '');
  assert.equal(f.lines[0].text, 'Flight'); // no airline, no numbers: the line keeps its times only
  assert.doesNotMatch(f.hint, /missing|undefined/);
  assert.doesNotMatch(allText([f, s]), BAD);
  // Two rooms: the Room line says to choose them on the site.
  const [, two] = handoffBlocks({ ...plan, stay: { ...plan.stay, room: { ...plan.stay.room, rooms: 2 } } }, ctx);
  assert.equal(two.lines.find((l) => l.label === 'Room').sub, "Choose 2 rooms on the site; the link doesn't set the room count.");
  // No link (test mode): no button at all.
  assert.equal(handoffButton({ ...plan.stay, item_url: 'missing', search_url: 'missing' }), null);
});

test('#15: button words say where they open; a hotel page reads "Open hotel booking"; the page opens them in a new tab', () => {
  const { plan } = oneCity();
  assert.deepEqual(handoffButton({ ...plan.flight, price_type: 'live_quote', source: 'Ignav', item_url: 'https://ignav.example/x' }), { text: 'Open on Ignav', url: 'https://ignav.example/x', is_search: false });
  assert.equal(handoffButton({ ...plan.stay, price_type: 'live_quote', source: 'LiteAPI', item_url: 'https://book.example/h' }).text, 'Open hotel booking');
  assert.equal(handoffButton({ ...plan.stay, price_type: 'cached', source: 'StaySite' }).text, 'Open a search on StaySite');
  assert.match(app, /function link\(l\)[\s\S]{0,200}target="_blank" rel="noopener"/);
  assert.match(app, /function handoffHtml\(/);
  assert.equal((app.match(/handoffHtml\(/g) || []).length, 3); // defined once, used on the 1-city and 2-city plan
});

test('#15: a mixed pick (another flight swapped in) and a cabin flight (#73) hand off what was picked', () => {
  const { r, plan, ctx } = oneCity();
  const other = r.result.flights.find((x) => x.id !== plan.flight.id && x.failures.length === 0) || r.result.flights.find((x) => x.id !== plan.flight.id);
  const mixed = swapPart(plan, 'flight', { ...other, cabin: 'business' }, r.brief, r.result.plans[0].total, r.result.staysFor);
  const [f] = handoffBlocks(mixed, ctx);
  assert.ok(f.lines[0].text.includes(other.directions[0].segments[0].flight_no));
  assert.equal(cabinOf(mixed.flight, r.brief), 'Business');
  assert.equal(f.lines.find((l) => l.label === 'Cabin').text, 'Business');
  assert.equal(cabinOf({ cabin: 'premium_economy' }, r.brief), 'Premium economy');
});

test('#15: 2 cities: one block per flight leg and per stay, in booking order', () => {
  const { plan, ctx } = twoCity('flight');
  const blocks = multiHandoffBlocks(plan, ctx);
  assert.deepEqual(blocks.map((b) => b.title), ['1 · Flight to Lisbon', '2 · Flight to Porto', '3 · Flight home', '4 · Stay in Lisbon', '5 · Stay in Porto']);
  assert.equal(blocks[0].lines[0].label.startsWith('To Lisbon · '), true);
  assert.equal(blocks[3].lines[0].text, plan.stays[0].name);
  assert.doesNotMatch(allText(blocks), BAD);
  assert.equal(multiHandoffBlocks(twoCity('ground').plan, twoCity('ground').ctx).length, 4);
});

// ---- #16 -----------------------------------------------------------------------------------

test('#16: 1 city: Day 1 leave → depart → arrive (+1) → check in; the nights collapsed; the last day check out → depart → home', () => {
  const { plan, ctx } = oneCity();
  const days = tripDays(plan, ctx);
  assert.deepEqual(days.map((d) => d.kind), ['day', 'stay', 'day']);
  const [d1, mid, last] = days;
  assert.equal(d1.heading, 'Day 1 · Mon Oct 4');
  assert.deepEqual(d1.events.map((e) => e.text.split(' ')[0]), ['Depart', 'Arrive', 'Check'] /* Kamal round 10: no Leave home */);
  const arrive = d1.events[1];
  assert.equal(arrive.plus, 1); // SEA 7:05 am → LIS 8:15 am the next day
  assert.equal(d1.events[2].plus, 1); // check-in is on the landing day
  assert.equal(mid.heading, `${plan.stay.nights} nights in Lisbon · ${plan.stay.name}`);
  assert.equal(mid.sub, 'Tue Oct 5 to Mon Oct 11');
  assert.equal(last.date, plan.stay.check_out_date); // check-out on the hotel's own day
  assert.equal(last.heading, 'Day 8 · Mon Oct 11');
  assert.deepEqual(last.events.map((e) => e.text.split(' ')[0]), ['Check', 'Depart', 'Arrive']);
  assert.match(last.events[2].text, /^Arrive home in Seattle \(SEA\)$/);
  assert.equal(last.events[2].plus, 0);
  assert.doesNotMatch(JSON.stringify(days), BAD);
});

test('#16: an overnight return lands "+1" on the last day; times are the flight line\'s local times', () => {
  const { plan, ctx } = oneCity();
  const back = plan.flight.directions[1];
  const late = { ...back, dep: back.dep.slice(0, 11) + '22:30', arr: '2027-10-12T06:10' };
  const p = { ...plan, flight: { ...plan.flight, directions: [plan.flight.directions[0], late] } };
  const last = tripDays(p, ctx).at(-1);
  assert.equal(last.events[1].time, '10:30 pm');
  assert.equal(last.events[2].time, '6:10 am');
  assert.equal(last.events[2].plus, 1);
});

test('#16: 2 cities: both stays, the change day with the between flight (or on your own), then home', () => {
  const { plan, ctx } = twoCity('flight');
  const days = multiTripDays(plan, ctx);
  assert.deepEqual(days.map((d) => d.kind), ['day', 'stay', 'day', 'stay', 'day']);
  assert.match(days[1].heading, new RegExp(`^${plan.stays[0].nights} nights in Lisbon · `));
  assert.match(days[3].heading, new RegExp(`^${plan.stays[1].nights} nights in Porto · `));
  assert.equal(days[2].date, plan.stays[0].check_out_date);
  assert.deepEqual(days[2].events.map((e) => e.text.split(' ')[0]), ['Check', 'Depart', 'Arrive', 'Check']);
  assert.equal(days[4].date, plan.stays[1].check_out_date);
  assert.ok(days[4].n > days[2].n && days[2].n > days[0].n);
  const self = multiTripDays(twoCity('self').plan, twoCity('self').ctx);
  assert.match(self[2].events[1].text, /^Get to Porto on your own \(not in this plan\)$/);
  assert.doesNotMatch(JSON.stringify(days), BAD);
});

test('#16: the page: a list with headings, the AI layout\'s "journey" slot (after the summary), tokens only, prints on one page', () => {
  assert.match(app, /journey: tripDaysHtml\(tripDays\(plan, \{ \.\.\.c, places: DATA\.places \}\), tripCalHtml\(plan, \[cityName\(b\.destination\.value\)\]\)\)/);
  assert.match(app, /tripDaysHtml\(multiTripDays\(/);
  assert.match(app, /<ol class="tdays"/);
  assert.match(app, /<h5 class="tdh5">/);
  const block = css.slice(css.indexOf('/* ===== Roadmap #15 and #16'));
  assert.ok(block.length > 100);
  assert.doesNotMatch(block, /#[0-9a-f]{3,6}\b|rgb\(/i); // no new colors
  assert.match(block, /@media print\{.*\.tdays/);
  assert.match(block, /@media \(max-width:640px\)\{\.tde li\{grid-template-columns:minmax\(0,1fr\)/); // 400 px: one column
});
