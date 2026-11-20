// Roadmap #5, take it with you (src/ui/takeaway.js, docs/build-notes/takeaway.md):
// a calendar file and a "Send to my partner" summary, made in the browser.
// No network: sample data and hand-made 2-city offers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs } from '../src/curation/multi.js';
import { planIcs, icsFileName, planSummaryText, icsEscape, icsFold, icsUtc, takeawayParty, sendSummary, sendFeedback, downloadIcs } from '../src/ui/takeaway.js';
import { config, places, airports, NOW, TODAY, rawFlight, rawStay, seg, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const DATA = { places, airports };
const URL1 = 'https://itinera.example/#/trip/00000000-0000-4000-8000-000000000001/plan/cheapest';

/**
 * RFC 5545 basics, checked by hand (no validator package): CRLF only, every
 * line ≤ 75 octets (continuations start with a space), BEGIN/END nesting,
 * the calendar's VERSION and PRODID, and per VEVENT exactly one UID, DTSTAMP
 * and DTSTART, a DTEND after it, UTC or DATE values, escaped TEXT values.
 */
function validateIcs(text) {
  const errors = [];
  if (!text.endsWith('\r\n')) errors.push('must end with CRLF');
  if (/[^\r]\n/.test(text) || /\r(?!\n)/.test(text)) errors.push('bare LF or CR');
  const physical = text.slice(0, -2).split('\r\n');
  physical.forEach((l, i) => { if (Buffer.byteLength(l, 'utf8') > 75) errors.push(`line ${i + 1} is over 75 octets`); });
  const lines = [];
  for (const l of physical) {
    if (l.startsWith(' ')) lines[lines.length - 1] += l.slice(1);
    else lines.push(l);
  }
  const stack = [];
  let ev = null;
  const events = [];
  for (const l of lines) {
    const m = /^([A-Z-]+)((?:;[A-Z-]+=[^:;]+)*):(.*)$/.exec(l);
    if (!m) { errors.push(`not a content line: ${l}`); continue; }
    const [, name, params, value] = m;
    if (name === 'BEGIN') { stack.push(value); if (value === 'VEVENT') ev = {}; continue; }
    if (name === 'END') {
      if (stack.pop() !== value) errors.push(`END:${value} out of order`);
      if (value === 'VEVENT') { events.push(ev); ev = null; }
      continue;
    }
    if (ev) {
      if (['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY'].includes(name) && name in ev) errors.push(`${name} twice in one event`);
      ev[name] = { params, value };
    } else if (stack.length === 1) (stack.props = stack.props || {})[name] = value;
    if (['SUMMARY', 'DESCRIPTION', 'LOCATION', 'X-WR-CALNAME'].includes(name) && /(^|[^\\])[,;]/.test(value.replace(/\\\\/g, ''))) errors.push(`${name} has an unescaped , or ;`);
  }
  if (stack.length) errors.push('unclosed components');
  if (lines[0] !== 'BEGIN:VCALENDAR' || lines.at(-1) !== 'END:VCALENDAR') errors.push('not one VCALENDAR');
  if (!lines.includes('VERSION:2.0') || !lines.some((l) => l.startsWith('PRODID:'))) errors.push('VERSION / PRODID missing');
  const uids = new Set();
  for (const e of events) {
    for (const p of ['UID', 'DTSTAMP', 'DTSTART', 'DTEND']) if (!e[p]) errors.push(`event without ${p}`);
    if (!e.UID || uids.has(e.UID.value)) errors.push('UID missing or repeated');
    if (e.UID) uids.add(e.UID.value);
    if (e.DTSTAMP && !/^\d{8}T\d{6}Z$/.test(e.DTSTAMP.value)) errors.push('DTSTAMP not UTC');
    const dated = e.DTSTART && e.DTSTART.params === ';VALUE=DATE';
    const re = dated ? /^\d{8}$/ : /^\d{8}T\d{6}Z$/;
    if (e.DTSTART && !re.test(e.DTSTART.value)) errors.push(`DTSTART ${e.DTSTART.value}`);
    if (e.DTEND && (!re.test(e.DTEND.value) || e.DTEND.params !== e.DTSTART.params)) errors.push(`DTEND ${e.DTEND.value}`);
    if (e.DTSTART && e.DTEND && !(e.DTEND.value > e.DTSTART.value)) errors.push('DTEND not after DTSTART');
  }
  return { errors, events, lines };
}
const unescape = (v) => v.replace(/\\n/g, '\n').replace(/\\([,;\\])/g, '$1');

// ---- 1-city ---------------------------------------------------------------------------

test('(a) 1-city .ics: valid RFC 5545 basics, one event per flight segment plus check-in and check-out', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  const ics = planIcs(plan, brief, DATA, { now: NOW, url: URL1 });
  const { errors, events } = validateIcs(ics);
  assert.deepEqual(errors, []);
  const segs = plan.flight.directions.flatMap((d) => d.segments);
  assert.equal(events.length, segs.length + 2);
  assert.equal(events[0].DTSTAMP.value, '20261115T180000Z');
  // Each flight in UTC from its own local time + offset (Seattle −07:00, Newark −04:00, Lisbon +01:00 in October).
  assert.deepEqual(events.slice(0, 4).map((e) => [e.DTSTART.value, e.DTEND.value]), [
    ['20271004T140500Z', '20271004T193000Z'], // SEA 7:05 am → EWR 3:30 pm
    ['20271004T234500Z', '20271005T071500Z'], // EWR 7:45 pm → LIS 8:15 am next day
    ['20271011T094000Z', '20271011T171500Z'], // LIS 10:40 am → EWR 1:15 pm
    ['20271011T203000Z', '20271012T025000Z'], // EWR 4:30 pm → SEA 7:50 pm
  ]);
  for (const [i, s] of segs.entries()) {
    assert.equal(events[i].DTSTART.value, icsUtc(Date.parse(`${s.dep}:00${s.dep_tz}`)));
    const d = unescape(events[i].DESCRIPTION.value);
    assert.ok(d.includes(`local time (UTC${s.dep_tz.replace('-', '−')})`), 'the local time and its offset are written out');
  }
  assert.equal(unescape(events[1].SUMMARY.value), 'Flight UA 64: Newark → Lisbon');
  // The stay: all-day events on its dates, with the hotel's clock time in the title.
  const [cin, cout] = events.slice(-2);
  assert.deepEqual([cin.DTSTART.params, cin.DTSTART.value, cin.DTEND.value], [';VALUE=DATE', '20271005', '20271006']);
  assert.equal(unescape(cin.SUMMARY.value), 'Check in: Casa Graça (from 2:00 pm)');
  assert.equal(unescape(cout.SUMMARY.value), 'Check out: Casa Graça (by 11:00 am)');
  assert.equal(cout.DTSTART.value, '20271011');
  assert.equal(unescape(cin.LOCATION.value), 'Graça, Lisbon');
  assert.equal(events[0].URL.value, URL1);
  assert.equal(icsFileName(plan, brief, places), 'itinera-lisbon-2027-10-04.ics');
  // Same plan → same file (stable UIDs, so a second import updates the events).
  assert.equal(planIcs(plan, brief, DATA, { now: NOW, url: URL1 }), ics);
});

test('(a) Escaping and folding: TEXT specials escaped; long UTF-8 lines folded at 75 octets and unfold to the original', () => {
  assert.equal(icsEscape('Hotel A, B; C\\D\nE'), 'Hotel A\\, B\\; C\\\\D\\nE');
  const line = `DESCRIPTION:${'Graça · São Bento → Alfama '.repeat(8)}`;
  const folded = icsFold(line);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 2);
  for (const p of parts) assert.ok(Buffer.byteLength(p, 'utf8') <= 75, p);
  assert.ok(parts.slice(1).every((p) => p.startsWith(' ')));
  assert.equal(parts.map((p, i) => (i ? p.slice(1) : p)).join(''), line);
  assert.equal(icsFold('SHORT:x'), 'SHORT:x');
  // A hotel name with a comma and a semicolon stays one value.
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = { ...result.plans[0], stay: { ...result.plans[0].stay, name: 'Rua Nova; Rooms, Lisbon' } };
  const { errors, events } = validateIcs(planIcs(plan, brief, DATA, { now: NOW }));
  assert.deepEqual(errors, []);
  assert.equal(unescape(events.at(-1).SUMMARY.value), 'Check out: Rua Nova; Rooms, Lisbon (by 11:00 am)');
});

test('(b) 1-city summary: dates, party, flights with local times, hotel and area, total, prices checked, the link; no internal ids', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  const text = planSummaryText(plan, brief, DATA, { url: URL1, checkedAt: '2026-11-15T18:00:00Z', now: NOW, timeZone: 'UTC' });
  assert.equal(text, [
    'Trip to Lisbon: Mon Oct 4 – Mon Oct 11, 2027 · 2 adults',
    '',
    'Flights (local times)',
    '  Mon Oct 4: UA 1288 Seattle (SEA) 7:05 am → Newark (EWR) 3:30 pm',
    '  Mon Oct 4: UA 64 Newark (EWR) 7:45 pm → Lisbon (LIS) 8:15 am (Tue Oct 5)',
    '  Mon Oct 11: UA 65 Lisbon (LIS) 10:40 am → Newark (EWR) 1:15 pm',
    '  Mon Oct 11: UA 2131 Newark (EWR) 4:30 pm → Seattle (SEA) 7:50 pm',
    '',
    'Hotel',
    '  Casa Graça, Graça',
    '  Oct 5 – 11 (6 nights) · free cancellation',
    '',
    `Total $${plan.total.toLocaleString('en-US')} for 2 travelers, flights and hotel. Not booked yet.`,
    'Prices checked Nov 15, 6:00 pm, may have changed.',
    '',
    URL1,
  ].join('\n'));
  for (const id of [plan.flight.id, plan.stay.id, plan.key]) assert.ok(!text.replace(URL1, '').includes(id), `no ${id}`);
  assert.ok(!/FareSite|StaySite|lis-|missing|undefined|null/.test(text));
  // A street address, when the source gives one, wins over the area.
  const withAddress = planSummaryText({ ...plan, stay: { ...plan.stay, address: 'Rua da Graça 12' } }, brief, DATA, {});
  assert.ok(withAddress.includes('  Casa Graça, Rua da Graça 12'));
  assert.ok(!withAddress.includes('Prices checked'), 'no checked time given → no line');
});

test('Party line: adults and children with ages', () => {
  assert.equal(takeawayParty({ travelers: { adults: 1, children: [] } }), '1 adult');
  assert.equal(takeawayParty({ travelers: { adults: 2, children: [9] } }), '2 adults, 1 child (age 9)');
  assert.equal(takeawayParty({ travelers: { adults: 2, children: [8, 11] } }), '2 adults, 2 children (ages 8, 11)');
});

// ---- 2-city ---------------------------------------------------------------------------

const DATES = { start: '2027-03-03', change: '2027-03-07', end: '2027-03-10' };
const leg = (id, fare, from, dep, depTz, to, arr, arrTz) => rawFlight(id, [{ segments: [seg(from, dep, depTz, to, arr, arrTz, { flight_no: `TP ${id.slice(1) || '1'}0`, airline: 'TAP' })] }], { fare: { adult: fare, child: fare } });
const OUT = [leg('A1', 500, 'SEA', '2027-03-03T22:00', '-08:00', 'LIS', '2027-03-04T15:00', '+00:00')];
const BETWEEN = [leg('M1', 60, 'LIS', '2027-03-07T09:00', '+00:00', 'OPO', '2027-03-07T10:00', '+00:00')];
const HOME = [leg('H1', 600, 'OPO', '2027-03-10T08:00', '+00:00', 'SEA', '2027-03-10T14:00', '-07:00')];
const stays = (city) => [rawStay(city === 'lisbon' ? 'L1' : 'P1', { name: city === 'lisbon' ? 'Casa Alfama' : 'Ribeira Rooms', area: city === 'lisbon' ? 'Alfama' : 'Ribeira', address: city === 'porto' ? 'Cais da Ribeira 5' : undefined })];
const AC93A = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';

function multi(mode = 'flight') {
  const b = setBriefField(setBriefField(parseTrip(AC93A, places, TODAY, { multiCity: true }), 'city_nights', [4, 3], places), 'between', mode, places);
  const raws = mode === 'flight' ? [OUT, BETWEEN, HOME] : [OUT, HOME];
  const legs = multiLegs(b, DATES).map((l, i) => ({ ...l, raws: raws[i] }));
  const r = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates: DATES, legs, cityStays: (c) => stays(c), maxWindows: 3 });
  return { brief: b, plan: r.plans[0] };
}

test('(c) 2-city .ics: three flights across zones, a check-in and check-out per city; valid', () => {
  const { brief, plan } = multi();
  const { errors, events } = validateIcs(planIcs(plan, brief, DATA, { now: NOW, url: URL1 }));
  assert.deepEqual(errors, []);
  assert.deepEqual(events.map((e) => unescape(e.SUMMARY.value)), [
    'Flight TP 10: Seattle → Lisbon', 'Flight TP 10: Lisbon → Porto', 'Flight TP 10: Porto → Seattle',
    'Check in: Casa Alfama (from 3:00 pm)', 'Check out: Casa Alfama (by 11:00 am)',
    'Check in: Ribeira Rooms (from 3:00 pm)', 'Check out: Ribeira Rooms (by 11:00 am)',
  ]);
  // SEA 22:00 −08:00 → LIS 15:00 +00:00 the next day: 06:00Z to 15:00Z; OPO 08:00 +00:00 → SEA 14:00 −07:00: 08:00Z to 21:00Z.
  assert.deepEqual([events[0].DTSTART.value, events[0].DTEND.value], ['20270304T060000Z', '20270304T150000Z']);
  assert.deepEqual([events[2].DTSTART.value, events[2].DTEND.value], ['20270310T080000Z', '20270310T210000Z']);
  assert.deepEqual(events.slice(3).map((e) => e.DTSTART.value), ['20270304', '20270307', '20270307', '20270310']);
  assert.equal(unescape(events[5].LOCATION.value), 'Cais da Ribeira 5, Porto');
  assert.equal(icsFileName(plan, brief, places), 'itinera-lisbon-porto-2027-03-03.ics');
});

test('(c) 2-city summary: both cities, each leg, each hotel under its city, the total and link', () => {
  const { brief, plan } = multi();
  const text = planSummaryText(plan, brief, DATA, { url: URL1, checkedAt: '2026-11-15T18:00:00Z', now: NOW, timeZone: 'UTC' });
  assert.equal(text, [
    'Trip to Lisbon and Porto: Wed Mar 3 – Wed Mar 10, 2027 · 2 adults',
    '',
    'Flights (local times)',
    '  Wed Mar 3: TP 10 Seattle (SEA) 10:00 pm → Lisbon (LIS) 3:00 pm (Thu Mar 4)',
    '  Sun Mar 7: TP 10 Lisbon (LIS) 9:00 am → Porto (OPO) 10:00 am',
    '  Wed Mar 10: TP 10 Porto (OPO) 8:00 am → Seattle (SEA) 2:00 pm',
    '',
    'Hotels',
    '  Lisbon: Casa Alfama, Alfama',
    '  Mar 4 – 7 (3 nights) · free cancellation',
    '  Porto: Ribeira Rooms, Cais da Ribeira 5',
    '  Mar 7 – 10 (3 nights) · free cancellation',
    '',
    `Total $${plan.total.toLocaleString('en-US')} for 2 travelers, flights and hotels. Not booked yet.`,
    'Prices checked Nov 15, 6:00 pm, may have changed.',
    '',
    URL1,
  ].join('\n'));
  assert.ok(!/L1|P1|A1|M1|H1/.test(text.replace(URL1, '')));
});

test('(c) 2-city by train or bus: the day between is said in the summary and the calendar, as not booked', () => {
  const { brief, plan } = multi('ground');
  const text = planSummaryText(plan, brief, DATA, {});
  assert.ok(text.includes('  Sun Mar 7: Lisbon to Porto by train or bus (not in this plan)'));
  const { errors, events } = validateIcs(planIcs(plan, brief, DATA, { now: NOW }));
  assert.deepEqual(errors, []);
  const day = events.find((e) => unescape(e.SUMMARY.value).startsWith('Lisbon to Porto'));
  assert.deepEqual([unescape(day.SUMMARY.value), day.DTSTART.value], ['Lisbon to Porto (train or bus, not booked)', '20270307']);
});

// ---- Browser side ------------------------------------------------------------------------

test('Send to my partner: share sheet when there is one; closed sheet is quiet; else copy', async () => {
  const shared = [];
  assert.equal(await sendSummary('hi', 'Our trip plan', { navigator: { share: async (d) => { shared.push(d); } } }), 'shared');
  assert.deepEqual(shared, [{ title: 'Our trip plan', text: 'hi' }]);
  const abort = Object.assign(new Error('x'), { name: 'AbortError' });
  assert.equal(await sendSummary('hi', 't', { navigator: { share: async () => { throw abort; } } }), 'cancelled');
  const copied = [];
  const clipboard = { writeText: async (t) => { copied.push(t); } };
  assert.equal(await sendSummary('hi', 't', { navigator: { share: async () => { throw new Error('not allowed'); } }, clipboard }), 'copied');
  assert.equal(await sendSummary('yo', 't', { navigator: {}, clipboard }), 'copied');
  assert.deepEqual(copied, ['hi', 'yo']);
  assert.equal(await sendSummary('x', 't', { navigator: null, clipboard: null, document: null }), 'failed');
  assert.deepEqual(['shared', 'copied', 'cancelled', 'failed'].map(sendFeedback), ['Sent.', 'Copied. Paste it in a message.', '', "Couldn't copy. Select the text and copy it."]);
});

test('Add to calendar: a text/calendar Blob saved with its file name; no network', () => {
  const made = [];
  const clicked = [];
  const body = { appendChild: () => {}, removeChild: () => {} };
  const env = {
    document: { body, createElement: () => ({ click() { clicked.push(this.download); } }) },
    URL: { createObjectURL: (b) => { made.push(b); return 'blob:x'; }, revokeObjectURL: () => {} },
    Blob: class { constructor(parts, opts) { this.parts = parts; this.type = opts.type; } },
  };
  assert.equal(downloadIcs('BEGIN:VCALENDAR\r\n', 'itinera-lisbon.ics', env), true);
  assert.deepEqual([made[0].type, made[0].parts[0], clicked[0]], ['text/calendar;charset=utf-8', 'BEGIN:VCALENDAR\r\n', 'itinera-lisbon.ics']);
  assert.equal(downloadIcs('x', 'y', { document: null, URL: null, Blob: null }), false);
});
