// Decision #65: always 3 options, with caveats. Fixtures and stubs only: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { layoutSchema, layoutInput } from '../../lib/layout.ts';
import { readingSchema } from '../../lib/intake/schema.ts';
import { prefsFromList } from '../../lib/intake/index.ts';
import { checkLayout } from '../../src/curation/layout.js';
import { applyLayoutChoice, upgradeCabin, missCaveat, isNearMiss, defaultOptionOrder } from '../../src/curation/options.js';
import { runMultiCuration, multiLegs } from '../../src/curation/multi.js';
import { comparisonTable, whyText, fewerLine } from '../../src/curation/present.js';
import { multiComparisonTable } from '../../src/curation/present-multi.js';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { makeBrief, nonstop, rawStay, rawFlight, seg, curate, config, places, airports, NOW, TODAY } from '../helpers.js';
import { data, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded } from './helpers.ts';

const walk = (min: number) => ({ to_anchor: { walk_min: min, transit_min: min + 2 } });
const stay = (id: string, nightly: number, stars: number | null, over: any = {}) => rawStay(id, { price: { nightly, taxes_total: 0, fees_per_night: 0 }, stars, ...over });
const walkable = (max = 10) => ({ walkable: { on: true, mark: 'read', max_walk_min: max, said: 'very walkable' } });

// ---- Single city ---------------------------------------------------------------------------

/** Two flights 40 min apart and stays where only the cheapest passes every rule: the strict picker gave 1 plan. */
function oneCityFixture(over: any = {}) {
  const b = makeBrief({ toggles: walkable(), ...over });
  const flights = [nonstop('slow', '2027-03-12T10:00', '2027-03-12T18:30', { fare: { adult: 300 } }), nonstop('quick', '2027-03-12T10:00', '2027-03-12T17:50', { fare: { adult: 340 } })];
  const stays = [
    stay('base', 100, 4, walk(9)),
    stay('lux', 200, 5, walk(18)), // fails Walkable only: a near miss, shown with its caveat
    stay('cheap-far', 60, 3, walk(25)), // cheaper than everything, but misses Walkable: never Lowest price
  ];
  return { b, r: curate(b, flights, stays) };
}

test('#65: 3 distinct combinations → 3 plans, even when only Lowest price meets every rule; each alternative says its caveats', () => {
  const { b, r } = oneCityFixture();
  assert.equal(r.plans.length, 3);
  assert.deepEqual(r.plans.map((p: any) => [p.key, p.flight.id, p.stay.id]), [['cheapest', 'slow', 'base'], ['fastest', 'quick', 'base'], ['more_comfort', 'slow', 'lux']]);
  assert.deepEqual(r.plans[1].caveats, ['Only 40 m faster, both ways combined']);
  assert.deepEqual(r.plans[2].caveats, ['About 18 min walk to Chiado, over the 10 min you asked']);
  assert.deepEqual(r.plans[2].misses, ['T_walkable']);
  assert.equal(fewerLine(r, config, b), '');
  // The caveat leads the "Good to know" cell; the why line still has a number (AC18).
  const t = comparisonTable(r.plans, { brief: b, airports, config, now: NOW, sample: true, staysFor: r.staysFor });
  assert.match(t.rows.find((x: any) => x.id === 'warnings')!.cells[2].main, /^About 18 min walk to Chiado, over the 10 min you asked/);
  assert.match(whyText(r.plans[1], b, airports), /^\+\$80 · 40 m less travel, both ways combined · same stay$/);
});

test('#65: an offer that fails a check is never Lowest price, and names the check it misses', () => {
  const { r } = oneCityFixture();
  assert.equal(r.plans[0].stay.id, 'base');
  assert.deepEqual(r.plans[0].stay.failures, []);
  for (const o of r.options) if (o.misses.length) assert.ok(o.caveats.length >= o.misses.length, o.key);
  const far = r.options.find((o: any) => o.stay.id === 'cheap-far');
  assert.equal(far, undefined, 'cheap-far is cheaper but never replaces Lowest price, and it is not closer or more comfortable');
  // Facts and safety checks never make a near miss.
  assert.equal(isNearMiss({ failures: ['S4'] }, makeBrief()), false);
  assert.equal(isNearMiss({ failures: ['F3'] }, makeBrief()), false);
  assert.equal(isNearMiss({ failures: ['T_walkable', 'S2'] }, makeBrief()), false);
  assert.equal(isNearMiss({ failures: ['T_walkable'] }, makeBrief({ toggles: { walkable: { on: true, strength: 'hard' } } })), false);
});

test('#65: caveat wording from the offer\'s facts ("1 stop more than you asked", "$620 over your budget")', () => {
  const b = makeBrief({ toggles: { nonstop_only: { on: true, mark: 'read' } } });
  assert.equal(missCaveat('T_nonstop', { stops_max: 1 }, b, config), '1 stop more than you asked');
  const { r } = oneCityFixture({ budget: { amount: 900, mark: 'read' } });
  // Lowest price $1,000 is itself over: every alternative says by how much.
  assert.ok(r.plans.slice(1).every((p: any) => p.caveats.some((c: string) => /^\$\d[\d,]* over your budget$/.test(c))));
  assert.deepEqual(r.plans[2].caveats.at(-1), '$500 over your budget');
});

test('#65: the layout call chooses the 2 alternatives and writes checked caveat lines; with no layout the fixed order stands', () => {
  const { b, r } = oneCityFixture();
  const input = layoutInput(r, b);
  assert.deepEqual(input.plans.map((p: any) => p.key), ['cheapest', ...r.options.filter((o: any) => !o.runner_up).map((o: any) => o.key)]);
  const raw = {
    plans_page: [], compare_rows: [], plan_page: [], emphasis: [],
    alternatives: ['more_comfort', 'cheapest', 'best_located', 'fastest'],
    why_lines: [
      { plan: 'more_comfort', line: 'A 5★ stay', caveat: 'About 18 min walk, a bit over what you asked' },
      { plan: 'fastest', line: 'Quicker', caveat: 'Only 99 m faster' }, // 99 isn't in the summary: dropped
    ],
  };
  const { layout, dropped } = checkLayout(raw, input);
  assert.deepEqual(layout!.alternatives, ['more_comfort', 'fastest'], 'only option keys in the summary (no Best located here), never cheapest');
  assert.deepEqual(layout!.caveat_lines, { more_comfort: 'About 18 min walk, a bit over what you asked' });
  assert.ok(dropped.includes('alternatives:cheapest') && dropped.includes('alternatives:best_located') && dropped.includes('caveat:fastest'));
  const before = r.plans.map((p: any) => p.key);
  applyLayoutChoice(r, layout, b);
  assert.equal(r.plans[0].key, 'cheapest');
  assert.equal(r.plans[1].key, 'more_comfort');
  assert.equal(r.plans[1].caveat_line, 'About 18 min walk, a bit over what you asked');
  assert.equal(r.plans.length, 3);
  assert.deepEqual(before, ['cheapest', 'fastest', 'more_comfort'], 'the fixed order when the call fails');
  assert.deepEqual(defaultOptionOrder(b).slice(0, 3), ['fastest', 'best_located', 'more_comfort']);
});

test('#65: schema sizes: the layout template and the intake template stay within their guards', () => {
  const l = JSON.stringify(layoutSchema()).length;
  assert.ok(l < 5538, `layout schema ${l} chars`);
  const props = (n: any): number => (!n || typeof n !== 'object' ? 0 : (n.properties ? Object.keys(n.properties).length : 0) + Object.values(n).reduce((s: number, v: any) => s + props(v), 0));
  assert.ok(props(layoutSchema()) <= 15, `${props(layoutSchema())} layout properties`);
  assert.ok(JSON.stringify(readingSchema(data.places)).includes('"upgrade"'), 'the upgrade pref is one more enum value, not a new property');
  assert.deepEqual([prefsFromList([{ name: 'upgrade', value: 'true', said: 'comfortable' }]).upgrade_interest, prefsFromList([]).upgrade_interest], [true, false]);
});

// ---- The better-cabin search ------------------------------------------------------------------

const premiumBody = () => {
  const b = recorded('ignav-sea-lis.json');
  return { ...b, itineraries: b.itineraries.map((it: any) => ({ ...it, cabin_class: 'premium_economy', ignav_id: `${it.ignav_id}-pe`, price: { ...it.price, amount: Math.round(it.price.amount * 1.6) } })) };
};
async function liveSearch(brief: any) {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const routes = providerRoutes().map((r) => (r.match('https://ignav.com/api/fares/round-trip', {})
    ? { match: r.match, respond: (u: string, init: any) => (JSON.parse(init.body).cabin_class === 'premium_economy' ? { body: premiumBody() } : r.respond(u, init)) }
    : r));
  const f = fakeFetch(routes);
  const events: SearchEvent[] = [];
  let n = 0;
  await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + (n++), newId: () => 'run-1' }, (e) => events.push(e));
  return { calls: f.calls, budget, run: await store.getRun('run-1'), result: (events.find((e) => e.type === 'result') as any)?.result };
}
const ignavSearches = (calls: any[]) => calls.filter((c) => c.url === 'https://ignav.com/api/fares/round-trip').map((c) => JSON.parse(c.init.body).cabin_class);

test('#65 / #64: no upgrade wish → no extra Ignav search', async () => {
  const { calls, run } = await liveSearch(await lisbonBrief());
  assert.deepEqual(ignavSearches(calls), ['economy'], 'only the live check');
  assert.ok(!run!.steps.some((s: any) => s.step === 'upgrade_flights'));
  assert.equal(upgradeCabin(makeBrief()), null);
  assert.equal(upgradeCabin(makeBrief({ prefs: { upgrade_interest: { value: true }, }, cabin: { value: 'first', mark: 'read' } })), null, 'nothing above first');
});

test('#65 / #64: the reading says the traveler would pay for comfort → exactly 1 extra Ignav search, logged, and a Premium economy option', async () => {
  const b: any = await lisbonBrief();
  b.prefs = { upgrade_interest: { value: true, said: 'comfortable flights', source: 'claude' } };
  const { calls, run, result, budget } = await liveSearch(b);
  assert.deepEqual(ignavSearches(calls).sort(), ['economy', 'premium_economy']);
  assert.equal((await budget.usage()).calls_today.ignav, 2);
  const step: any = run!.steps.find((s: any) => s.step === 'upgrade_flights');
  assert.deepEqual([step.status, step.calls, step.details.cabin], ['done', 1, 'premium_economy']);
  const up = result.options.find((o: any) => o.key === 'upgrade');
  assert.ok(up, 'a better-cabin candidate');
  assert.equal(up.label, 'Premium economy');
  assert.ok(result.plans.some((p: any) => p.key === 'upgrade'), 'shown first among the alternatives when asked for');
  assert.equal(result.plans[0].flight.cabin, undefined, 'Lowest price stays in the cabin asked for');
  assert.equal(result.upgrade.cabin, 'premium_economy');
});

// ---- Two cities: Kamal's trip ------------------------------------------------------------------

const KAMAL = 'from Seattle, to Lisbon and then porto. 3 full days in Lisbon, one transition day to porto, 2 full days in porto, and then back to Seattle. late February, my wife and I. Hotel needs to be luxury and very walkable, close to touristy areas.';
const DATES = { start: '2027-02-20', change: '2027-02-24', end: '2027-02-27' };
const leg = (id: string, fare: number, from: string, dep: string, depTz: string, to: string, arr: string, arrTz: string) =>
  rawFlight(id, [{ segments: [seg(from, dep, depTz, to, arr, arrTz)] }], { fare: { adult: fare, child: fare } });
const oneStop = (id: string, fare: number, from: string, dep: string, depTz: string, via: string, arr1: string, depVia: string, viaTz: string, to: string, arr: string, arrTz: string) =>
  rawFlight(id, [{ segments: [seg(from, dep, depTz, via, arr1, viaTz), seg(via, depVia, viaTz, to, arr, arrTz)] }], { fare: { adult: fare, child: fare } });

test('#65: Kamal\'s 2-city text shape → Lowest price, More comfort (per city) and Fewer stops, each with caveats where they miss', () => {
  // What the Claude reading gives for his words (the keyword fallback doesn't read two cities from this text).
  let b: any = parseTrip('Seattle to Lisbon and Porto, Feb 20 – 27, 2 adults, luxury hotel', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  b = { ...b, text: KAMAL, toggles: { ...b.toggles, ...walkable() } };
  assert.deepEqual([b.toggles.hotel_class.min_stars, b.travelers.adults], [4, 2]);
  const OUT = [
    oneStop('O1', 700, 'SEA', '2027-02-20T07:00', '-08:00', 'JFK', '2027-02-20T15:00', '2027-02-20T17:00', '-05:00', 'LIS', '2027-02-21T07:30', '+00:00'),
    leg('O0', 900, 'SEA', '2027-02-20T12:00', '-08:00', 'LIS', '2027-02-21T08:00', '+00:00'),
  ];
  const BETWEEN = [leg('M0', 80, 'LIS', '2027-02-24T10:00', '+00:00', 'OPO', '2027-02-24T11:00', '+00:00')];
  const HOME = [leg('H0', 650, 'OPO', '2027-02-27T09:00', '+00:00', 'SEA', '2027-02-27T15:00', '-08:00')];
  const lisbon = () => [stay('L4', 220, 4, walk(8)), stay('L5', 380, 5, walk(14))]; // the 5★ misses "very walkable"
  const porto = () => [stay('P4', 180, 4, walk(9)), stay('P5', 300, 5, walk(6))];
  const legs = multiLegs(b, DATES).map((l: any, i: number) => ({ ...l, raws: [OUT, BETWEEN, HOME][i] }));
  const r: any = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates: DATES, legs, cityStays: (c: string) => (c === 'lisbon' ? lisbon() : porto()), maxWindows: 2 });
  assert.deepEqual(r.plans.map((p: any) => p.key), ['cheapest', 'more_comfort', 'fewer_stops']);
  const [low, comfort, stops] = r.plans;
  assert.deepEqual([low.flights.map((f: any) => f.id), low.stays.map((s: any) => s.id)], [['O1', 'M0', 'H0'], ['L4', 'P4']]);
  assert.deepEqual(low.misses, []);
  assert.deepEqual(comfort.stays.map((s: any) => s.id), ['L5', 'P5']);
  assert.deepEqual(comfort.caveats, ['Lisbon stay: About 14 min walk to Chiado, over the 10 min you asked']);
  assert.deepEqual([stops.flights[0].id, stops.gain], ['O0', '1 fewer stop, 4 h 30 m less travel']);
  assert.equal(fewerLine(r, config, b), '');
  const t = multiComparisonTable(r.plans, { brief: b, places, airports, config, now: NOW, sample: true, result: r });
  assert.equal(t.columns.length, 3);
  assert.match(t.rows.find((x: any) => x.id === 'why')!.cells[1].main, /^\+\$\d[\d,]* · Lisbon: 5★, 6 min farther from Chiado · Porto: 5★ · same flights$/); // roadmap #2; backlog 5: at most 3 facts, taken in turn per city
  assert.match(t.rows.find((x: any) => x.id === 'warnings')!.cells[1].main, /^Lisbon stay: About 14 min walk/);
});

// ---- Nothing passes every check (rev 00044: SEA → LIS, 11 flights, all failed F3) --------------

const MIXED = 'Mixed airlines, possibly on separate tickets. If one flight runs late, the next may not wait, so confirm with the airline before booking.';
/** SEA → ORD → BOS; `journey` door to door (min), leaving at `startH`; a nonstop home. */
function via(id: string, fare: number, { journey = 600, layover = 90, ticketing = 'single' as string | null, startH = 6 } = {}) {
  const at = (min: number) => { const t = startH * 60 + min; return `2027-03-12T${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  return rawFlight(id, [{ segments: [seg('SEA', at(0), '-05:00', 'ORD', at(240), '-05:00'), seg('ORD', at(240 + layover), '-05:00', 'BOS', at(journey), '-05:00')] },
    { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] }], { ticketing, fare: { adult: fare, child: fare } });
}
const REV44 = () => [
  via('mix-1', 400, { ticketing: null }), via('mix-2', 420, { ticketing: null }), via('mix-3', 450, { ticketing: null }),
  via('mix-long', 380, { ticketing: null, journey: 1000 }), via('mix-night', 390, { ticketing: null, startH: 5 }),
  via('short-1', 300, { layover: 30 }), via('short-2', 310, { layover: 30 }), via('short-3', 320, { layover: 30 }),
  via('long-1', 500, { journey: 1000 }), via('long-2', 510, { journey: 1000 }), via('long-3', 520, { journey: 1000 }),
];

test('#65 rev 00044: 11 flights that all fail (5 mixed airlines, 3 too short, 3 long) → 3 closest plans with caveats and the header, no dead end', () => {
  const b = makeBrief({ travelers: { adults: 1, children: [], mark: 'read', ages_missing: false } });
  const r: any = curate(b, REV44(), [stay('s1', 120, 4), stay('s2', 150, 4)]);
  assert.equal(r.counts.flights.passed, 0);
  assert.equal(r.closest, true);
  assert.deepEqual(r.plans.map((p: any) => [p.key, p.flight.id]), [['cheapest', 'mix-1'], ['close_2', 'mix-2'], ['close_3', 'mix-3']]);
  assert.ok(r.plans.every((p: any) => p.stay.id === 's1' && p.caveats.length >= 1));
  assert.equal(r.plans[0].caveats[0], MIXED);
  assert.ok(!r.plans.some((p: any) => p.flight.id.startsWith('short-')), 'too-short connections stay out (safety)');
  assert.equal(r.dead_end, null);
  assert.equal(fewerLine(r, config, b), 'No plan passes every check. These come closest; each says what it misses.');
  // The mixed-airline caveat leads the Lowest price "Good to know" cell.
  const t = comparisonTable(r.plans, { brief: b, airports, config, now: NOW, sample: true, staysFor: r.staysFor });
  assert.match(t.rows.find((x: any) => x.id === 'warnings')!.cells[0].main, /^Mixed airlines, possibly on separate tickets/);
  // Fewest failures first: a flight missing two checks comes after every flight missing one.
  const r2: any = curate(b, [...REV44().filter((f: any) => !f.id.startsWith('mix-') || f.id === 'mix-1'), via('mix-long-night', 200, { ticketing: null, journey: 1000, startH: 5 })], [stay('s1', 120, 4)]);
  assert.deepEqual(r2.plans.map((p: any) => p.flight.id), ['mix-1', 'long-1', 'long-2']);
});

test('#65 rev 00044 + NOPLAN-1: only too-short connections → shown as the only flights found, the dead end stays; mixed airlines is an alternative (never Lowest price) when a plan passes', () => {
  const b = makeBrief();
  const dead: any = curate(b, REV44().filter((f: any) => f.id.startsWith('short-')), [stay('s1', 120, 4)]);
  assert.deepEqual([dead.closest, dead.only_found, dead.blocking.check], [true, true, 'F3']);
  assert.ok(dead.plans[0].caveats.some((c: string) => /Short connection/.test(c)) && dead.dead_end);
  const ok: any = curate(b, [via('single', 500, { journey: 900 }), via('mix-fast', 300, { ticketing: null, journey: 600 })], [stay('s1', 120, 4)]);
  assert.equal(ok.plans[0].flight.id, 'single');
  const mix = ok.plans.find((p: any) => p.flight.id === 'mix-fast');
  assert.ok(mix && mix.key !== 'cheapest');
  assert.ok(mix.caveats.includes(MIXED));
  assert.deepEqual(mix.misses, ['F3']);
});
