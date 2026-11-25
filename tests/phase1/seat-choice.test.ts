// Kamal: "for flights ask if user wants the price of the fare with seat selection."
// The Claude reading may ask `seats` (when it matters: its schema description, no keyword rule)
// or read it from the words (prefs `seats`); the answer is a brief pref with its own chip.
// Flights show only facts: Ignav's responses carry no fare brand or seat data, so a traveler
// who wants seat choice gets one note in the flight step ("Seat fees are set by the airline.")
// and never a guessed seat price. Stubbed Claude replies and recorded fixtures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { QUESTION_IDS, PREF_NAMES } from '../../lib/intake/schema.ts';
import { validateBrief } from '../../lib/validate.ts';
import { mapIgnavItinerary } from '../../lib/providers/ignav.ts';
import { parseTrip, setBriefField, answerAiQuestion } from '../../src/intake/parse.js';
import { prefChips, prefMenuItems, sanitizePrefs, SEATS_TEXT } from '../../src/curation/prefs.js';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { flightCard, seatLine, seatStepNote, SEAT_FEES_TEXT, SEAT_INCLUDED_TEXT, SEAT_NOT_INCLUDED_TEXT } from '../../src/curation/mix.js';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded, noStyle } from './helpers.ts';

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

async function read(text: string, change: (r: any) => void) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: (u) => u.startsWith('https://api.anthropic.com/'), respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = wire();
    change(r);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } }]);
  const out = await readTrip(text, TODAY, { settings, budget, fetch: f.fn as any, places, config: data.config });
  return { ...out, calls: f.calls };
}

test('seats: a question id and a pref name in the schema; when to ask lives in the id description (no keyword rule)', () => {
  assert.ok(QUESTION_IDS.includes('seats'));
  assert.ok(PREF_NAMES.includes('seats'));
  const s: any = buildRequest('x', TODAY, places, liveSettings()).output_config.format.schema;
  const id = s.properties.questions.items.properties.id;
  assert.ok(id.enum.includes('seats'));
  assert.match(id.description, /seats/);
  assert.match(id.description, /sit together|long flight/);
  assert.ok(s.properties.prefs.items.properties.name.enum.includes('seats'));
});

test('seats: the model asks it → the two fixed answers; "Yes" sets seats=choose with a chip, editable like other prefs (1 Claude call, no provider calls)', async () => {
  const r = await read('seattle to lisbon mar 12-19, me and my wife', (x) => { x.questions = [{ id: 'seats', ask: 'Would you like to pick seats together?' }]; });
  assert.equal(r.source, 'claude');
  assert.equal(noStyle(r.calls).length, 1, 'only the intake call');
  const q = r.brief.questions.find((x: any) => x.ai === 'seats');
  assert.ok(q, JSON.stringify(r.brief.questions));
  assert.equal(q.text, 'Would you like to pick seats together?');
  assert.deepEqual(q.options.map((o: any) => o.label), ['Yes, show fares with seat choice', 'No, any seat is fine']);
  const b = answerAiQuestion(r.brief, q, 0, places);
  assert.deepEqual([b.prefs.seats.value, b.prefs.seats.source], ['choose', 'set']);
  assert.ok(!b.questions.some((x: any) => x.ai === 'seats'), 'not asked again');
  const chip: any = prefChips(b).find((c: any) => c.key === 'seats');
  assert.equal(chip.text, `${SEATS_TEXT.choose} (you set it)`);
  assert.equal(chip.id, 'pref:seats');
  const menu = prefMenuItems('seats', b, data.config, places);
  assert.deepEqual(menu.map((m: any) => [m.label, m.value, m.current]), [['Seat choice: included', 'choose', true], ['Any seat', 'any', false]]);
  const any = setBriefField(b, 'pref:seats', 'any', places);
  assert.equal(prefChips(any).find((c: any) => c.key === 'seats')!.text, 'Any seat (you set it)');
  const no = answerAiQuestion(r.brief, q, 1, places);
  assert.equal(no.prefs.seats.value, 'any');
});

test('seats: read from the words (prefs) → the chip quotes them and the question is not asked', async () => {
  const r = await read('seattle to lisbon mar 12-19 for two, we want to sit together', (x) => {
    x.prefs = [{ name: 'seats', value: 'choose', said: 'we want to sit together' }];
    x.questions = [{ id: 'seats', ask: '' }];
  });
  assert.deepEqual([r.brief.prefs.seats.value, r.brief.prefs.seats.source], ['choose', 'claude']);
  assert.ok(!r.brief.questions.some((x: any) => x.ai === 'seats'));
  assert.equal(prefChips(r.brief).find((c: any) => c.key === 'seats')!.text, 'Seat choice: included (you said "we want to sit together")');
  // A value outside the two choices is dropped (not said).
  const bad = await read('seattle to lisbon mar 12-19', (x) => { x.prefs = [{ name: 'seats', value: 'window', said: 'a window' }]; });
  assert.equal(bad.source, 'claude');
  assert.equal(bad.brief.prefs.seats, undefined);
});

test('seats: the browser\'s brief is sanitized (known values only) and survives validateBrief', () => {
  assert.deepEqual(sanitizePrefs({ seats: { value: 'choose', said: '', source: 'set' } }, places, 'lisbon'), { seats: { value: 'choose', said: '', source: 'set' } });
  assert.deepEqual(sanitizePrefs({ seats: { value: 'aisle', said: '', source: 'set' } }, places, 'lisbon'), {});
  const b = setBriefField(parseTrip('seattle to lisbon mar 12-19 for 2', places, TODAY), 'pref:seats', 'choose', places);
  const v: any = validateBrief(JSON.parse(JSON.stringify(b)), places, TODAY);
  const brief = v.brief || v;
  assert.equal(brief.prefs.seats.value, 'choose');
});

test('Step 1 finding: the recorded Ignav responses carry no fare brand, fare family or seat data', () => {
  const keys = new Set<string>();
  const walk = (n: any) => { if (n && typeof n === 'object') for (const [k, v] of Object.entries(n)) { keys.add(k.toLowerCase()); walk(v); } };
  for (const f of ['ignav-sea-lis.json', 'ignav-one-way-stub.json', 'ignav-booking-links.json']) walk(recorded(f));
  assert.deepEqual([...keys].filter((k) => /brand|famil|seat|ancillar|amenit|fare_class|fare_basis/.test(k)), []);
});

function flightsFromFixture(brief: any, patch: (raw: any, i: number) => void = () => {}) {
  const body = recorded('ignav-sea-lis.json');
  return body.itineraries.map((it: any, i: number) => {
    const raw = mapIgnavItinerary(it, brief, body.observed_at);
    patch(raw, i);
    return normalizeFlight(raw, brief, data.config, data.airports);
  });
}

test('flights: Ignav fares map to seat_choice "unknown"; seats=choose → one step note, no card line, totals unchanged', () => {
  const base = parseTrip('seattle to lisbon oct 4-11 for 2', places, TODAY);
  const want = setBriefField(base, 'pref:seats', 'choose', places);
  const plain = flightsFromFixture(base);
  const fl = flightsFromFixture(want);
  assert.ok(fl.length > 0);
  assert.ok(fl.every((f: any) => f.seat_choice === 'unknown' && f.fare_brand === null));
  assert.deepEqual(fl.map((f: any) => f.total), plain.map((f: any) => f.total), 'seat choice never changes a price');
  assert.equal(seatStepNote(fl, want), SEAT_FEES_TEXT);
  assert.equal(seatStepNote(fl, base), null, 'not asked → no note');
  assert.equal(seatStepNote(fl, setBriefField(base, 'pref:seats', 'any', places)), null);
  const card = flightCard(fl[0], { brief: want, config: data.config });
  assert.equal(card.seat, null);
  assert.equal(card.price, flightCard(plain[0], { brief: base, config: data.config }).price);
});

test('flights: a source that says what the fare includes → badge or calm caveat, never a guessed price; then no step note', () => {
  const base = parseTrip('seattle to lisbon oct 4-11 for 2', places, TODAY);
  const want = setBriefField(base, 'pref:seats', 'choose', places);
  const fl = flightsFromFixture(want, (raw, i) => { raw.seat_choice = i === 0 ? 'included' : 'not_included'; if (i === 0) raw.fare_brand = 'Economy Standard'; });
  assert.deepEqual(seatLine(fl[0], want), { kind: 'included', text: `${SEAT_INCLUDED_TEXT} · Economy Standard` });
  if (fl[1]) assert.deepEqual(seatLine(fl[1], want), { kind: 'caveat', text: SEAT_NOT_INCLUDED_TEXT });
  assert.doesNotMatch(SEAT_NOT_INCLUDED_TEXT, /\$|\d/);
  assert.equal(seatStepNote(fl, want), null);
  assert.equal(seatLine(fl[0], base), null, 'only when they asked for seat choice');
  // Unknown values from a source are not trusted.
  const odd = flightsFromFixture(want, (raw) => { raw.seat_choice = 'yes'; });
  assert.equal(odd[0].seat_choice, 'unknown');
});
