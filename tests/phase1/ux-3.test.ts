// UX-3: UX review 3's chat and reading findings on the server (decision #98, docs/design/ux-review.md), with a scripted
// model (the model decides, code checks; no phrase rules):
//   H12 a place they ask for goes through a tool: an unknown city is looked up as the reading does (one Haiku call per
//       city, ever), "unclear" is versions place, which gives the Compare / Replace question (#102) with two reply buttons;
//       a reply about a place with no tool behind it (place_asked, the model's own reading) is caught and retried once
//       with the tool, then code asks the question itself; nothing says "Edit trip" (the one page has none);
//   M13 "maybe business class if it's not crazy" is economy (the trip's cabin) plus interest in a better one (the reading
//       template says so; the model judges), so nothing is priced in business before a tap or a yes.
// No network: recorded provider answers and a scripted model; any other URL fails the test.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera, placeBacked, readReply } from '../../lib/ask/loop.ts';
import { askSystemPrompt, askTools, askReplySchema } from '../../lib/ask/schema.ts';
import { placeQuestion, briefOps } from '../../lib/ask/tools.ts';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { resetLearnedForTests } from '../../lib/places-learned.ts';
import { ASK_COPY, askStateHtml } from '../../src/ui/chat.js';
import { data, NOW, TODAY, budgetFor, fakeFetch, lisbonBrief, never, liveSettings, recorded, noStyle } from './helpers.ts';

const TRIP = '11111111-2222-4333-8444-555555555555';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const ON = { ITINERA_ONE_PAGE: 'true' };
beforeEach(() => resetLearnedForTests());

const BARCELONA = {
  found: true, name: 'Barcelona', country: 'ES', airport: 'BCN', search_code: '', airport_tz: 'Europe/Madrid',
  airport_lat: 41.2974, airport_lng: 2.0833, center: 'Plaça de Catalunya', center_lat: 41.387, center_lng: 2.1701,
  center_aliases: ['catalunya'], areas: [{ name: 'Gothic Quarter', lat: 41.3833, lng: 2.1777 }], aliases: ['barcelona'], region: 'Europe',
};
const SPAIN = { found: true, name: 'Spain', url: 'https://www.exteriores.gob.es/en/ServiciosAlCiudadano/Paginas/Visados.aspx', publisher: 'Spain’s Ministry of Foreign Affairs' };

async function storedRun(store = new MemoryStore(), d = data) {
  const settings = readSettings({});
  const { budget } = budgetFor(settings, store);
  let n = 0;
  const brief = await lisbonBrief();
  await runSearch(brief, { relaxations: [] }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data: d, now: () => NOW + (n++), newId: () => TRIP }, () => {});
  return { store, brief };
}
/**
 * A scripted model: each chat step is a tool call (tools) or a reply (reply, said, place_asked, choices). The place lookups
 * (the reading's own city and entry-page calls) answer from `places`, by the name asked.
 */
function model(script: any[], places: Record<string, any> = {}) {
  const reqs: any[] = [];
  const lookups: string[] = [];
  let i = 0;
  let k = 0;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    const first = req.messages[0].content;
    const usage = { input_tokens: 300, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (typeof first === 'string' && (first.startsWith('Place:') || first.startsWith('Country:'))) {
      lookups.push(first);
      const name = first.replace(/^(Place|Country):\s*/, '');
      const hit = places[name] || (first.startsWith('Country:') ? SPAIN : { found: false, name: '', country: '', airport: '', search_code: '', airport_tz: '', airport_lat: 0, airport_lng: 0, center: '', center_lat: 0, center_lng: 0, center_aliases: [], areas: [], aliases: [], region: '' });
      return { body: { content: [{ type: 'text', text: JSON.stringify(hit) }], usage, stop_reason: 'end_turn' } };
    }
    reqs.push(req);
    const s = script[Math.min(i++, script.length - 1)];
    if (s.tools) return { body: { content: s.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: t.input })), stop_reason: 'tool_use', usage } };
    return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: s.reply || 'Done.', source: 'trip' }], cites: [], change_said: s.said || 'none', heard: 'change', ...(s.place_asked ? { place_asked: s.place_asked } : {}), ...(s.choices ? { choices: s.choices } : {}) }) }], stop_reason: 'end_turn', usage } };
  } }]);
  return { fn: f.fn, calls: f.calls, reqs, lookups };
}
const PAGE = { sections: [{ title: 'Your picks', items: [], lines: [] }], in_view: null, arrangement: { sections: [{ id: 'summary' }, { id: 'status' }, { id: 'plans' }], on_demand: [] } };
async function ask(o: { message: string; script: any[]; places?: Record<string, any>; store?: MemoryStore; d?: any; last?: string }) {
  const settings = liveSettings({});
  const d = o.d || { ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) };
  const run = o.store ? { store: o.store } : await storedRun(new MemoryStore(), d);
  const { budget } = budgetFor(settings, run.store);
  const m = model(o.script, o.places || {});
  const r = await askItinera({ screen: 'plans', message: o.message, run_id: TRIP, page: PAGE, view: { state: 'results', trips: [], categories: [] }, picked: { open_step: 'flights' }, today: '2026-11-16', ...(o.last ? { last_proposal_id: o.last } : {}) },
    { settings, budget, store: run.store, fetch: m.fn as any, sources: { sample: false }, data: d, env: ON, now: () => NOW });
  return { r, m, d, store: run.store };
}
const place = (destination_city: string) => ({ name: 'versions', input: { do: 'place', add: [{ start: '2027-10-04', end: '2027-10-11', destination_city }] } });
const addPlace = (destination_city: string) => ({ name: 'versions', input: { do: 'add', add: [{ start: '2027-10-04', end: '2027-10-11', destination_city }] } });
const toolResult = (m: any, i: number) => m.reqs[i].messages.at(-1).content[0];
const text = (r: any) => r.body.parts.map((p: any) => p.text).join(' ');

// ---- H12: a place goes through a tool ---------------------------------------------------------------------------

test('H12 · live: "Paris for the same week then?" turned down with no tool: caught, retried once with the tool; the designed question with two buttons', async () => {
  const { r, m } = await ask({ message: 'could we look at Paris for the same week then?', script: [
    { reply: "I can't add Paris from here. It isn't on our map yet.", said: 'none', place_asked: 'Paris' }, // the live answer, no tool behind it
    { tools: [place('Paris')] },
    { reply: 'Compare Paris with your Lisbon trip, or replace it?', said: 'none', place_asked: 'Paris', choices: ['Compare', 'Replace'] },
  ] });
  assert.equal(r.status, 200);
  const nudge = toolResult(m, 1);
  assert.match(typeof nudge === 'string' ? nudge : nudge.content || nudge.text, /asks about Paris for this trip \(place_asked\), but no tool looked it up/);
  assert.deepEqual(r.body.tools, ['versions']);
  assert.equal(text(r), 'Compare Paris with your Lisbon trip, or replace it?');
  assert.deepEqual(r.body.choices, ['Compare', 'Replace'], 'code-made reply buttons (#102)');
  assert.deepEqual([r.body.proposal, r.body.actions], [null, []], 'nothing changes, nothing is searched');
  assert.equal(m.lookups.length, 0, 'Paris is a city we know: no lookup');
  const out = JSON.parse(toolResult(m, 2).content);
  assert.equal(out.question, 'Compare Paris with your Lisbon trip, or replace it?');
});

test('H12 · still no tool after the nudge: code asks the question itself, from the same lookup; never "not on our map"', async () => {
  const { r, m } = await ask({ message: 'could we look at Paris for the same week then?', script: [
    { reply: "I can't add Paris from here.", said: 'none', place_asked: 'Paris' },
    { reply: "Sorry, Paris isn't on our map.", said: 'none', place_asked: 'Paris' },
  ] });
  assert.equal(m.reqs.length, 2, 'one retry, no more');
  assert.equal(text(r), 'Compare Paris with your Lisbon trip, or replace it?');
  assert.deepEqual(r.body.choices, ['Compare', 'Replace']);
  assert.doesNotMatch(JSON.stringify(r.body), /on our map|Edit trip/);
});

test('H12 · Barcelona (a city we don\'t have yet) is looked up once, as the reading does; then the question; "Compare" makes the version with no second lookup', async () => {
  const first = await ask({ message: 'could we look at Barcelona for the same week?', places: { Barcelona: BARCELONA }, script: [
    { tools: [place('Barcelona')] },
    { reply: 'Compare Barcelona with your Lisbon trip, or replace it?', said: 'none', place_asked: 'Barcelona', choices: ['Compare', 'Replace'] },
  ] });
  assert.deepEqual(first.m.lookups.map((x) => x.split(' (')[0]), ['Place: Barcelona', 'Country: ES'], 'one city lookup and its entry page (#88, NS-9)');
  assert.equal(JSON.parse(toolResult(first.m, 1).content).question, 'Compare Barcelona with your Lisbon trip, or replace it?');
  assert.deepEqual(first.r.body.choices, ['Compare', 'Replace']);
  assert.equal(first.r.body.learned.cities.barcelona.name, 'Barcelona', 'the page adds the city to its lists');
  assert.ok(first.d.places.cities.barcelona, 'kept for the next message');
  // Their "Compare" (the button): a version of Barcelona on the same dates; the city is known now (no lookup).
  const second = await ask({ d: first.d, store: first.store, message: 'Compare', places: { Barcelona: BARCELONA }, script: [{ tools: [addPlace('Barcelona')] }, { reply: 'I can add Barcelona next to this trip.', said: 'version', place_asked: 'Barcelona' }] });
  assert.deepEqual(second.m.lookups, [], 'learned once, ever');
  assert.deepEqual(second.r.body.proposal.chips, ['Barcelona']);
  assert.equal(second.r.body.proposal.note, 'Add Barcelona to compare? This runs one more search.');
});

test('H12 · a place that can\'t be placed: the tool says so plainly (no "Edit trip"), and the reply has the tool behind it', async () => {
  const { r, m } = await ask({ message: 'what about Atlantis instead?', script: [
    { tools: [{ name: 'propose_brief_change', input: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: 'Atlantis', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [], guessed: false, hotel_nights: -1 } }] },
    { reply: "I couldn't find Atlantis as a city with an airport. Which city do you mean?", said: 'none', place_asked: 'Atlantis' },
  ] });
  assert.deepEqual(m.lookups, ['Place: Atlantis']);
  const err = JSON.parse(toolResult(m, 1).content).error;
  assert.match(err, /^We looked "Atlantis" up and couldn't place it as somewhere to fly to\./);
  assert.doesNotMatch(err, /Edit trip/);
  assert.equal(m.reqs.length, 2, 'backed: no nudge');
  assert.equal(r.body.proposal, null);
});

test('H12 · code checks, never phrases: placeBacked reads the model\'s place_asked against the tools that ran; the reply template carries it', () => {
  assert.equal(placeBacked('', {}), true, 'no place asked: nothing to back');
  assert.equal(placeBacked('Paris', {}), false);
  assert.equal(placeBacked('Paris', { placeTool: true }), true);
  assert.equal(readReply(JSON.stringify({ parts: [{ text: 'x', source: 'trip' }], cites: [], change_said: 'none', place_asked: ' Paris ' }))!.place_asked, 'Paris');
  assert.ok((askReplySchema({ onePage: true }) as any).properties.place_asked);
  const versions = askTools({ onePage: true }).find((t) => t.name === 'versions') as any;
  assert.ok(versions.input_schema.properties.do.enum.includes('place'));
});

test('H12 · nothing on the one page sends them to "Edit trip": the prompt, the tools\' words, the chat\'s limit line', async () => {
  assert.doesNotMatch(askSystemPrompt({ onePage: true }), /Edit trip/);
  assert.doesNotMatch(JSON.stringify(askTools({ onePage: true })), /Edit trip/);
  assert.doesNotMatch(askStateHtml('limit'), /Edit trip|midnight UTC/, 'L15: the reset in a traveler\'s words');
  const b = await lisbonBrief();
  const area = briefOps(b, { area: 'Atlantis Heights' }, data.places, data.config) as any;
  assert.match(area.error, /Ask which part of town they mean/);
  assert.doesNotMatch(area.error, /Edit trip/);
  const city = briefOps(b, { destination_city: 'Nowhere Town' }, data.places, data.config) as any;
  assert.doesNotMatch(city.error, /Edit trip/);
  // The question for another home city.
  const ctx: any = { brief: b, data, settings: liveSettings({}), placeTool: false };
  const q: any = await placeQuestion(ctx, { origin_city: 'Boston' });
  assert.equal(q.question, 'Compare flying from Boston with your trip from Seattle, or replace it?');
  assert.equal(ctx.placeTool, true);
});

// ---- M13: a maybe-cabin is the upgrade wish, never the trip's cabin ------------------------------------------------

test('M13 · the reading template: a cabin they\'d take only if the price is right is the upgrade pref, not the cabin (the model judges)', () => {
  const req: any = buildRequest('x', TODAY, data.places, liveSettings());
  const sys = req.system.map((x: any) => x.text).join('\n');
  assert.ok(sys.includes('A maybe ("business if it\'s not crazy") is the upgrade pref, not the cabin.'));
  assert.ok(sys.includes('upgrade: "true" when their words or budget suggest they would pay more for a better flight seat'));
});

test('M13 · stubbed reading of "maybe business class if it\'s not crazy": economy is the trip\'s cabin, the better one an interest; nothing priced in business', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = [];
    r.cabin = null; // the model's judgment with the template: not the trip's cabin
    r.prefs = [{ name: 'upgrade', value: 'true', said: "maybe business class if it's not crazy" }];
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } }]);
  const out = await readTrip("From Seattle, a week in Lisbon in late February, maybe business class if it's not crazy", TODAY, { settings, budget, fetch: f.fn as any, places: data.places, config: data.config });
  assert.equal(out.source, 'claude');
  assert.equal(out.brief.cabin.value, 'economy');
  assert.equal(out.brief.prefs.upgrade_interest.value, true);
  assert.equal(out.brief.prefs.upgrade_interest.said, "maybe business class if it's not crazy");
  assert.equal(noStyle(f.calls).length, 1, 'one reading, no fare call');
});
