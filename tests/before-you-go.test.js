// Roadmap #24 (airport to hotel, in a line) and #28 (Before you go) on the Plan page.
// Fixtures only: the sample offers, stubbed transfer notes; no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tripDays, multiTripDays, planTransfers, transferLine, transferText, lateArrival, beforeYouGo, ENTRY_SOURCES, LATE_ARRIVAL_TEXT } from '../src/curation/handoff.js';
import { checkLayout } from '../src/curation/layout.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { config, places, airports, offers, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');

function oneCity(notes = {}) {
  const r = runSample(LISBON_TEXT, LISBON_DATES);
  return { plan: r.result.plans[0], ctx: { ...r.ctx, places, sample: false, transferNotes: notes } };
}

function twoCity() {
  const TEXT = 'From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.';
  const b = setBriefField(setBriefField(parseTrip(TEXT, places, '2026-11-19', { multiCity: true }), 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { plan: result.plans[0], ctx: { brief: b, config, airports, places, now: NOW, sample: false } };
}

const withArrival = (plan, arr) => ({ ...plan, flight: { ...plan.flight, directions: [{ ...plan.flight.directions[0], arr }, plan.flight.directions[1]] } });

// ---- #24 ----------------------------------------------------------------------------------------

test('#24: every airport has map coordinates; the line is our straight-line distance, rounded, and says so', () => {
  for (const [code, a] of Object.entries(airports)) if (code !== '_note') assert.ok(Number.isFinite(a.lat) && Number.isFinite(a.lng), code);
  const { plan, ctx } = oneCity();
  const [t] = planTransfers(plan, ctx);
  assert.equal(t.line, 'Lisbon airport (LIS) to Graça: about 6 km in a straight line');
  assert.equal(t.ai, '');
  assert.equal(transferText(t), t.line, 'no AI note: the distance alone');
  const near = transferLine('LIS', { name: 'H', area: 'missing', lat: 38.775, lng: -9.134 }, '2027-10-05T08:15', ctx);
  assert.equal(near.line, 'Lisbon airport (LIS) to H: under 1 km in a straight line', 'no usable area → the hotel name');
});

test('#24: the AI note (stubbed layout reply) joins the line, labelled; a note with digits never shows', () => {
  const name = oneCity().plan.stay.name;
  const { layout } = checkLayout({ area_notes: [{ hotel: name, words: '', transfer: 'The metro or a taxi', story: '' }] }, { plans: [], hotels: [{ name }] });
  const { plan, ctx } = oneCity(layout.transfer_notes);
  assert.equal(transferText(planTransfers(plan, ctx)[0]), 'Lisbon airport (LIS) to Graça: about 6 km in a straight line; most visitors take the metro or a taxi (AI note)');
  const dropped = checkLayout({ area_notes: [{ hotel: name, words: '', transfer: 'aerobus 91, about 20 minutes', story: '' }] }, { plans: [], hotels: [{ name }] });
  assert.deepEqual(dropped.layout.transfer_notes, {});
  assert.deepEqual(dropped.dropped, [`transfer:${name.slice(0, 30)}`]);
  // Even a note that skipped the check (an old stored run) is not shown with digits.
  const raw = oneCity({ [name]: 'bus 744' });
  assert.equal(planTransfers(raw.plan, raw.ctx)[0].ai, '');
});

test('#24: no coordinates (hotel or airport) → no line, in the stay sheet data or day by day', () => {
  const { plan, ctx } = oneCity();
  const noHotel = { ...plan, stay: { ...plan.stay, lat: 'missing', lng: 'missing' } };
  assert.deepEqual(planTransfers(noHotel, ctx), [null]);
  assert.equal(transferLine('ZZZ', plan.stay, '2027-10-05T08:15', ctx), null);
  const days = tripDays(noHotel, ctx);
  assert.ok(!days.flatMap((d) => d.events || []).some((e) => /straight line/.test(e.text)));
  const b = beforeYouGo(noHotel, ctx).find((x) => x.id === 'transfer');
  assert.equal(b.sub, 'Check how you’ll get from the airport to your stay.');
});

test('#24: a local arrival 22:00–05:00 adds the code-built late-night hint (day by day and checklist)', () => {
  assert.deepEqual(['T21:59', 'T22:00', 'T23:40', 'T00:30', 'T05:00', 'T05:01', 'T13:00'].map((t) => lateArrival(`2027-10-05${t}`)), [false, true, true, true, true, false, false]);
  const { plan, ctx } = oneCity();
  const late = withArrival(plan, '2027-10-05T23:40');
  const day = tripDays(late, ctx).find((d) => d.kind === 'day' && d.events.some((e) => /^Arrive in/.test(e.text)));
  assert.deepEqual(day.events.map((e) => e.text).slice(0, 3), ['Arrive in Lisbon (LIS)', 'Lisbon airport (LIS) to Graça: about 6 km in a straight line', LATE_ARRIVAL_TEXT]);
  assert.equal(LATE_ARRIVAL_TEXT, 'Arriving late: check the late-night options before you fly.');
  assert.ok(beforeYouGo(late, ctx).some((x) => x.id === 'late'));
  assert.ok(!beforeYouGo(plan, ctx).some((x) => x.id === 'late'), '8:15 am is not late');
  assert.ok(!tripDays(plan, ctx).flatMap((d) => d.events || []).some((e) => e.text === LATE_ARRIVAL_TEXT));
});

test('#24: 2 cities: the first landing and the hop between cities each get their line', () => {
  const { plan, ctx } = twoCity();
  const [a, b] = planTransfers(plan, ctx);
  assert.match(a.line, /^Lisbon airport \(LIS\) to .+: (about \d+ km|under 1 km) in a straight line$/);
  assert.match(b.line, /^Porto airport \(OPO\) to .+: (about \d+ km|under 1 km) in a straight line$/);
  const texts = multiTripDays(plan, ctx).flatMap((d) => d.events || []).map((e) => e.text);
  assert.ok(texts.includes(transferText(a)) && texts.includes(transferText(b)));
});

// ---- #28 ----------------------------------------------------------------------------------------

test('#28: the checklist: passport, entry rules linked to an official source, transfer, insurance; "check", never "you need"', () => {
  const { plan, ctx } = oneCity();
  const items = beforeYouGo(plan, ctx);
  assert.deepEqual(items.map((x) => x.id), ['passport', 'entry:PT', 'transfer', 'flight', 'insurance']);
  assert.equal(items[0].text, 'Passport valid 6 months past your return?');
  assert.equal(items[0].sub, 'Check your country’s rules.');
  assert.deepEqual(items[1].link, { url: ENTRY_SOURCES.PT.url, text: ENTRY_SOURCES.PT.by });
  const all = JSON.stringify(items);
  assert.doesNotMatch(all, /you need|you must|required|no visa|visa-free|visa free/i);
  assert.ok(items.every((x) => /\bcheck\b/i.test(x.sub)));
  // Every destination country in fixtures/places.json has an official https link.
  const countries = new Set(Object.values(places.cities).map((c) => c.country));
  for (const cc of countries) assert.match(ENTRY_SOURCES[cc] && ENTRY_SOURCES[cc].url, /^https:\/\//, cc);
});

test('#28: tailored from structured fields: children (the brief\'s travelers), a short flight, a trip at home', () => {
  const { plan, ctx } = oneCity();
  const kids = beforeYouGo(plan, { ...ctx, brief: { ...ctx.brief, travelers: { ...ctx.brief.travelers, children: [{ age: 7 }] } } });
  assert.match(kids[0].text, /children’s too/);
  assert.match(kids.find((x) => x.id === 'insurance').sub, /whole family/);
  const short = { ...plan, flight: { ...plan.flight, directions: plan.flight.directions.map((d) => ({ ...d, journey_min: 300 })) } };
  assert.ok(!beforeYouGo(short, ctx).some((x) => x.id === 'flight'), 'no long flight under 8 h');
  const home = beforeYouGo(plan, { ...ctx, brief: { ...ctx.brief, destination: { ...ctx.brief.destination, value: 'boston' } } });
  assert.deepEqual(home.map((x) => x.id).slice(0, 2), ['passport', 'transfer'], 'a trip at home: no entry line');
  assert.equal(home[0].text, 'ID for the flight?');
});

test('#28: 2 cities in one country: one entry line', () => {
  const { plan, ctx } = twoCity();
  assert.deepEqual(beforeYouGo(plan, ctx).filter((x) => x.id.startsWith('entry:')).map((x) => x.id), ['entry:PT']);
});

test('#28 (page): the card sits under Day by day on both plan pages, can be hidden (remembered, storage in try/catch), prints with Day by day', () => {
  // Kamal round 11: Before you go sits at the bottom of both plan pages.
  // PLAN-1: each part drawn on its own (planPart / planTry), in the same place.
  assert.match(app, /planParts\[id\]\)\.join\('\\n\\n        '\)\}\n        \$\{byg \? planPart\('before-you-go', \(\) => beforeGoHtml\(byg\)\) : ''\}\n      <\/div>/);
  assert.match(app, /<\/details>`\)\}\n        \$\{byg \? planPart\('multi:before-you-go', \(\) => beforeGoHtml\(byg\)\) : ''\}\n      <\/div>/);
  assert.equal((app.match(/wireBeforeGo\(byg\)/g) || []).length, 3); // + renderTripPlan, the trip model's one presenter (P3, behind its flag; P4 removes the other two)
  assert.match(app, /try \{ return localStorage\.getItem\(BYG_KEY\) === '1'; \} catch \{ return false; \}/);
  assert.match(app, /try \{ if \(hide\) localStorage\.setItem\(BYG_KEY, '1'\); else localStorage\.removeItem\(BYG_KEY\); \} catch/);
  assert.match(app, /data-byg="hide"/);
  assert.match(app, /data-byg="show"/);
  assert.match(app, /target="_blank" rel="noopener">\$\{esc\(x\.link\.text\)\}/);
  // #24 on the stay sheets (1 city and each 2-city stay).
  assert.match(app, /\$\{planPart\('transfer', \(\) => transferHtml\(planTransfers\(plan, \{ \.\.\.c, places: DATA\.places \}\)\[0\]\)\)\}/);
  assert.match(app, /\$\{transferHtml\(xfers\[i\]\)\}/);
  const block = css.slice(css.indexOf('/* ===== Roadmap #24 (airport to hotel) and #28'));
  assert.ok(block.length > 100);
  assert.doesNotMatch(block, /#[0-9a-f]{3,6}\b|rgb\(/i);
  assert.match(block, /@media print\{\.byg\{break-inside:avoid[^}]*\}\.byg \.sect-h \.acts,\.byg\.bygh\{display:none!important\}/);
});

test('#28: the prototype builds with the card and the official links', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'itinera-byg-')), 'p.html');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], { env: { ...process.env, ITINERA_BUILD_OUT: out }, stdio: 'pipe' });
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /Before you go/);
  for (const s of Object.values(ENTRY_SOURCES)) assert.ok(html.includes(s.url), s.url);
});

test('live rev 00079: a street address is never the transfer place; the hotel name is used instead', async () => {
  const { transferLine } = await import('../src/curation/handoff.js');
  const ctx = { airports: { LIS: { city: 'Lisbon', lat: 38.7742, lng: -9.1342 } } };
  const s = { name: 'VIP Executive Eden Aparthotel', area: 'Praça dos Restauradores, 24', lat: 38.7155, lng: -9.1424 };
  const t = transferLine('LIS', s, '2027-04-08T14:10', ctx);
  assert.match(t.line, /^Lisbon airport \(LIS\) to VIP Executive Eden Aparthotel: about 7 km in a straight line$/);
});
