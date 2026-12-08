// AI pages phase 2 (docs/specs/ai-pages.md § Phase 2, AQ1–AQ5): the intake
// reading also picks up to 3 questions {id, ask}; the code merges them with its
// required ones and answers them with our fixed answer sets. Stubbed Claude
// replies only: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { QUESTION_IDS } from '../../lib/intake/schema.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField, answerAiQuestion, tripNeedsCheck, finishBrief } from '../../src/intake/parse.js';
import { prefChips, prefMenuItems } from '../../src/curation/prefs.js';
import { reapplySet, briefForSearch } from '../../src/ui/app.js';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded, noStyle } from './helpers.ts';

/** A full reading in the wire form the model sends (sentinels, flat anchor and times). */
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

async function read(text: string, change: (r: any) => void = () => {}, settings = liveSettings(), keepStops = false) {
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = wire();
    change(r);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } }]);
  const out = await readTrip(text, TODAY, { settings, budget, fetch: f.fn as any, places: data.places, config: data.config });
  // STOPS-1: these tests are about the model's questions; the stops question is answered here (tests/phase1/stops-1.test.ts asks it).
  if (out.source === 'claude' && !keepStops) out.brief = finishBrief({ ...out.brief, ai_answered: [...(out.brief.ai_answered || []), 'stops'] }, data.places);
  return { ...out, calls: noStyle(f.calls).length };
}
const places = data.places;
const ids = (b: any) => b.questions.map((q: any) => q.id);

test('AQ4: questions is a plain list of {id (enum of the 10 types), ask}: no union, nothing optional; the flat wire fields read back as before', async () => {
  const s: any = buildRequest('x', TODAY, places, liveSettings()).output_config.format.schema;
  assert.ok(s.required.includes('questions'));
  assert.equal(s.properties.questions.type, 'array');
  assert.deepEqual(s.properties.questions.items.required, ['id', 'ask', 'ask_as']); // STUCK-1: popup or chat, the AI's call per question
  assert.deepEqual(s.properties.questions.items.properties.id.enum, QUESTION_IDS);
  assert.equal(QUESTION_IDS.length, 11); // + seats (Kamal: the fare with seat selection)
  assert.equal(s.properties.questions.items.properties.ask.type, 'string');
  const r = await read('seattle to lisbon mar 12-19, very walkable, leave after 10am', (x) => {
    x.walkable = 'read'; x.anchor = 'old town'; x.loop4.depart_after = '10:00'; x.loop4.depart_strength = 'read';
  });
  assert.equal(r.source, 'claude');
  assert.deepEqual([r.brief.toggles.walkable.on, r.brief.anchor.said, r.brief.toggles.depart_after.value, r.brief.toggles.arrive_before.on], [true, 'old town', '10:00', false]);
});

test('AQ1: a family trip with no ages → the model\'s plain-words question asks for the ages, and the answer applies', async () => {
  const r = await read('seattle to lisbon mar 12-19, me, my wife and our two kids', (x) => {
    x.travelers.children_ages = [-1, -1];
    x.questions = [{ id: 'children_ages', ask: 'How old are your two kids?' }];
  });
  assert.equal(r.calls, 1, 'no extra call');
  const q = r.brief.questions;
  assert.deepEqual(q.map((x: any) => [x.id, x.kind, x.text, x.count]), [['child_ages', 'ages', 'How old are your two kids?', 2]]);
  const b = setBriefField(r.brief, 'travelers', { adults: 2, children: [8, 11] }, places);
  assert.deepEqual([b.questions, b.travelers.children], [[], [8, 11]]);

  // Children not counted yet: the model's question offers how many, then the code asks their ages.
  const r2 = await read('seattle to lisbon mar 12-19, a family trip', (x) => { x.questions = [{ id: 'children_ages', ask: 'Are the kids coming, and how many?' }]; });
  const ai = r2.brief.questions[0];
  assert.deepEqual([ai.id, ai.text, ai.options.map((o: any) => o.label)], ['ai:children_ages', 'Are the kids coming, and how many?', ['No children', '1 child', '2 children', '3 children']]);
  const two = answerAiQuestion(r2.brief, ai, 2, places);
  assert.deepEqual(two.questions.map((x: any) => [x.id, x.count]), [['child_ages', 2]]);
  const done = setBriefField(two, 'travelers', { adults: 2, children: [5, 9] }, places);
  assert.deepEqual(done.questions, [], 'the AI question is not asked again once answered');
});

test('AQ2: "luxury, walkable" with known dates → no questions; with nothing guessed either, the search starts straight away', async () => {
  const lux = await read('seattle to lisbon mar 12-19 for two, luxury, walkable', (x) => {
    x.walkable = 'read'; x.hotel_class = { min_stars: 4, budget: false, mark: 'inferred', said: 'luxury' };
  });
  assert.deepEqual(lux.brief.questions, []);
  // The skip rule is unchanged: "luxury" → 4★ is a guess (outlined), so Check your trip still shows it.
  assert.equal(tripNeedsCheck(lux.brief), true);
  const five = await read('seattle to lisbon mar 12-19 for two, 5-star, walkable', (x) => {
    x.walkable = 'read'; x.hotel_class = { min_stars: 5, budget: false, mark: 'read', said: '5-star' };
  });
  assert.deepEqual([five.brief.questions, tripNeedsCheck(five.brief)], [[], false]);
});

test('AQ3: required questions win and come first; unknown or duplicate ids are dropped; at most 3; bad wording → ours', async () => {
  const r = await read('to lisbon mar 12-19 for two', (x) => {
    x.origin = { city: 'none', mark: 'default' };
    x.questions = [
      { id: 'walk', ask: 'How much walking suits you?' }, { id: 'walk', ask: 'Again?' }, { id: 'pets', ask: 'Bringing a dog?' },
      { id: 'budget', ask: 'Is $5,000 about right?' }, { id: 'cabin', ask: 'Which cabin?' },
    ];
  });
  assert.deepEqual(r.brief.ai_questions.map((q: any) => q.id), ['walk', 'budget', 'cabin']);
  assert.deepEqual(ids(r.brief), ['origin', 'ai:walk', 'ai:budget']);
  assert.equal(r.brief.questions[0].text, 'Where are you flying from?');
  assert.equal(r.brief.questions[1].text, 'How much walking suits you?');
  assert.equal(r.brief.questions[2].text, 'Do you have a budget in mind?', 'a number they never wrote → our wording');
  // A required question keeps the code's words; the model's same-id item is dropped.
  const d = await read('seattle to lisbon for two', (x) => {
    x.dates = { start: '', end: '', nights: -1, window_start: '', window_end: '', window_quote: '' };
    x.questions = [{ id: 'dates', ask: 'When are you off?' }, { id: 'cabin', ask: 'x'.repeat(91) }];
  });
  assert.deepEqual(d.brief.questions.map((q: any) => [q.id, q.text]), [['dates', 'When do you want to go?'], ['ai:cabin', 'Which cabin would you like?']]);
  // An answer applies and the question goes; the answers are our chip-menu sets.
  const walk = r.brief.questions[1];
  assert.deepEqual(walk.options.map((o: any) => o.label), ['Up to 10 min walk', 'Up to 15 min walk', 'Up to 20 min walk', 'Up to 30 min walk', 'Any distance (no walk check)']);
  const a = answerAiQuestion(r.brief, walk, 2, places);
  assert.deepEqual([a.toggles.walkable.on, a.toggles.walkable.max_walk_min, a.toggles.walkable.mark, ids(a)], [true, 20, 'set', ['origin', 'ai:budget', 'ai:cabin']]);
  // The search never sees them (an untrusted brief from the page).
  const ready = setBriefField(a, 'origin', 'seattle', places);
  const v = validateBrief({ ...ready, ai_questions: [{ id: 'walk', ask: 'x' }] }, places, TODAY);
  assert.deepEqual([v.ai_questions, v.questions], [undefined, []]);
});

test('AQ3: with the keyword fallback, the questions are exactly as before', async () => {
  const text = 'to lisbon in early october, a family trip';
  const off = await read(text, (x) => { x.questions = [{ id: 'walk', ask: 'Walk?' }]; }, liveSettings({ ITINERA_SEARCH_ENABLED: 'false' }));
  assert.deepEqual([off.source, off.calls], ['keywords', 0]);
  assert.equal(off.brief.ai_questions, undefined);
  assert.deepEqual(off.brief.questions, parseTrip(text, places, TODAY).questions);
  // A reading without `questions` (older recordings) asks today's questions too.
  const old = await read('to lisbon mar 12-19 for two', (x) => { x.origin = { city: 'none', mark: 'default' }; delete x.questions; });
  assert.deepEqual([old.source, ids(old.brief)], ['claude', ['origin']]);
});

test('AQ5: pref chips carry the traveler\'s quote; a menu pick reads "(you set it)" and survives the re-read; the rest is re-read', async () => {
  const r = await read('seattle to lisbon mar 12-19 for two, short connections please, near alfama, great reviews', (x) => {
    x.prefs = [{ name: 'layover', value: '180', said: 'short connections' }, { name: 'area', value: 'Alfama', said: 'near alfama' }, { name: 'reviews', value: '8.5', said: 'great reviews' }];
  });
  const chips = prefChips(r.brief);
  const text = (k: string, b = r.brief) => prefChips(b).find((c: any) => c.key === k)!.text;
  assert.equal(text('max_layover_min'), 'Connections up to 3 h (you said "short connections")');
  assert.ok(chips.every((c: any) => c.mark === 'inferred'));
  const menu = prefMenuItems('max_layover_min', r.brief, data.config, places);
  assert.deepEqual(menu.map((m: any) => [m.label, m.current]), [['Connections up to 3 h', true], ['Connections up to 8 h', false], ['Our usual: Connections up to 5 h', false]]);
  const area = prefMenuItems('area', r.brief, data.config, places);
  assert.ok(area.length >= 2 && area.some((m: any) => m.current && /Alfama/.test(m.label)));
  const set = setBriefField(r.brief, 'pref:max_layover_min', 480, places);
  assert.equal(text('max_layover_min', set), 'Connections up to 8 h (you set it)');
  // The re-read (here: the keyword reading while typing) keeps the set value and re-reads the others.
  const again = reapplySet(parseTrip('seattle to lisbon mar 12-19 for two', places, TODAY), set, places);
  assert.deepEqual([again.prefs.max_layover_min.value, again.prefs.max_layover_min.source, again.prefs.min_review], [480, 'set', undefined]);
  // An area picked on its chip is measured to, and survives too.
  const nearAlfama = setBriefField(r.brief, 'pref:area', area.find((m: any) => m.value !== null && !m.current)!.value, places);
  assert.equal(nearAlfama.anchor.mark, 'set');
  const kept = reapplySet(parseTrip('seattle to lisbon mar 12-19 for two', places, TODAY), nearAlfama, places);
  assert.deepEqual([kept.prefs.area.value, kept.anchor.value], [nearAlfama.prefs.area.value, nearAlfama.anchor.value]);
});

test('AI questions answered on the page are not asked again; the re-read at Find plans asks only the code\'s questions', async () => {
  const first = await read('seattle to lisbon mar 12-19 for two', (x) => { x.questions = [{ id: 'walk', ask: 'Walk much?' }, { id: 'cabin', ask: 'Cabin?' }]; });
  const answered = answerAiQuestion(first.brief, first.brief.questions[0], 0, places);
  const second = await read('seattle to lisbon mar 12-19 for two, boutique', (x) => { x.questions = [{ id: 'walk', ask: 'Walk much?' }, { id: 'cabin', ask: 'Cabin?' }]; });
  assert.deepEqual(ids(reapplySet(second.brief, answered, places)), ['ai:cabin']);
  const backend = { read: async () => second };
  const out = await briefForSearch({ text: 'changed', lastRead: 'before', brief: answered, backend, places, today: TODAY });
  assert.deepEqual([out.read, out.brief.questions], [true, []]);
});
