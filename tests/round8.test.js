// Round 8 (decision #73) and roadmap #9: the hotel map snapshot, the area line,
// and the plan badges from in_plans.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minimap, worldPx, MAP_W, MAP_H } from '../src/curation/minimap.js';
import { checkLayout } from '../src/curation/layout.js';
import { districtOf, hotelCard } from '../src/curation/mix.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');

const HOTEL = { lat: 38.7107, lng: -9.1421 }; // Chiado-ish
const CHIADO = { name: 'Chiado', lat: 38.7105, lng: -9.1426 };

test('#73 map: the hotel pin and the anchor dot both sit inside the box, and the tiles cover it', () => {
  const mm = minimap(HOTEL, CHIADO);
  assert.ok(mm.zoom >= 13 && mm.zoom <= 16);
  for (const p of [mm.pin, mm.anchor]) assert.ok(p.x >= 0 && p.x <= MAP_W && p.y >= 0 && p.y <= MAP_H, JSON.stringify(p));
  assert.equal(mm.anchor.name, 'Chiado');
  assert.ok(mm.tiles.length >= 1 && mm.tiles.length <= 4);
  assert.ok(mm.tiles.every((t) => /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(t.url)));
  // Every box pixel is under a tile.
  const covers = (x, y) => mm.tiles.some((t) => x >= t.left && x < t.left + 256 && y >= t.top && y < t.top + 256);
  for (const [x, y] of [[0, 0], [MAP_W - 1, 0], [0, MAP_H - 1], [MAP_W - 1, MAP_H - 1]]) assert.ok(covers(x, y), `${x},${y}`);
});

test('#73 map: a far anchor is left out (the hotel alone at zoom 15); no coordinates → no map', () => {
  const far = minimap(HOTEL, { name: 'Sintra', lat: 38.8, lng: -9.39 });
  assert.equal(far.zoom, 15);
  assert.equal(far.anchor, null);
  assert.deepEqual(far.pin, { x: MAP_W / 2, y: MAP_H / 2 });
  assert.equal(minimap({ lat: null, lng: null }, CHIADO), null);
  assert.equal(minimap(HOTEL, null).anchor, null);
});

test('#73 map: Web Mercator matches a known tile (Lisbon, zoom 15)', () => {
  const p = worldPx(38.7107, -9.1421, 15);
  assert.equal(Math.floor(p.x / 256), 15551);
  assert.equal(Math.floor(p.y / 256), 12557);
});

test('#73 map: shown on the hotel card and in the pop-up, links to Google Maps, credits OpenStreetMap, calm greys in both themes', () => {
  assert.match(app, /\$\{mapSnapHtml\(card, 'card'(, deferMap)?\)\}/); // #75: shelf cards defer their tiles
  assert.match(app, /mapSnapHtml\(row, 'dialog'\)/);
  assert.match(app, /<small class="mattr">© OpenStreetMap contributors<\/small>/);
  assert.match(app, /class="msnap msnap-\$\{size\}" href="\$\{esc\(card\.maps\)\}" target="_blank" rel="noopener" aria-label=/);
  assert.match(css, /\.mtile\{[^}]*filter:grayscale\(1\)/);
  assert.match(css, /:root\[data-theme="dark"\] \.mtile\{filter:invert\(1\)/);
});

test('#9 area notes: only for hotels in the summary; numbers, long lines and duplicates are dropped', () => {
  const summary = { plans: [{ key: 'cheapest' }], hotels: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] };
  const { layout, dropped } = checkLayout({
    area_notes: [
      { hotel: 'A', words: 'quiet, hilly, viewpoints.' },
      { hotel: 'B', words: '5 min from the river' },
      { hotel: 'C', words: 'x'.repeat(80) },
      { hotel: 'A', words: 'again' },
      { hotel: 'Z', words: 'not a hotel we showed' },
    ],
  }, summary);
  assert.deepEqual(layout.area_notes, { A: 'Quiet, hilly, viewpoints' });
  assert.ok(dropped.includes('area:B') && dropped.includes('area:C'));
});

test('#9 area line: the district only when it reads as a place (no street numbers); the card carries the AI note', () => {
  assert.equal(districtOf({ area: 'Chiado' }), 'Chiado');
  assert.equal(districtOf({ area: 'Rua Garrett 12' }), '');
  assert.equal(districtOf({ area: 'Address not listed' }), '');
  const card = hotelCard({ id: 's1', name: 'A', area: 'Graça', lat: 38.71, lng: -9.13, minutes_to_anchor: 14, cancellation: { free: false } }, 'Chiado', 'Lisbon', { A: 'Quiet, hilly, viewpoints' });
  assert.equal(card.district, 'Graça');
  assert.equal(card.area_note, 'Quiet, hilly, viewpoints');
  assert.equal(card.lat, 38.71);
  // Backlog 5: the AI note stays only when it agrees with the card's trade-off line (fits).
  assert.match(app, /\$\{fits\(card\.area_note\) \? `<span class="hline hnote">\$\{esc\(card\.area_note\)\} <span class="ash">· AI summary<\/span><\/span>` : ''\}/);
});

test('badges come from in_plans: each card names the suggested plans it is in', () => {
  assert.match(app, /function inPlansLabels\(sugs, part, id, i\)/);
  assert.match(app, /inPlansLabels\(m\.suggestions, 's', s\.id\)/);
  assert.doesNotMatch(app, /'<span class="rec">Recommended<\/span>'/);
});

test('phones: hotel cards are compact (square photo beside the facts)', () => {
  assert.match(css, /\.hcard \.hsel\{display:grid;grid-template-columns:96px minmax\(0,1fr\)/);
});

test('round 9: flight cards show each layover with its wait, and the journey is marked total', async () => {
  const { layoverText } = await import('../src/curation/mix.js');
  assert.equal(layoverText([{ airport: 'JFK', minutes: 130 }]), 'JFK · 2 h 10 m layover');
  assert.equal(layoverText([{ airport: 'JFK', minutes: 65 }, { airport: 'LHR', minutes: 180 }]), 'JFK (1 h 05 m), LHR (3 h 00 m)');
  assert.equal(layoverText([{ airport: 'JFK' }]), 'JFK');
  // Kamal round 11: the card draws each direction as a route line (journey above, stops with waits).
  assert.match(app, /<span class="fvls">\$\{card\.dirs\.map\(\(d\) => flightLineHtml\(d\)\)\.join\(''\)\}<\/span>/);
});

test('round 9 live: a hotel reached by transit says transit in its reason too; a hotel with no photo says so', async () => {
  const { hotelPicks } = await import('../src/curation/rank.js');
  const brief = { prefs: {}, toggles: {}, travelers: { adults: 1, children: [] }, budget: {}, anchor: { value: 'Chiado' } };
  const mk = (id, total, extra) => ({ id, name: id, total, nights: 2, stars: 3, review: { score10: 8, count: 500 }, failures: [], cancellation: { free: false }, ...extra });
  const out = hotelPicks([mk('near', 200, { minutes_to_anchor: 6, anchor_mode: 'walk' }), mk('far', 100, { minutes_to_anchor: 23, anchor_mode: 'transit' })], brief);
  const far = out.picks.find((p) => p.offer.id === 'far');
  assert.ok(far, JSON.stringify(out.picks.map((p) => p.offer.id)));
  // Audit 2: the card's distance line says "23 min by transit"; the reason never repeats it (or calls it a walk).
  assert.doesNotMatch(far.reason, /min walk|min by transit/);
  assert.match(css, /\.hcard \.pholder::after\{content:"No photo from the hotel"/);
});

test('Kamal: "See all" counts hotels, not room rates (one row per hotel: cheapest passing rate; the selected rate kept)', async () => {
  const { onePerHotel } = await import('../src/curation/rank.js');
  const r = (id, hotel_id, total, failures = []) => ({ id, hotel_id, source: 'liteapi', total, failures });
  const stays = [r('a1', 'A', 300), r('a2', 'A', 250, ['S2']), r('a3', 'A', 280), r('b1', 'B', 100), r('c1', 'missing', 90), r('c2', 'missing', 95)];
  assert.deepEqual(onePerHotel(stays).map((s) => s.id).sort(), ['a3', 'b1', 'c1', 'c2']);
  assert.deepEqual(onePerHotel(stays, stays[0]).map((s) => s.id).sort(), ['a1', 'b1', 'c1', 'c2']);
  assert.match(app, /const all = onePerHotel\(allOffers, /);
});
