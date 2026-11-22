// Loop 1, server side: the Claude intake reads hotel class and unchecked
// wishes (R16–R17, AC35–AC36), LiteAPI `stars` become the stay class (R21,
// AC45a), and the brief the browser sends back is validated (lib/validate.ts).
// No network: the model reading and LiteAPI responses are recorded fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip, applyReading } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { validateBrief, BadBrief } from '../../lib/validate.ts';
import { normalizeStay } from '../../src/curation/normalize.js';
import { classText } from '../../src/curation/present.js';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const T1 = 'From Seattle, a week in Lisbon in late february with my wife. Around $4k all in. Hatel should be luxury and very walkable.';

/** The recorded model reply, with some fields of its reading replaced. */
function reply(change: (r: any) => void) {
  return { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const reading = JSON.parse(b.content[1].text);
    change(reading);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(reading) }] } };
  } };
}

async function read(text: string, change: (r: any) => void) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  return readTrip(text, TODAY, { settings, budget, fetch: fakeFetch([reply(change)]).fn as any, places: data.places });
}

test('AC35 (Claude intake): the schema asks for hotel class and unchecked wishes; the prompt gives the R16 rules', () => {
  const req = buildRequest('x', TODAY, data.places, liveSettings());
  const schema = req.output_config.format.schema;
  assert.ok(schema.required.includes('hotel_class') && schema.required.includes('unchecked_wishes'));
  assert.deepEqual(schema.properties.hotel_class.required, ['min_stars', 'budget', 'mark', 'said']); // P0 (rev 00024): soft is now a mark value, not a field
  assert.equal(schema.properties.hotel_class.additionalProperties, false);
  assert.match(req.system[0].text, /"luxury".*min_stars 4.*"inferred"/);
  assert.match(req.system[0].text, /Hatel/);
});

test('AC35a (Claude intake): a "luxury" reading → Hotel class 4★ or more, inferred; a 5★ reading → read; a budget reading → budget stay', async () => {
  const lux = await read(T1, (r) => { r.hotel_class = { min_stars: 4, budget: false, mark: 'inferred' }; r.unchecked_wishes = []; r.other_places = []; });
  assert.equal(lux.source, 'claude');
  assert.deepEqual(lux.brief.toggles.hotel_class, { on: true, mark: 'inferred', min_stars: 4, budget: false });
  const five = await read(T1, (r) => { r.hotel_class = { min_stars: 5, budget: false, mark: 'read' }; r.unchecked_wishes = []; r.other_places = []; });
  assert.deepEqual(five.brief.toggles.hotel_class, { on: true, mark: 'read', min_stars: 5, budget: false });
  const cheap = await read(T1, (r) => { r.hotel_class = { min_stars: null, budget: true, mark: 'read' }; r.unchecked_wishes = []; r.other_places = []; });
  assert.deepEqual([cheap.brief.toggles.hotel_class.on, cheap.brief.toggles.hotel_class.budget, cheap.brief.toggles.hotel_class.mark], [false, true, 'read']);
});

test('AC35/AC36 (Claude intake): an invalid hotel class falls back to keywords; a reading without the new fields keeps the keyword parser\'s', async () => {
  const bad = await read(T1, (r) => { r.hotel_class = { min_stars: 7, budget: false, mark: 'read' }; });
  assert.equal(bad.source, 'keywords');
  assert.equal(bad.note, 'Read by keywords (our AI reader was unavailable).'); // P0: no internal reason on the page
  assert.match(bad.reason!, /^validation: /);
  // Older recordings (no hotel_class / unchecked_wishes): the keyword reading of the same text stands.
  const old = await read(T1, (r) => { delete r.hotel_class; delete r.unchecked_wishes; r.other_places = []; });
  assert.equal(old.source, 'claude');
  assert.deepEqual(old.brief.toggles.hotel_class, { on: true, mark: 'inferred', min_stars: 4, budget: false, said: 'luxury' });
});

test('AC36 (Claude intake): unchecked wishes are kept as written, trimmed and capped; they change no toggle', async () => {
  const r = await read('Lisbon from Seattle, boutique hotel, quiet room', (x) => {
    x.other_places = [];
    x.hotel_class = { min_stars: null, budget: false, mark: 'default' };
    x.unchecked_wishes = [' boutique ', 'quiet', 42, ''];
  });
  assert.deepEqual(r.brief.wishes, ['boutique', 'quiet']);
  assert.equal(r.brief.toggles.hotel_class.on, false);
  assert.throws(() => applyReading(parseTrip('x', data.places, TODAY), { ...JSON.parse(recorded('anthropic-intake.json').content[1].text), unchecked_wishes: 'boutique' }, data.places, TODAY));
});

test('AC45a: the real LiteAPI /data/hotels recording maps to classes 4, 5, 4; listed classes read "4★ (as listed on LiteAPI)"', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const routes = [
    { match: (u: string) => u.includes('/data/hotels?latitude='), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ];
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const win = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };
  const stays = await liteapiStays('k', null, true).search(brief, win, { budget, fetch: fakeFetch(routes).fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 } });
  const byHotel = new Map<string, number>();
  for (const s of stays) if (!byHotel.has(s.name)) byHotel.set(s.name, s.stars);
  const order = recorded('real-liteapi-hotels.json').data.map((h: any) => h.name);
  assert.deepEqual(order.map((n: string) => byHotel.get(n)), [4, 5, 4]);
  const n = normalizeStay(stays[0], brief, win);
  assert.equal(classText(n), `${n.stars}★ (as listed on LiteAPI)`);
  // stars 0 → not listed (never estimated).
  const zero = normalizeStay({ ...stays[0], stars: 0 }, brief, win);
  assert.equal(classText(zero), 'Class not listed');
});

test('validateBrief: hotel class and wishes from the browser are checked; an old page without them gets the defaults', () => {
  const base = setBriefField(parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, luxury, boutique', data.places, TODAY), 'toggle:hotel_class', { on: true, min_stars: 5 }, data.places);
  const ok = validateBrief(base, data.places, TODAY);
  assert.deepEqual([ok.toggles.hotel_class.on, ok.toggles.hotel_class.min_stars, ok.wishes], [true, 5, ['boutique']]);

  const old = structuredClone(base);
  delete old.toggles.hotel_class;
  delete old.wishes;
  const fixed = validateBrief(old, data.places, TODAY);
  assert.deepEqual([fixed.toggles.hotel_class.on, fixed.wishes], [false, []]);

  for (const bad of [{ on: true, mark: 'set', min_stars: 9, budget: false }, { on: true, mark: 'set', min_stars: 4, budget: true }, { on: 'yes', mark: 'set', min_stars: 4, budget: false }]) {
    const b = structuredClone(base);
    b.toggles.hotel_class = bad;
    assert.throws(() => validateBrief(b, data.places, TODAY), BadBrief, JSON.stringify(bad));
  }
  const junk = structuredClone(base);
  junk.wishes = ['x'.repeat(200), { evil: true }, 'quiet'];
  assert.deepEqual(validateBrief(junk, data.places, TODAY).wishes.map((w: string) => w.length), [60, 5]);
});
