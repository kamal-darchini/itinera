// STOPS-1 (Kamal: "nonstop is very important. let's ask the user at the beginning if they have preferences on number of
// stops. if they say nonstop, then hit the api again."). The trip check asks "Any preference on stops?" when the
// traveler's words haven't settled it (#57); the answer sets the nonstop wish, and FLIGHT-1's extra nonstop-only Ignav
// call runs for Nonstop only / Nonstop if possible when the first answer has none. Stubbed readings and fetches: $0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { ignavFlights, wantsNonstop } from '../../lib/providers/ignav.ts';
import { validateBrief } from '../../lib/validate.ts';
import { answerAiQuestion, setBriefField, parseTrip, tripNeedsCheck } from '../../src/intake/parse.js';
import { nonstopLine } from '../../src/curation/arrange.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const places = data.places;
function wire(): any {
  return {
    origin: { city: 'seattle', mark: 'read' }, destination: { city: 'lisbon', ambiguous: 'none', mark: 'read' }, other_places: [],
    dates: { start: '2027-03-12', end: '2027-03-19', nights: -1, window_start: '', window_end: '', window_quote: '' },
    travelers: { adults: 2, children_ages: [], mark: 'read' }, budget_usd: -1, cabin: 'none', anchor: '', walkable: 'off',
    toggles: { nonstop_only: 'off', no_overnight: 'off', checked_bags: 'off', free_cancellation_only: 'off', separate_beds: 'off' },
    must_haves: [], hotel_class: { min_stars: -1, budget: false, mark: 'default', said: '' }, unchecked_wishes: [],
    loop4: { depart_after: '', depart_strength: 'off', arrive_before: '', arrive_strength: 'off', budget_kind: 'none', budget_said: '', soft_must_haves: [] },
    multi_city: { cities: [], between_mode: 'none' }, prefs: [], questions: [],
  };
}
async function read(text: string, change: (r: any) => void = () => {}) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: () => true, respond: () => {
    const r = wire();
    change(r);
    return { body: { ...recorded('anthropic-intake.json'), content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } }]);
  return (await readTrip(text, TODAY, { settings, budget, fetch: f.fn as any, places, config: data.config })).brief;
}
const stopsQ = (b: any) => b.questions.find((q: any) => q.ai === 'stops');

test('STOPS-1 · words that leave stops open: the trip check asks, with three one-tap answers; it stops the straight-to-search', async () => {
  const b = await read('seattle to lisbon mar 12-19 for two');
  const q = stopsQ(b);
  assert.ok(q, 'asked');
  assert.deepEqual([q.id, q.kind, q.text, q.options.map((o: any) => o.label)], ['ai:stops', 'choice', 'Any preference on stops?', ['Nonstop only', 'Nonstop if possible', 'Any is fine']]);
  assert.equal(tripNeedsCheck(b), true);
  // The keyword fallback asks as before (AQ3).
  assert.equal(stopsQ(parseTrip('Lisbon from Seattle, Mar 12 – 19, 2 adults', places, TODAY)), undefined);
});

test('STOPS-1 · words that settled it are never asked: "nonstop", "nonstop if possible", "one stop is fine"', async () => {
  for (const s of ['read', 'soft', 'inferred']) assert.equal(stopsQ(await read('seattle to lisbon mar 12-19 for two, nonstop', (x) => { x.toggles.nonstop_only = s; })), undefined, s);
  const one = await read('seattle to lisbon mar 12-19 for two, one stop is fine', (x) => { x.prefs = [{ name: 'stops', value: '1', said: 'one stop is fine' }]; });
  assert.equal(one.prefs.max_stops.value, 1);
  assert.equal(stopsQ(one), undefined);
});

test('STOPS-1 · the answer sets the brief (hard / soft / off), sticks, and the search never sees the question', async () => {
  const b = await read('seattle to lisbon mar 12-19 for two');
  const want: any = [[true, 'hard'], [true, 'soft'], [false, undefined]];
  for (let i = 0; i < 3; i++) {
    const a = answerAiQuestion(b, stopsQ(b), i, places);
    assert.deepEqual([a.toggles.nonstop_only.on, a.toggles.nonstop_only.on ? a.toggles.nonstop_only.strength : undefined, a.toggles.nonstop_only.mark], [...want[i], 'set']);
    assert.equal(stopsQ(a), undefined, 'not asked again');
    assert.equal(stopsQ(setBriefField(a, 'budget', 3000, places)), undefined, 'still settled after another change');
    assert.equal(validateBrief(a, places, TODAY).questions.length, 0);
  }
  // Unanswered, the search can still run (a preference, never required).
  assert.equal(validateBrief(b, places, TODAY).questions.length, 0);
});

const NONSTOPS = recorded('ignav-nyc-bcn-nonstop.json');
const ONE_STOP = recorded('ignav-sea-lis.json');
async function calls(brief: any, leg?: any) {
  const { budget } = budgetFor(liveSettings());
  const bodies: any[] = [];
  const f = fakeFetch([{ match: (u) => /ignav\.com\/api\/fares\/(round-trip|one-way)/.test(u), respond: async (_u, init) => {
    const b = JSON.parse(init.body);
    bodies.push(b);
    return { body: b.max_stops === 0 ? NONSTOPS : ONE_STOP };
  } }]);
  const src = ignavFlights('test-ig');
  const ctx: any = { budget, fetch: f.fn, timeoutMs: 1000, now: NOW, data: { ...data, hotelsPerCall: 50 } };
  if (leg) await src.searchOneWay!(brief, leg, ctx); else await src.search(brief, ctx);
  return bodies.map((b) => b.max_stops);
}

test('STOPS-1 · extra Ignav call per choice: Nonstop only and Nonstop if possible → 1 more (per leg too); Any → none', async () => {
  const b = await read('seattle to lisbon mar 12-19 for two');
  const by = (i: number) => answerAiQuestion(b, stopsQ(b), i, places);
  assert.deepEqual(await calls(by(0)), [1, 0]);
  assert.deepEqual(await calls(by(1)), [1, 0]);
  assert.deepEqual(await calls(by(2)), [1]);
  const leg = { key: 'out', from: 'seattle', to: 'lisbon', date: '2027-03-12' };
  assert.deepEqual(await calls(by(0), leg), [1, 0], 'a 2-city leg asks for its own nonstops');
  assert.deepEqual(await calls(by(2), leg), [1]);
  // "nonstop" said as a stops limit of 0 counts as the wish too.
  assert.equal(wantsNonstop({ ...by(2), prefs: { max_stops: { value: 0 } } } as any), true);
});

test('STOPS-1 · Nonstop only and none exists: said plainly, and the cards are the best 1-stop flights (never a dead end)', () => {
  const one = [{ total: 900, stops_max: 1 }, { total: 1000, stops_max: 1 }];
  assert.equal(nonstopLine(one, { wished: true, hard: true }), 'No nonstop on this route, so here are the best 1-stop flights');
  assert.equal(nonstopLine([{ total: 900, stops_max: 2 }], { wished: true, hard: true }), 'No nonstop on this route, so here are the best connecting flights');
  assert.equal(nonstopLine(one, { wished: true, hard: true, leg: true }), 'No nonstop on this leg, so here are the best 1-stop flights');
  assert.equal(nonstopLine(one, { wished: true }), 'No nonstop on this route', 'a soft wish: the line as before');
  assert.equal(nonstopLine([...one, { total: 1200, stops_max: 0 }], { wished: true, hard: true }), '', 'a nonstop exists: no line');
});
