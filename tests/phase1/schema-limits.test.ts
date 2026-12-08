// P0 (2026-11-20): every live intake request failed with HTTP 400 because the
// structured-output schema had 18 union-typed parameters (Anthropic's cap is
// 16). This test walks the schema we send and keeps it inside the limits, and
// checks the sentinel round trip, the error log and the traveler's note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingSchema } from '../../lib/intake/schema.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { readTrip, fromWire, AI_UNAVAILABLE_NOTE } from '../../lib/intake/index.ts';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

/** Count union-typed parameters (anyOf / oneOf / type arrays) and optional properties, anywhere in the schema. */
function limits(schema: any) {
  let unions = 0;
  let optional = 0;
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (Array.isArray(n.anyOf) || Array.isArray(n.oneOf) || Array.isArray(n.type)) unions += 1;
    if (n.properties) {
      const req = new Set(n.required || []);
      optional += Object.keys(n.properties).filter((k) => !req.has(k)).length;
    }
    for (const v of Object.values(n)) walk(v);
  };
  walk(schema);
  return { unions, optional };
}

test('P0: the intake schema stays within Anthropic structured-output limits (≤ 16 unions, ≤ 24 optional properties), with headroom', () => {
  const sent = buildRequest('x', TODAY, data.places, liveSettings()).output_config.format.schema;
  const { unions, optional } = limits(sent);
  assert.ok(unions <= 16, `${unions} union-typed parameters (API cap 16)`);
  assert.ok(unions <= 12, `${unions} unions: keep headroom (target ≤ 12)`);
  assert.ok(optional <= 24, `${optional} optional properties (cap 24)`);
  assert.deepEqual(limits(readingSchema(data.places)), { unions: 0, optional: 0 });
});

test('P0: "not said" sentinels ("none", "", -1) come back as null, so the reading checks one shape', () => {
  const wire = {
    origin: { city: 'seattle', mark: 'read' }, destination: { city: 'lisbon', ambiguous: 'none', mark: 'read' },
    dates: { start: '', end: '', nights: 7, window_start: '2027-10-01', window_end: '2027-10-10', window_quote: '' },
    travelers: { adults: -1, children_ages: [9, -1], mark: 'default' }, budget_usd: -1, cabin: 'none',
    anchor: { said: '', walkable: 'off' }, hotel_class: { min_stars: -1, budget: false, mark: 'default', soft: false, said: '' },
    loop4: { depart_after: { time: '', strength: 'off' }, arrive_before: { time: '18:00', strength: 'read' }, budget_kind: 'none', budget_said: '', soft_must_haves: [] },
    multi_city: { cities: [{ city: 'lisbon', nights: -1 }], between_mode: 'none', between_said: '' },
  };
  const r = fromWire(wire);
  assert.deepEqual([r.destination.ambiguous, r.dates.start, r.dates.window_quote, r.travelers.adults, r.travelers.children_ages, r.budget_usd, r.cabin, r.anchor.said, r.hotel_class.min_stars, r.hotel_class.said],
    [null, null, null, null, [9, null], null, null, null, null, null]);
  assert.deepEqual([r.loop4.depart_after.time, r.loop4.arrive_before.time, r.loop4.budget_said, r.multi_city.cities[0].nights, r.multi_city.between_said], [null, '18:00', null, null, null]);
  assert.equal(wire.cabin, 'none', 'the input is not changed');
});

test('P0: a reading in the new sentinel form becomes the same brief as the null form', async () => {
  const settings = liveSettings();
  const read = async (toWire: boolean) => {
    const { budget } = budgetFor(settings);
    const route = { match: () => true, respond: () => {
      const b = recorded('anthropic-intake.json');
      const r = JSON.parse(b.content[1].text);
      r.other_places = [];
      if (toWire) { r.cabin = 'none'; r.dates.start = ''; r.dates.end = ''; r.dates.window_part = r.dates.window_part ?? 'none'; }
      return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
    } };
    return readTrip('from seattle, a week in lisbon in early october for two', TODAY, { settings, budget, fetch: fakeFetch([route]).fn as any, places: data.places });
  };
  const [a, b] = [await read(false), await read(true)];
  assert.deepEqual([a.source, b.source], ['claude', 'claude']);
  assert.deepEqual(b.brief, a.brief);
});

test('P0: an Anthropic HTTP 400 logs the API error type and message (no headers, no key); the traveler sees a plain note, never "http_400"', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: () => true, respond: () => ({ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'Too many union-typed parameters' } } }) }]);
  const logged: string[] = [];
  const warn = console.warn;
  console.warn = (...a: any[]) => { logged.push(a.join(' ')); };
  try {
    const r = await readTrip('seattle to lisbon in october', TODAY, { settings, budget, fetch: f.fn as any, places: data.places });
    assert.deepEqual([r.source, r.note, r.reason], ['keywords', AI_UNAVAILABLE_NOTE, 'http_400']);
    assert.doesNotMatch(r.note!, /http|400|Claude/i);
  } finally {
    console.warn = warn;
  }
  const line = logged.find((l) => l.includes('Anthropic HTTP 400'))!;
  assert.match(line, /invalid_request_error Too many union-typed parameters/);
  assert.doesNotMatch(logged.join('\n'), /test-anthropic|x-api-key/i);
});

// ---- P0 (rev 00024): "The compiled grammar is too large" ------------------------------
// Rev 00024 (Loop 10 part 1: 19 fixed prefs properties, city enums ×3) was
// refused by the API. Rev 00023 was the last schema that worked live:
//   serialized 5,538 chars · 122 enum values · 59 properties · 15 objects.
// Every number must stay UNDER those, so the grammar is smaller than the
// largest one we know works. Raise a ceiling only after a live call proves it.
// 2026-12-07 (STUCK-1, ask_as on the questions): a live reading with 59 properties (5,208 chars, 101 enum values,
// 13 objects) was accepted, so the properties ceiling moves to 60 (59 proven).
const LAST_WORKING = { len: 5538, enumValues: 122, props: 60, objects: 15 };

function grammarSize(schema: any) {
  let enumValues = 0;
  let props = 0;
  let objects = 0;
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (Array.isArray(n.enum)) enumValues += n.enum.length;
    if (n.properties) { props += Object.keys(n.properties).length; objects += 1; }
    for (const [k, v] of Object.entries(n)) if (k !== 'enum') walk(v);
  };
  walk(schema);
  return { len: JSON.stringify(schema).length, enumValues, props, objects };
}

test('P0 grammar guard: the schema we send is smaller than rev 00023\'s (the last one the API accepted) on every count', () => {
  const sent = buildRequest('x', TODAY, data.places, liveSettings()).output_config.format.schema;
  const g = grammarSize(sent);
  assert.ok(g.len < LAST_WORKING.len, `serialized ${g.len} ≥ ${LAST_WORKING.len}`);
  assert.ok(g.enumValues < LAST_WORKING.enumValues, `${g.enumValues} enum values ≥ ${LAST_WORKING.enumValues}`);
  assert.ok(g.props < LAST_WORKING.props, `${g.props} properties ≥ ${LAST_WORKING.props}`);
  assert.ok(g.objects <= LAST_WORKING.objects, `${g.objects} objects > ${LAST_WORKING.objects}`);
  // No enum grows with the city list: places are plain strings checked on the server.
  const cityCount = Object.keys(data.places.cities).length;
  const big: number[] = [];
  const scan = (n: any) => { if (n && typeof n === 'object') { if (Array.isArray(n.enum) && n.enum.length >= cityCount) big.push(n.enum.length); Object.values(n).forEach(scan); } };
  scan(sent);
  assert.deepEqual(big, []);
});

test('P0: the prefs list and plain-string places map back to the brief as before', async () => {
  const { prefsFromList } = await import('../../lib/intake/index.ts');
  const p = prefsFromList([{ name: 'layover', value: '480', said: 'long layovers are fine' }, { name: 'any_hour', value: 'true', said: 'red-eyes are fine' }, { name: 'area', value: 'Alfama', said: 'near Alfama' }, { name: 'nope', value: '1', said: 'x' }]);
  assert.deepEqual([p.max_layover_min, p.layover_said, p.any_hour, p.area, p.walk_max_min, p.walk_said], [480, 'long layovers are fine', true, 'Alfama', null, null]);
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const route = { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.origin.city = 'Seattle'; // a name, not a key
    r.destination.city = 'lisbon';
    r.other_places = [];
    r.prefs = [{ name: 'layover', value: '480', said: 'long layovers are fine' }];
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } };
  const out = await readTrip('from seattle, a week in lisbon', TODAY, { settings, budget, fetch: fakeFetch([route]).fn as any, places: data.places });
  assert.deepEqual([out.source, out.brief.origin.value, out.brief.prefs.max_layover_min.value], ['claude', 'seattle', 480]);
  // A place we don't have is named, never dropped (PM-1).
  const route2 = { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = [];
    r.destination.city = 'Atlantis';
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } };
  const at = await readTrip('seattle to atlantis', TODAY, { settings, budget: budgetFor(settings).budget, fetch: fakeFetch([route2]).fn as any, places: data.places });
  assert.ok(at.brief.notes.some((n: string) => /Atlantis/.test(n)), at.brief.notes.join(' | '));
});

test('live P0: the model sending 0 for "no budget" / "no nights" reads as not said, not a failed reading', () => {
  const r = fromWire({ budget_usd: 0, dates: { nights: 0 }, multi_city: { cities: [{ nights: 0 }] } });
  assert.equal(r.budget_usd, null);
  assert.equal(r.dates.nights, null);
  assert.equal(r.multi_city.cities[0].nights, null);
});
