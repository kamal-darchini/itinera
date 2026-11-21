// Decision #78: check-in/check-out times and bed types on tap. View logic and source checks only, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findStay, detailsHotelId, bedsForRoom, timesLine, detailsLines, applyHotelDetails } from '../src/curation/hotel-details.js';
import { stayHandoff } from '../src/curation/handoff.js';
import { stayTable, stayFacts } from '../src/curation/present.js';
import { config, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const remote = fs.readFileSync(path.join(ROOT, 'src/ui/backend-remote.js'), 'utf8');

const DETAILS = {
  hotel_id: 'lp1', check_in: '15:00', check_out: '12:00',
  rooms: [{ name: 'Double Room with Private Bathroom', beds: 'Double bed' }, { name: 'Twin Room', beds: '2 Single beds' }],
  bed_types: ['Double bed', 'Single bed'],
};

/** A sample result whose plan stay looks like a LiteAPI stay of hotel lp1 with no times or beds. */
function liveLike(roomType = 'Double Room with Private Bathroom') {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const id = result.plans[0].stay.id;
  const seen = new Set();
  const mark = (s) => { if (s && s.id === id) { s.source = 'LiteAPI'; s.hotel_id = 'lp1'; s.check_in = 'missing'; s.check_out = 'missing'; s.room.type = roomType; s.room.beds = 'missing'; seen.add(s); } };
  for (const s of result.stays) mark(s);
  for (const p of result.plans) mark(p.stay);
  return { brief, result, id, marked: seen.size };
}

test('#78: beds of the booked room by its name, else the hotel\'s bed types, else nothing', () => {
  assert.deepEqual(bedsForRoom(DETAILS, 'Double Room with Private Bathroom'), { text: 'Double bed', matched: true });
  assert.deepEqual(bedsForRoom(DETAILS, '2 rooms · Twin room'), { text: '2 Single beds', matched: true }, 'the room count prefix and case don\'t matter');
  assert.deepEqual(bedsForRoom(DETAILS, 'Deluxe Suite'), { text: 'Rooms have: Double bed, Single bed', matched: false });
  assert.equal(bedsForRoom({ hotel_id: 'x' }, 'Deluxe Suite'), null);
  assert.equal(bedsForRoom(null, 'x'), null);
});

test('#78: the times line, and the pop-up lines', () => {
  assert.equal(timesLine(DETAILS), 'Check-in from 3:00 pm · Check-out by 12:00 pm');
  assert.equal(timesLine({ check_out: '11:00' }), 'Check-out by 11:00 am');
  assert.equal(timesLine({}), '');
  assert.deepEqual(detailsLines(DETAILS, 'Twin Room'), [
    { key: 'times', label: '', text: 'Check-in from 3:00 pm · Check-out by 12:00 pm' },
    { key: 'beds', label: 'Beds', text: '2 Single beds' },
  ]);
  assert.deepEqual(detailsLines({ hotel_id: 'lp1' }, 'Twin Room'), [], 'a hotel that gives nothing shows nothing extra');
  assert.doesNotMatch(JSON.stringify(detailsLines({ hotel_id: 'lp1', check_in: 'soon' }, '')), /unknown|undefined|null|missing/);
});

test('#78: details merge into every copy of the stay; the stay sheet and the Book hand-off show them', () => {
  const { brief, result, id, marked } = liveLike();
  assert.ok(marked >= 1);
  const offer = findStay({ result }, id);
  assert.equal(detailsHotelId(offer), 'lp1');
  assert.equal(applyHotelDetails({ result }, DETAILS), marked);
  assert.equal(applyHotelDetails({ result }, DETAILS), 0, 'merging again changes nothing (no redraw loop)');
  // A copy elsewhere (as after JSON: share link, server result) is merged too.
  const copy = JSON.parse(JSON.stringify({ stays: result.stays, plans: result.plans }));
  for (const s of [...copy.stays, ...copy.plans.map((p) => p.stay)]) if (s.id === id) { s.check_in = 'missing'; s.room.beds = 'missing'; }
  assert.ok(applyHotelDetails(copy, DETAILS) >= 2);
  assert.ok(copy.plans.filter((p) => p.stay.id === id).every((p) => p.stay.check_in === '15:00' && p.stay.room.beds === 'Double bed'));
  const plan = result.plans[0];
  assert.equal(plan.stay.check_in, '15:00');
  assert.equal(plan.stay.room.beds, 'Double bed');
  const block = stayHandoff(plan.stay, { brief, config, now: NOW, sample: false }, '2 · Stay');
  const line = (label) => block.lines.find((l) => l.label === label);
  assert.equal(line('Check-in').sub, 'From 3:00 pm');
  assert.equal(line('Check-out').sub, 'By 12:00 pm');
  assert.equal(line('Beds').text, 'Double bed');
  const c = { brief, config, now: NOW, sample: false, staysFor: result.staysFor };
  const st = stayTable(plan, result.plans, c);
  const room = stayFacts(st.current, 'To Chiado', 'Total').find((g) => g.group === 'Room').items;
  assert.match(room.find((x) => x.label === 'Room and beds').sub, /^Double bed · /);
  assert.equal(room.find((x) => x.label === 'Check-in').sub, 'from 3:00 pm');
});

test('#78: an unmatched room shows the hotel\'s bed types as "Rooms have: …"; times the offer had are kept', () => {
  const { brief, result } = liveLike('Deluxe Suite');
  result.plans[0].stay.check_in = '14:00';
  applyHotelDetails({ result }, DETAILS);
  const s = result.plans[0].stay;
  assert.equal(s.check_in, '14:00', 'the offer\'s own time is kept');
  assert.equal(s.check_out, '12:00');
  assert.equal(s.room.beds, 'Rooms have: Double bed, Single bed');
  const block = stayHandoff(s, { brief, config, now: NOW, sample: false }, '2 · Stay');
  assert.equal(block.lines.find((l) => l.label === 'Beds').text, 'Rooms have: Double bed, Single bed');
});

test('#78: without details the hand-off has no Beds line and sample stays never ask', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const s = result.plans[0].stay;
  assert.equal(detailsHotelId(s), '', 'sample stays are not LiteAPI stays');
  const block = stayHandoff(s, { brief, config, now: NOW, sample: true }, '2 · Stay');
  assert.ok(!block.lines.some((l) => l.label === 'Beds' && /unknown|missing/i.test(l.text)));
});

test('#78: UI wiring: pop-up loading line then facts, Plan page asks once, shared in-tab cache', () => {
  assert.match(app, /id="pdInfo" aria-live="polite"/);
  assert.match(app, /Loading check-in times and beds…/);
  assert.match(app, /if \(withInfo\) fillPhotoInfo\(dlg, offer\)/);
  assert.match(app, /if \(html\) box\.innerHTML = html; else box\.remove\(\); \/\/ a failure shows nothing extra/);
  assert.match(app, /const HOTEL_INFO = new Map\(\)/);
  assert.match(app, /if \(had\) return had\.promise;/, 'two taps at once share one request; a reopen uses the tab cache');
  assert.match(app, /planHotelInfo\(\[plan\.stay\], \(\) => renderPlan\(key\)\)/);
  assert.match(app, /planHotelInfo\(plan\.stays \|\| \[\], \(\) => renderMultiPlan\(key\)\)/);
  assert.match(app, /BACKEND\.hotelDetails\(S\.runId, id\)/);
  assert.match(app, /!S\.sample && detailsHotelId\(s\)/, 'never on sample data');
  assert.match(remote, /fetch\(`\/api\/hotel\/\$\{encodeURIComponent\(runId\)\}\/\$\{encodeURIComponent\(hotelId\)\}`/);
  assert.match(css, /\.pdinfo\{margin-top:var\(--s-4\)\}/);
  assert.doesNotMatch(app.slice(app.indexOf('const HOTEL_INFO'), app.indexOf('function openPhotos')), /unknown/i);
});
