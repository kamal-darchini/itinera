// Decision #71 (Kamal round 6): hotel photo and description, grouped hotel facts, the layover under
// its airport, no Journey section, cabin chip and upgrade wording. Recorded responses and stubs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { normalizeStay, plainText } from '../../src/curation/normalize.js';
import { stayExtras, shortDescription, stayFacts } from '../../src/curation/present.js';
import { parseTrip } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const WIN = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };

async function liveStays() {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([
    { match: (u: string) => u.includes('/data/hotels?latitude='), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ]);
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const stays = await liteapiStays('k', null, true).search(brief, WIN, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 }, onStats: () => {} });
  return { stays, brief, calls: f.calls };
}

test('#71: LiteAPI main_photo, thumbnail and hotelDescription reach the stay (no extra call); the description is plain text', async () => {
  const { stays, brief, calls } = await liveStays();
  assert.equal(calls.length, 3, 'the same 3 calls as before: hotels, types, rates');
  const raw = recorded('real-liteapi-hotels.json').data;
  for (const s of stays) {
    const h = raw.find((x: any) => x.id === s.hotel_id);
    assert.deepEqual(s.photo, { main: h.main_photo, thumb: h.thumbnail, credit: 'LiteAPI' });
    const n: any = normalizeStay(s, brief, WIN);
    assert.match(n.photo.main, /^https:\/\//);
    assert.doesNotMatch(n.description, /[<>]/, 'no tags left');
    const x = stayExtras(n);
    assert.deepEqual([x.photo.credit, x.photo.sample, x.dates!.in, x.dates!.out], ['LiteAPI', false, 'Thu Feb 25', 'Sat Feb 27']);
  }
});

test('#71: plainText drops every tag and script, decodes entities; photo URLs must be https', () => {
  assert.equal(plainText('<p><strong>Luxurious</strong> stay &amp; spa</p><p>Near&nbsp;Chiado&#39;s squares<br>2 min walk</p><script>alert(1)</script>'), "Luxurious stay & spa\nNear Chiado's squares\n2 min walk");
  assert.equal(plainText('&lt;img src=x onerror=alert(1)&gt;'), '<img src=x onerror=alert(1)>', 'decoded to text; the page escapes it again');
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const base = { id: 's', name: 'X', price: { nightly: 100 }, review: {}, room: {}, cancellation: {} };
  for (const bad of ['http://a.example/x.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'https://a.example/x.jpg" onerror="x']) {
    assert.equal((normalizeStay({ ...base, photo: { main: bad } }, brief, WIN) as any).photo.main, 'missing', bad);
  }
  assert.equal((normalizeStay({ ...base, photo: { main: 'https://static.cupid.travel/hotels/1.jpg' } }, brief, WIN) as any).photo.thumb, 'https://static.cupid.travel/hotels/1.jpg', 'thumb falls back to the main photo');
  const long = 'word '.repeat(300).trim();
  const d = shortDescription(long, 600);
  assert.ok(d.more && d.short.length <= 601 && d.short.endsWith('…'));
  assert.deepEqual(shortDescription('Short.', 600), { short: 'Short.', more: false });
});

test('#71: the pop-up is a modal dialog with the photo, "From the hotel", Read more and the credit; images lazy, sized, with alt text', () => {
  assert.match(app, /const dlg = document\.createElement\('dialog'\)/);
  assert.match(app, /dlg\.showModal\(\)/);
  assert.match(app, /setAttribute\('aria-labelledby', 'pdTitle'\)/);
  assert.match(app, /aria-label="From the hotel"><p class="small ash">From the hotel<\/p>/);
  assert.match(app, /Read more/);
  assert.match(app, /`Photo: \$\{row\.photo\.credit/);
  assert.match(app, /if \(opener && opener\.isConnected\) opener\.focus\(\)/);
  assert.match(app, /alt="\$\{esc\(row\.name\)\}" loading="lazy" decoding="async" width=/);
  assert.match(app, /Photos and details<\/button>/);
  assert.match(app, /\$\{thumbHtml\(row\)\}/, 'other options show the thumbnail');
  assert.match(css, /\.pimg\{display:block;width:100%;height:auto;aspect-ratio:3 \/ 2/);
  assert.match(css, /\.pholder\{background:linear-gradient/, 'sample stays get a CSS placeholder, no external image');
});

test('#71: hotel facts in five groups, 2 columns at phone width; the layover sits in its airport node; no Journey; cabin chip always', () => {
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const n: any = normalizeStay({ id: 's', name: 'X', type: 'Hotel', stars: 4, source: 'StaySite', price: { nightly: 100 }, review: { score: 9, scale: 10, count: 10 }, room: { type: 'Double' }, cancellation: { free: true }, check_in: '15:00', check_out: '11:00' }, brief, WIN);
  const row: any = { ...stayExtras(n), class_cell: { main: '4★', sub: '' }, reviews: { main: '9 / 10', sub: '10 reviews' }, area: 'Chiado', to_anchor: { main: '5 min walk', sub: 'our estimate' }, room: { main: 'Double', sub: 'private bathroom' }, cancellation: 'Free cancellation', total: { main: '$200', sub: '$100 a night' }, source: { main: 'Seen' } };
  const g = stayFacts(row, 'To Chiado', '2 nights, incl. taxes');
  assert.deepEqual(g.map((x: any) => x.group), ['Ratings', 'Location', 'Room', 'Cancellation', 'Price']);
  assert.deepEqual(g[2].items.slice(1).map((x: any) => [x.label, x.main, x.sub]), [['Check-in', 'Thu Feb 25', 'from 3:00 pm'], ['Check-out', 'Sat Feb 27', 'by 11:00 am']]);
  assert.match(css, /\.sfacts\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(css, /@media \(max-width:640px\)\{\.sfacts\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(app, /if \(prev && prev\.kind === 'node'\) prev\.lay = x;/);
  assert.match(app, /<span class="tlay/);
  assert.doesNotMatch(app, /<h4>Journey<\/h4>/);
  assert.match(app, /chips\.push\(\{ id: 'cabin', text: cabinLabel, mark: b\.cabin\.mark \}\);/);
  // The upgrade wording lives in the reading's description (#58), not in code rules.
  assert.match(fs.readFileSync(path.join(ROOT, 'lib/intake/schema.ts'), 'utf8'), /upgrade: "true" when[^']*"luxury", "premium", "comfortable flight", "business if worth it"/);
});
