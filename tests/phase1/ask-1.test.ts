// ASK-1 (Kamal, 2026-12-06, Seattle → Zaragoza on `next` rev 00262):
//   1. "AI suggested Barcelona, but Madrid is closer to Zaragoza." The place lookup ranks the other airports best-first
//      for a traveler flying in from far away, each with a realistic ride and a reason; code keeps that order exactly
//      (the cached-fare check only adds a fact) and the question shows every option's ride time.
//   2. "a window should pop up ... ask AI to decide if a question/clarification is big". Every AI template that becomes
//      a question carries ask_as (popup | chat); the page's one generic popup renders any question marked popup.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, mergeLearned, placeAirports, citySchema, staleLearned, resetLearnedForTests, AIR_V } from '../../lib/places-learned.ts';
import { readingSchema } from '../../lib/intake/schema.ts';
import { applyQuestionsReading } from '../../lib/intake/index.ts';
import { askReplySchema } from '../../lib/ask/schema.ts';
import { readReply } from '../../lib/ask/loop.ts';
import { parseTrip, setBriefField, mergeAiQuestions } from '../../src/intake/parse.js';
import { noFlightsQuestion, noFlightsFact } from '../../src/curation/airport.js';
import { askAsOf } from '../../src/curation/ask-as.js';
import { askPopupHtml } from '../../src/ui/ask-popup.js';
import { data } from './helpers.ts';

const DAY = '2026-11-16';
// What the AI now returns for Zaragoza (shape as filled by the template; ranks and reasons are the AI's).
const ZARAGOZA = {
  found: true, ask: '', name: 'Zaragoza', country: 'ES', own_airport: true, airport: 'ZAZ', airport_city: 'Zaragoza', search_code: '', airport_tz: 'Europe/Madrid', airport_lat: 41.6662, airport_lng: -1.0415,
  ground_minutes: 0, ground_mode: 'none', airport_why: '', airports_ask_as: 'popup',
  other_airports: [
    { airport: 'MAD', city: 'Madrid', country: 'ES', tz: 'Europe/Madrid', lat: 40.4936, lng: -3.5668, minutes: 90, mode: 'train', why: 'closer by AVE high-speed train; many long-haul flights' },
    { airport: 'BCN', city: 'Barcelona', country: 'ES', tz: 'Europe/Madrid', lat: 41.2974, lng: 2.0833, minutes: 120, mode: 'train', why: 'big hub, a longer ride' },
  ],
  center: 'Casco Antiguo', center_lat: 41.6561, center_lng: -0.8773, center_aliases: [], areas: [{ name: 'Casco Antiguo', lat: 41.6561, lng: -0.8773 }], aliases: ['zaragoza'], region: 'Europe',
};
const withZaragoza = (raw: any = ZARAGOZA) => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(raw, 'Zaragoza');
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { ZAZ: c.airport, ...placeAirports(c.city) } });
  return d;
};
const nfQ = (b: any) => b.questions.find((x: any) => String(x.ai || '').startsWith('airport_nf'));
beforeEach(() => resetLearnedForTests());

test('the lookup template ranks the other airports for a traveler from far away, with a realistic ride and a reason', () => {
  const p: any = citySchema().properties;
  assert.match(p.other_airports.description, /Ranked best-first for a traveler flying in from far away/);
  assert.match(p.other_airports.items.properties.minutes.description, /high-speed train/);
  assert.match(p.other_airports.items.properties.why.description, /compared with the others/);
  assert.deepEqual(p.airports_ask_as.enum, ['chat', 'popup']);
  assert.ok(citySchema().required.includes('airports_ask_as') && citySchema().required.includes('airport_why'));
  // Places learned with the older template (Zaragoza, Toulon: alternatives without ranks or reasons) are looked up once more.
  // PLACE-2: and the ones looked up without thinking (v5), once more.
  assert.equal(AIR_V, 6);
  assert.equal(staleLearned({ learned: true, own_airport: true, alt_airports: [{ airport: 'BCN' }], air_v: 4 }), true);
  assert.equal(staleLearned({ learned: true, own_airport: true, alt_airports: [{ airport: 'MAD' }], air_v: 5 }), true);
  assert.equal(staleLearned({ learned: true, own_airport: true, alt_airports: [{ airport: 'MAD' }], air_v: 6 }), false);
  assert.equal(staleLearned({ learned: true, own_airport: true, alt_airports: [], air_v: 5 }), false, 'a place with wide service is not looked up again');
});

test('Zaragoza: no flights to ZAZ asks Madrid first (the AI\'s order), each with its ride and reason; the fare check never reorders', () => {
  const d = withZaragoza();
  assert.equal(d.places.cities.zaragoza.airports_ask_as, 'popup');
  const b0 = parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', d.places, DAY);
  const fact: any = noFlightsFact(b0, d.places, d.airports);
  assert.deepEqual([fact.options.map((o: any) => o.airport), fact.ask_as], [['MAD', 'BCN'], 'popup']);
  // The server's fact-checked copy: Barcelona has cached fares, Madrid none; still Madrid first.
  let b = setBriefField(b0, 'no_flights', ['ZAZ'], d.places);
  b = setBriefField(b, 'airport_options', fact.options.map((o: any) => ({ ...o, fares: o.airport === 'BCN' ? 9 : 0 })), d.places);
  const q = nfQ(b);
  assert.equal(q.ask_as, 'popup');
  assert.equal(q.title, 'No flights to Zaragoza (ZAZ)');
  assert.deepEqual(q.options.map((o: any) => o.label), ['Madrid (MAD) · 1h 30m', 'Barcelona (BCN) · 2h']);
  assert.deepEqual(q.options.map((o: any) => o.detail), ['By train · closer by AVE high-speed train; many long-haul flights', 'By train · big hub, a longer ride; fares seen from your city']);
  assert.match(q.text, /best first: Madrid \(MAD\), about 1h 30m by train \(closer by AVE/);
  // No ask_as from the AI (a place learned before): asked in the chat, as before.
  const old = withZaragoza({ ...ZARAGOZA, airports_ask_as: undefined });
  assert.equal(nfQ(setBriefField(parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', old.places, DAY), 'no_flights', ['ZAZ'], old.places)).ask_as, 'chat');
});

test('the trip reading\'s questions carry the AI\'s ask_as onto the question asked (its own or the code\'s for the same thing)', () => {
  // STUCK-1: the reading's questions now carry ask_as (a live reading with 59 properties was accepted, 2026-12-07).
  assert.deepEqual((readingSchema(data.places) as any).properties.questions.items.properties.ask_as.enum, ['chat', 'popup']);
  const b: any = {};
  applyQuestionsReading(b, { questions: [{ id: 'budget', ask: 'Any budget?', ask_as: 'popup' }, { id: 'cabin', ask: 'Which cabin?', ask_as: 'chat' }, { id: 'walk', ask: 'Walk?', ask_as: 'nonsense' }] });
  assert.deepEqual(b.ai_questions, [{ id: 'budget', ask: 'Any budget?', ask_as: 'popup' }, { id: 'cabin', ask: 'Which cabin?' }, { id: 'walk', ask: 'Walk?' }]);
  const brief = parseTrip('Seattle to Lisbon, March 3 to 10 2027, 2 adults', data.places, DAY);
  const merged = mergeAiQuestions([], { ...brief, ai_questions: b.ai_questions });
  assert.deepEqual(merged.map((q: any) => [q.id, q.ask_as || 'chat']), [['ai:budget', 'popup'], ['ai:cabin', 'chat'], ['ai:walk', 'chat']]);
  assert.deepEqual([askAsOf('popup'), askAsOf('POPUP'), askAsOf(undefined)], ['popup', 'chat', 'chat']);
});

test('the chat\'s reply carries ask_as (types only)', () => {
  assert.deepEqual((askReplySchema({ onePage: true }) as any).properties.ask_as.enum, ['chat', 'popup']);
  const r = readReply(JSON.stringify({ parts: [{ text: 'No flights came back. Try Madrid?', source: 'trip' }], cites: [], change_said: 'none', heard: 'other', choices: ['Madrid', 'Barcelona'], place_asked: '', versions_said: [], ask_as: 'popup' }));
  assert.equal(r!.ask_as, 'popup');
  const c = readReply(JSON.stringify({ parts: [{ text: 'Sure.', source: 'trip' }], cites: [], change_said: 'none', ask_as: 'maybe' }));
  assert.equal(c!.ask_as, undefined);
});

test('the one popup: title, one short line, the options best first with their details, an answer in words, Close', () => {
  const html = askPopupHtml({ title: 'No flights to Zaragoza (ZAZ)', lead: 'Pick an airport nearby.', options: [{ label: 'Madrid (MAD) · 1h 30m', detail: 'about 1h 30m by train' }, { label: 'Barcelona <BCN>' }] });
  assert.match(html, /id="aqTitle">No flights to Zaragoza \(ZAZ\)</);
  assert.match(html, /id="aqLead">Pick an airport nearby\.</);
  assert.match(html, /data-aqopt="0"><span class="aqlabel">Madrid \(MAD\) · 1h 30m<\/span><span class="aqdetail">about 1h 30m by train/);
  assert.match(html, /Barcelona &lt;BCN&gt;/, 'escaped');
  assert.match(html, /data-aq="close">Close</);
  assert.match(html, /data-aqfree="1"/);
  assert.match(askPopupHtml({ lead: 'x' }), /id="aqTitle">Before we go on</);
});
