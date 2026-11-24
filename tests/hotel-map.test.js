// The map-first hotel step (Designer option inside decisions #73 and #80): a Grid · Map toggle,
// a compact list beside one calm grey OpenStreetMap map with price pins and the walk anchor.
// Fixtures and plain code only: no key, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hotelMap, pinLayout, fitZoom, worldPx, pinWidth, anchorBox, HOTEL_MAP, PIN_H } from '../src/curation/minimap.js';
import { mixTestHtml } from '../src/ui/app.js';
import { cleanPlace, readPlace, writePlace } from '../src/ui/place.js';
import { config, places, airports, offers, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const mapSrc = fs.readFileSync(path.join(ROOT, 'src/curation/minimap.js'), 'utf8');

const CHIADO = { name: 'Chiado', lat: 38.7105, lng: -9.1426 };
const H = (id, lat, lng, total) => ({ id, lat, lng, total, label: `$${total}` });
const LISBON = [H('a', 38.7107, -9.1421, 542), H('b', 38.7139, -9.1394, 480), H('c', 38.7071, -9.1365, 610), H('d', 38.7172, -9.1450, 390)];

test('map: the zoom is the closest that fits every hotel and the anchor, and each pin sits in its fit box', () => {
  for (const size of ['desk', 'phone']) {
    const box = HOTEL_MAP[size];
    const mm = hotelMap(LISBON, CHIADO, size);
    assert.equal(mm.zoom, fitZoom([...LISBON, CHIADO], box.fitW, box.fitH));
    assert.ok(mm.zoom >= 13 && mm.zoom <= 17, `${size} zoom ${mm.zoom}`);
    // One zoom closer would not fit.
    if (mm.zoom < 17) {
      const px = [...LISBON, CHIADO].map((p) => worldPx(p.lat, p.lng, mm.zoom + 1));
      const spanX = Math.max(...px.map((p) => p.x)) - Math.min(...px.map((p) => p.x));
      const spanY = Math.max(...px.map((p) => p.y)) - Math.min(...px.map((p) => p.y));
      assert.ok(spanX > box.fitW - 96 || spanY > box.fitH - 2 * PIN_H, `${size}: zoom ${mm.zoom + 1} would also fit`);
    }
    const x0 = (box.w - box.fitW) / 2;
    const y0 = (box.h - box.fitH) / 2;
    for (const it of mm.items) assert.ok(it.x >= x0 && it.x <= x0 + box.fitW && it.y >= y0 && it.y <= y0 + box.fitH, `${size} ${JSON.stringify(it)}`);
    assert.equal(mm.anchor.name, 'Chiado');
    // The tiles cover the whole rendered mosaic, from the same keyless OSM host.
    assert.ok(mm.tiles.every((t) => /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(t.url)));
    const covers = (x, y) => mm.tiles.some((t) => x >= t.left && x < t.left + 256 && y >= t.top && y < t.top + 256);
    for (const [x, y] of [[0, 0], [box.w - 1, 0], [0, box.h - 1], [box.w - 1, box.h - 1]]) assert.ok(covers(x, y), `${size} ${x},${y}`);
    assert.ok(mm.tiles.length <= 20, `${mm.tiles.length} tiles`);
  }
  // Hotels spread across town zoom out; one hotel alone sits at the closest zoom.
  const spread = [...LISBON, H('far', 38.76, -9.10, 300)];
  assert.ok(hotelMap(spread, CHIADO, 'desk').zoom < hotelMap(LISBON, CHIADO, 'desk').zoom);
  assert.equal(hotelMap([LISBON[0]], null, 'desk').zoom, 17);
  // An anchor too far to read on the same map is left out; no coordinates → no map.
  assert.equal(hotelMap(LISBON, { name: 'Porto', lat: 41.15, lng: -8.61 }, 'desk').anchor, null);
  assert.equal(hotelMap([{ id: 'x', lat: null, lng: null, label: '$1', total: 1 }], CHIADO, 'desk'), null);
});

const overlaps = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < PIN_H;

test('map pins: two that collide move apart (a dot keeps the true spot) or merge into "2 hotels · from $X"; none overlap', () => {
  // Two pins on the same spot, room around them: the second moves one pin-height away.
  const two = pinLayout([{ id: 'a', x: 200, y: 200, label: '$542', total: 542 }, { id: 'b', x: 204, y: 202, label: '$480', total: 480 }], 'a', { x0: 0, y0: 0, x1: 400, y1: 400 });
  assert.equal(two.length, 2);
  assert.deepEqual(two[0].members.map((m) => m.id), ['a']);
  assert.equal(two[0].at, null, 'the chosen pin stays on its spot');
  assert.deepEqual(two[1].at, { x: 204, y: 202 });
  assert.ok(!overlaps(two[0], two[1]));
  // No room to move (a tight box): they merge, the lowest price named.
  const tight = pinLayout([{ id: 'a', x: 30, y: 12, label: '$542', total: 542 }, { id: 'b', x: 32, y: 12, label: '$480', total: 480 }], null, { x0: 0, y0: 0, x1: 60, y1: 24 });
  assert.equal(tight.length, 1);
  assert.equal(tight[0].label, '2 hotels · from $480');
  assert.equal(tight[0].w, pinWidth('2 hotels · from $480'));
  // A crowd on one corner: whatever the moves and merges, nothing overlaps and every hotel is shown once.
  const crowd = Array.from({ length: 9 }, (_, i) => ({ id: `h${i}`, x: 100 + (i % 3) * 6, y: 100 + Math.floor(i / 3) * 5, label: `$${400 + i * 10}`, total: 400 + i * 10 }));
  const laid = pinLayout(crowd, 'h4', { x0: 0, y0: 0, x1: 520, y1: 520 });
  for (let i = 0; i < laid.length; i++) for (let j = i + 1; j < laid.length; j++) assert.ok(!overlaps(laid[i], laid[j]), `${laid[i].label} / ${laid[j].label}`);
  assert.deepEqual(laid.flatMap((it) => it.members.map((m) => m.id)).sort(), crowd.map((p) => p.id).sort());
  assert.ok(laid.some((it) => it.members.length > 1), 'a crowd merges');
  for (const it of laid.filter((x) => x.members.length > 1)) assert.match(it.label, new RegExp(`^${it.members.length} hotels · from \\$\\d+$`));
  // A pin on the anchor's dot and name moves off it (the dot keeps the hotel's spot); the anchor never merges.
  const chiado = anchorBox({ x: 200, y: 200, name: 'Chiado' });
  const off = pinLayout([{ id: 'a', x: 210, y: 201, label: '$1,134', total: 1134 }], null, { x0: 0, y0: 0, x1: 400, y1: 400 }, [chiado]);
  assert.equal(off.length, 1);
  assert.ok(!overlaps(off[0], chiado));
  assert.deepEqual(off[0].at, { x: 210, y: 201 });
  // An unpriced pair still reads.
  assert.equal(pinLayout([{ id: 'a', x: 5, y: 5, label: '—', total: NaN }, { id: 'b', x: 5, y: 5, label: '—', total: NaN }], null, { x0: 0, y0: 0, x1: 10, y1: 10 })[0].label, '2 hotels');
  assert.doesNotMatch(mapSrc, /fetch\(|apikey|api_key|key=/i, 'no key, no call');
});

/** The Lisbon sample on the hotel step, in map view unless view is given. */
function lisbon(view = 'map', setup = () => {}) {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const data = { config, places, airports, offers };
  return mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; if (view) s.views = { mixh: view }; setup(s); });
}

test('map view: the toggle, the compact list (a radiogroup, 96 px rows), then the map with labelled price pins, the anchor and the credit', () => {
  const grid = lisbon(null);
  assert.match(grid, /<div class="seg hmseg" role="group" aria-label="Show hotels as"><button type="button" data-hview="mixh\|grid" aria-pressed="true">Grid<\/button><button type="button" data-hview="mixh\|map" aria-pressed="false">Map<\/button><\/div>/);
  assert.match(grid, /class="mgrid mhotels"/);
  assert.doesNotMatch(grid, /class="hmv"/, 'grid is the default');
  const h = lisbon();
  assert.match(h, /data-hview="mixh\|map" aria-pressed="true"/);
  assert.doesNotMatch(h, /class="mgrid mhotels"/, 'the map view stands in for the grid');
  const list = h.indexOf('class="hmlist"');
  const map = h.indexOf('class="hmap"');
  assert.ok(list > 0 && map > list, 'the list comes first, so the pins follow it in the tab order');
  assert.match(h, /<div class="hmlist" role="radiogroup" aria-labelledby="mixh_cat_rec">/);
  const rows = [...h.matchAll(/data-hmrow="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(rows.length >= 2, `${rows.length} rows`);
  // Exactly one hotel chosen, its radio in the list; its pin terra (.on) in each box.
  assert.equal((h.match(/class="mradio" type="radio" name="mixh" value="[^"]+" checked/g) || []).length, 1);
  const pins = [...h.matchAll(/<button type="button" class="hmpin( on)?" data-hmpin="mixh\|([^"]+)" aria-label="([^"]+)"><span class="num">([^<]+)<\/span><\/button>/g)];
  assert.ok(pins.length >= 2, `${pins.length} pins`);
  for (const p of pins) {
    assert.ok(rows.includes(p[2]));
    assert.match(p[4], /^\$[\d,]+$/);
    assert.match(p[3], new RegExp(`^[^,]+, \\${p[4].replace(/,/g, ',')}(, (\\d+ min walk|[^,]+))?(, chosen)?$`));
  }
  assert.ok(pins.some((p) => p[1] === ' on' && /, chosen$/.test(p[3])));
  assert.ok(pins.every((p) => (p[1] === ' on') === /, chosen$/.test(p[3])));
  assert.ok(pins.some((p) => /, \d+ min walk(, chosen)?$/.test(p[3])), 'a pin reads "Hotel, $542, 6 min walk"');
  // Both boxes (≥ 1024 beside the list; narrower above it), the Chiado dot, the credit, a separate Google Maps link.
  assert.match(h, /class="hmbox hmbox-desk"/);
  assert.match(h, /class="hmbox hmbox-phone"/);
  assert.match(h, /<span class="manl"[^>]*>Chiado<\/span>/);
  assert.equal((h.match(/<small class="mattr">© OpenStreetMap contributors<\/small>/g) || []).length >= 2, true);
  assert.match(h, /<p class="hmfoot"><a class="ext" href="https:\/\/www\.google\.com\/maps\/[^"]+" target="_blank" rel="noopener">Open [^<]+ in Google Maps<\/a><\/p>/);
  assert.ok([...h.matchAll(/<img class="mtile" [^>]*>/g)].every((m) => /loading="lazy"/.test(m[0])), 'tiles load lazily');
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
  // The "Show 6 more" and "See all" tools stay with the category.
  const cat = lisbon('map', (s) => { s.cats = { mixh: { key: 'walk', shown: 6 } }; });
  assert.doesNotMatch(cat, /undefined|NaN|\[object/);
});

test('map view: a merged group is a button that expands its hotels; a row lifts its pin; a pin chooses and scrolls to its row', () => {
  assert.match(app, /class="hmpin hmgrp\$\{on \? ' on' : ''\}" data-hmgrp="\$\{esc\(gid\)\}" aria-expanded="false" aria-controls="\$\{esc\(gid\)\}"/);
  assert.match(app, /<span class="hmgl" id="\$\{esc\(gid\)\}" hidden>/);
  assert.match(app, /ev\.key !== 'Escape'/);
  assert.match(app, /row\.addEventListener\('focusin', \(\) => lift\(true\)\)/);
  assert.match(app, /row\.addEventListener\('pointerenter', \(\) => lift\(true\)\)/);
  assert.match(app, /row\.scrollIntoView\(\{ behavior: reducedMotion\(\) \? 'auto' : 'smooth', block: 'nearest' \}\)/);
  assert.match(app, /wireHotelMap\(box, st\);/);
});

test('map view CSS: split when the step is 640 px wide, stacked (260 px map above the list) below; grey tiles in both themes; pins on tokens', () => {
  const at = css.indexOf('/* Map-first hotel step');
  assert.ok(at > 0, 'one block');
  const block = css.slice(at);
  assert.equal(css.indexOf('.hmv'), css.indexOf('.hmv', at), 'every rule in the one block at the end');
  assert.match(block, /\.hmbox-desk\{display:none\}/);
  assert.match(block, /\.hmcq\{container-type:inline-size\}/);
  assert.match(block, /@container \(min-width:40rem\)\{[^@]*\.hmv\{display:grid;grid-template-columns:/ /* roadmap #21: 640 px at 100% text, in rem */);
  assert.match(block, /\.hmbox-phone\{[^}]*height:260px/);
  assert.match(block, /\.hmap\{order:-1/);
  assert.match(block, /\.hmrl\{[^}]*min-height:96px/);
  assert.match(block, /\.hmpin\.on\{[^}]*background:var\(--terra\)/);
  assert.match(block, /\.hmg\.lift/);
  // The tiles are .mtile: the same calm greys and dark filter as the snapshot.
  assert.match(app, /<img class="mtile" src="\$\{esc\(t\.url\)\}" alt="" width="256" height="256" loading="lazy"/);
  assert.match(block, /prefers-reduced-motion:reduce/);
});

test('map view: the Grid or Map choice is kept with the place (and cleaned)', () => {
  assert.deepEqual(cleanPlace({ views: { mixh: 'map', mixh1: 'grid', mixf: 'map', mixh2: 'globe', evil: 'map' } }).views, { mixh: 'map', mixh1: 'grid' });
  const mem = new Map();
  const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  assert.ok(writePlace(store, 'run1', { step: 'hotel', views: { mixh: 'map' } }));
  assert.deepEqual(readPlace(store, 'run1').views, { mixh: 'map' });
  assert.match(app, /const place = \{ step: st\.step, views: st\.views \|\| \{\}, /);
  // A kept place restores the map view, as Back or a refresh would.
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const h = mixTestHtml({ config, places, airports, offers }, brief, result, (s, x) => { x.applyView({ step: 'hotel', views: { mixh: 'map' } }); });
  assert.match(h, /class="hmv"/);
});

test('map view: hotels on one spot merge into a group button that lists each hotel as its own labelled button', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  for (const f of result.plans.map((p) => p.flight)) for (const s of result.staysFor(f) || []) { s.lat = 38.7107; s.lng = -9.1421; }
  const h = mixTestHtml({ config, places, airports, offers }, brief, result, (s) => { s.step = 'hotel'; s.views = { mixh: 'map' }; });
  const groups = [...h.matchAll(/<button type="button" class="hmpin hmgrp( on)?" data-hmgrp="(mixh_hm_(desk|phone)_\d+)" aria-expanded="false" aria-controls="\2" aria-label="(\d) hotels · from (\$[\d,]+): ([^"]+)\. Show them\."><span class="num">\4 hotels · from \5<\/span><\/button><span class="hmgl" id="\2" hidden>(.*?)<\/span><\/span>/g)];
  assert.ok(groups.length >= 1, 'a group');
  for (const g of groups) {
    const inner = [...g[7].matchAll(/<button type="button" class="hmgi( on)?" data-hmpin="mixh\|[^"]+" aria-label="([^"]+)"><span class="hmgn">([^<]+)<\/span> <span class="num">(\$[\d,]+)<\/span><\/button>/g)];
    assert.equal(inner.length, Number(g[4]));
    assert.ok(inner.every((b) => b[2].startsWith(`${b[3]}, ${b[4]}`)));
    assert.equal(g[1] === ' on', inner.some((b) => b[1] === ' on'), 'the group is terra when it holds the chosen hotel');
  }
});
