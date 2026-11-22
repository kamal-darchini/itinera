// Loop 2, server side: the Claude intake reads soft wishes (AC47); the Ignav
// request uses the metro code and Ignav's traveler types (PM-8); the brief the
// browser sends back may carry `strength`. No network: recorded fixtures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { ignavRequest, ignavTravelers } from '../../lib/providers/ignav.ts';
import { validateBrief, BadBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

async function read(text: string, change: (r: any) => void) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const route = { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const reading = JSON.parse(b.content[1].text);
    reading.other_places = [];
    change(reading);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(reading) }] } };
  } };
  return readTrip(text, TODAY, { settings, budget, fetch: fakeFetch([route]).fn as any, places: data.places });
}

test('AC47 (Claude intake): the schema and prompt allow "soft"; soft readings become read + soft toggles; a hard reading stays hard', async () => {
  const req = buildRequest('x', TODAY, data.places, liveSettings());
  assert.deepEqual(req.output_config.format.schema.properties.toggles.properties.nonstop_only.enum, ['off', 'read', 'soft', 'inferred']);
  assert.match(req.system[0].text, /"soft" if they asked for it with soft wording/);
  const r = await read('Boston to Osaka in April, nonstop if possible, ideally a 4-star hotel, would be nice to have free cancellation', (x) => {
    x.toggles.nonstop_only = 'soft';
    x.toggles.free_cancellation_only = 'soft';
    x.toggles.no_overnight = 'off';
    x.hotel_class = { min_stars: 4, budget: false, mark: 'read', soft: true, said: '4-star' };
    x.unchecked_wishes = [];
  });
  assert.equal(r.source, 'claude');
  const tg = r.brief.toggles;
  assert.deepEqual(tg.nonstop_only, { on: true, mark: 'read', strength: 'soft' });
  assert.deepEqual(tg.free_cancellation_only, { on: true, mark: 'read', strength: 'soft' });
  assert.deepEqual([tg.hotel_class.on, tg.hotel_class.min_stars, tg.hotel_class.strength, tg.hotel_class.said], [true, 4, 'soft', '4-star']);
  const hard = await read('nonstop only', (x) => { x.toggles.nonstop_only = 'read'; x.unchecked_wishes = []; });
  assert.deepEqual(hard.brief.toggles.nonstop_only, { on: true, mark: 'read' });
});

test('PM-8: Ignav searches Osaka by its metro code OSA (KIX + ITM + UKB); other cities keep their airport', () => {
  const t3 = parseTrip('Boston to Osaka, Apr 10 – 20, 2 adults and a 9 year old', data.places, TODAY);
  const req = ignavRequest(t3, data.places);
  // PM-10 (loop 6a): the child is now searched as an adult, so 3 adults and no `children`.
  assert.deepEqual([req.origin, req.destination, req.adults, req.children, req.max_stops], ['BOS', 'OSA', 3, undefined, 1]);
  const lis = parseTrip('Lisbon from Seattle, Oct 4 – 11, 2 adults', data.places, TODAY);
  assert.deepEqual([ignavRequest(lis, data.places).origin, ignavRequest(lis, data.places).destination], ['SEA', 'LIS']);
  // Every airport the metro code can return is known, so times, cities and borders come out right.
  for (const code of ['KIX', 'ITM', 'UKB']) assert.ok(data.airports[code], code);
});

test('PM-8: Ignav traveler types: children are ages 2–11; 12+ are sent as adults, under 2 as infants with a seat', () => {
  const brief = (children: number[]) => ({ travelers: { adults: 2, children } });
  assert.deepEqual(ignavTravelers(brief([9])), { adults: 2, children: 1, infants_in_seat: 0 });
  assert.deepEqual(ignavTravelers(brief([14, 1, 6])), { adults: 3, children: 1, infants_in_seat: 1 });
});

test('validateBrief: a toggle may carry strength soft or hard; anything else is refused', () => {
  const b = setBriefField(parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, nonstop if possible', data.places, TODAY), 'toggle:hotel_class', { on: true, min_stars: 4, strength: 'soft' }, data.places);
  const ok = validateBrief(b, data.places, TODAY);
  assert.deepEqual([ok.toggles.nonstop_only.strength, ok.toggles.hotel_class.strength], ['soft', 'soft']);
  const bad = structuredClone(b);
  bad.toggles.nonstop_only.strength = 'maybe';
  assert.throws(() => validateBrief(bad, data.places, TODAY), BadBrief);
});
