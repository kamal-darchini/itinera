// AI-composed pages, phase 1 (decision #59, docs/specs/ai-pages.md, AP1–AP5).
// Every Haiku reply here is a stub: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { composeLayout, buildLayoutRequest, layoutInput, layoutSchema, LAYOUT_TIMEOUT_MS } from '../../lib/layout.ts';
import { checkLayout, layoutRows, layoutSections, numbersIn } from '../../src/curation/layout.js';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, never } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const isLayoutCall = (u: string, init: any) => u === ANTHROPIC && String(init?.body || '').includes('compare_rows');
const haikuReply = (plan: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(plan) }], usage: { input_tokens: 1200, output_tokens: 150 }, stop_reason: 'end_turn' } });

// T1-style reply: "luxury, very walkable" → lead with the stay and the walk.
const STAY_LED = {
  plans_page: ['lead', 'compare_table', 'notes', 'how_we_picked'],
  compare_rows: ['stay', 'class', 'reviews', 'total', 'flight', 'prices'],
  plan_page: ['why', 'stays', 'journey', 'flight_timeline', 'breakdown', 'book'],
  emphasis: ['walk', 'class'],
  why_lines: [{ plan: 'cheapest', line: 'The lowest total, $3,008, with a stay near the center' }, { plan: 'fastest', line: 'Shorter flights for $3,090' }],
};

async function search(settings: any, layoutRoute: any, extra: any = {}) {
  const { budget, store } = budgetFor(settings);
  const routes = [layoutRoute, ...providerRoutes().filter((r) => !r.match(ANTHROPIC, {}))].filter(Boolean);
  const f = fakeFetch(routes);
  const events: SearchEvent[] = [];
  let n = 0;
  await runSearch(await lisbonBrief(), { layout: extra.layout }, {
    settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data,
    now: () => NOW + (n++), newId: () => 'run-1',
  }, (e) => events.push(e));
  // Polish 3: the plans come first; a layout, when there is one, follows with the re-chosen plans.
  const first = (events.find((e) => e.type === 'result') as any)?.result;
  const result = (events.find((e) => e.type === 'layout') as any)?.result || first;
  return { calls: f.calls, store, budget, result, first, events, run: await store.getRun('run-1') };
}

const ROWS = ['total', 'why', 'flight', 'bags', 'stay', 'class', 'reviews', 'cancel', 'warnings', 'prices']
  .map((id) => ({ id, label: id, cells: [{ main: `${id} A` }, { main: `${id} B` }] }));

// ---- AP1 -------------------------------------------------------------------------
test('AP1: switch off → no Haiku layout call, no layout on the result or in the run log; the renderer returns today\'s order', async () => {
  const { calls, result, run } = await search(liveSettings(), null);
  assert.equal(calls.filter((c) => c.url === ANTHROPIC).length, 0);
  assert.equal('layout' in result, false);
  assert.equal(run!.layout, undefined);
  assert.equal(readSettings({}).aiLayout, false);
  assert.equal(readSettings({ ITINERA_AI_LAYOUT: 'yes' }).aiLayout, false, 'only exactly "true" turns it on');
  const same = layoutRows(ROWS, null);
  assert.equal(same.rows, ROWS, 'the very same rows, untouched');
  assert.deepEqual(same.more, []);
  assert.deepEqual(layoutSections(null, 'plans_page'), ['notes', 'compare_table', 'how_we_picked']);
  assert.deepEqual(layoutSections(null, 'plan_page'), ['why', 'journey', 'flight_timeline', 'stays', 'breakdown', 'book']);
});

test('AP1: the request override `layout: "ai"` is ignored while paid calls are off (zero network calls)', async () => {
  const s = readSettings({ ITINERA_AI_LAYOUT: 'true', ANTHROPIC_API_KEY: 'k', TRAVELPAYOUTS_TOKEN: 'k', IGNAV_API_KEY: 'k', LITEAPI_KEY: 'k' });
  const { calls, result, run } = await search(s, never, { layout: 'ai' });
  assert.equal(calls.length, 0);
  assert.equal('layout' in result, false);
  assert.equal(run!.layout, undefined);
});

// ---- Polish 3: plans don't wait for the layout ---------------------------------------
test('P3: the plans are sent before the layout call; the layout follows as its own event; the run log has result_ms', async () => {
  const { calls, first, events, run } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => haikuReply(STAY_LED) });
  const types = events.map((e) => e.type).filter((t) => t !== 'step');
  // North-star #6, part 2: the first flights go out before the plans (code only, no call).
  assert.deepEqual(types, ['flights', 'result', 'layout']);
  assert.equal('layout' in first, false, 'the first result is the default layout');
  const lay: any = events.find((e) => e.type === 'layout');
  assert.equal(lay.run_id, 'run-1');
  assert.deepEqual(lay.layout.compare_rows, ['stay', 'class', 'reviews', 'total', 'flight', 'prices']);
  assert.deepEqual(lay.result.layout, lay.layout);
  assert.equal(calls.filter((c) => isLayoutCall(c.url, c.init)).length, 1); // HOTEL-1: the stories call (lib/hotel-stories.ts) is counted on its own
  assert.equal(typeof run!.result_ms, 'number');
  assert.ok(run!.result_ms! <= run!.ms!, 'the plans went out before the run finished');
  assert.equal(run!.status, 'done');
});

test('P3: a failed layout call sends no layout event; the plans stand as sent', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const { events, run } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => ({ status: 500, body: { error: { type: 'api_error', message: 'x' } } }) });
    assert.deepEqual(events.map((e) => e.type).filter((t) => t !== 'step' && t !== 'flights'), ['result']);
    assert.equal(run!.layout!.source, 'default');
  } finally { console.warn = warn; }
});

// ---- AP2 -------------------------------------------------------------------------
test('AP2: switch on → one Haiku call; the checked plan is on the result and in the run log (source ai, plan, ms, usd)', async () => {
  const { calls, result, run } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => haikuReply(STAY_LED) });
  assert.equal(calls.filter((c) => isLayoutCall(c.url, c.init)).length, 1); // HOTEL-1: the stories call (lib/hotel-stories.ts) is counted on its own
  assert.deepEqual(result.layout.compare_rows, ['stay', 'class', 'reviews', 'total', 'flight', 'prices']);
  assert.deepEqual(result.layout.emphasis, ['walk', 'class']);
  assert.deepEqual(result.layout.why_lines, { cheapest: 'The lowest total, $3,008, with a stay near the center', fastest: 'Shorter flights for $3,090' });
  assert.equal(run!.layout!.source, 'ai');
  assert.deepEqual(run!.layout!.plan, result.layout);
  assert.ok(run!.layout!.usd > 0 && run!.layout!.ms >= 0);
});

test('AP2: the request override `layout: "ai"` asks for it with the switch off (paid calls on)', async () => {
  const { calls, result } = await search(liveSettings(), { match: isLayoutCall, respond: () => haikuReply(STAY_LED) }, { layout: 'ai' });
  assert.equal(calls.filter((c) => isLayoutCall(c.url, c.init)).length, 1); // HOTEL-1: the stories call (lib/hotel-stories.ts) is counted on its own
  assert.equal(result.layout.plans_page[0], 'lead');
});

test('AP2: rows render in the plan\'s order, unlisted rows under "More details"; Total and Prices checked always present; emphasis and why lines applied', () => {
  const { layout } = checkLayout(STAY_LED, { plans: [{ key: 'cheapest', total: 3008 }, { key: 'fastest', total: 3090 }] });
  const out = layoutRows(ROWS, layout, ['cheapest', 'fastest']);
  // Decision #68 (P4-3): Total stays first; the AI orders the rest.
  assert.deepEqual(out.rows.map((r: any) => r.id), ['total', 'stay', 'class', 'reviews', 'flight', 'prices']);
  assert.deepEqual(out.more.map((r: any) => r.id), ['why', 'bags', 'cancel', 'warnings']);
  assert.deepEqual(out.rows.filter((r: any) => r.emph).map((r: any) => r.id), ['stay', 'class'], 'walk highlights the Stay row');
  assert.deepEqual(out.more[0].cells.map((c: any) => c.main), ['The lowest total, $3,008, with a stay near the center', 'Shorter flights for $3,090']);
  // A plan that lists only the flight still gets Total (first) and Prices checked (last).
  const thin = layoutRows(ROWS, checkLayout({ ...STAY_LED, compare_rows: ['flight'] }, { plans: [] }).layout);
  assert.deepEqual(thin.rows.map((r: any) => r.id), ['total', 'flight', 'prices']);
  // 2-city rows: "flight" covers flight:0 / flight:1, "stay" covers stay:0 / stay:1.
  const multi = ['total', 'flight:0', 'flight:1', 'stay:0', 'stay:1', 'prices'].map((id) => ({ id, label: id, cells: [] }));
  assert.deepEqual(layoutRows(multi, checkLayout({ ...STAY_LED, compare_rows: ['stay', 'flight'] }, { plans: [] }).layout).rows.map((r: any) => r.id),
    ['total', 'stay:0', 'stay:1', 'flight:0', 'flight:1', 'prices']);
  // Sections: the plan's order, Plan page parts never hidden.
  assert.deepEqual(layoutSections(layout, 'plans_page'), ['lead', 'compare_table', 'notes', 'how_we_picked']);
  // Decision #68 (P4-3): Journey leads the Plan page (after the why line under the title).
  assert.deepEqual(layoutSections({ plan_page: ['flight_timeline'] }, 'plan_page'), ['why', 'journey', 'flight_timeline', 'breakdown', 'book', 'stays']);
  assert.deepEqual(layoutSections({ plan_page: ['stays', 'journey', 'flight_timeline'] }, 'plan_page'), ['why', 'journey', 'stays', 'flight_timeline', 'breakdown', 'book']);
});

// ---- AP3 -------------------------------------------------------------------------
test('AP3: required blocks come back, unknown ids are ignored, a why line with a made-up number is dropped', () => {
  const summary = { plans: [{ key: 'cheapest', total: 3008, flight: { stops: 1, out: '12 h 30 m' }, stay: { walk_min: 9, stars: 4, reviews: { score10: 8.7, count: 1204 } } }, { key: 'fastest', total: 3090 }] };
  const { layout, dropped } = checkLayout({
    plans_page: ['cards', 'lead', 'hero_banner', 'lead'],
    compare_rows: ['class', 'stay', 'secret_row'],
    plan_page: ['stays', 'why'],
    emphasis: ['walk', 'class', 'layover', 'total', 'zzz'],
    why_lines: [
      { plan: 'cheapest', line: 'A 4-star stay, about 9 min walk, rated 8.7 by 1,204 guests, 1 stop, 12 h 30 m out' },
      { plan: 'fastest', line: 'Saves $200 on the flight' }, // $200 is not in the summary
      { plan: 'ghost', line: 'Not a plan' },
    ],
  }, summary);
  assert.deepEqual((layout as any).plans_page, ['lead', 'notes', 'compare_table', 'how_we_picked'], 'cards waits for phase 2; required sections back in their default places');
  assert.deepEqual((layout as any).compare_rows, ['total', 'class', 'stay', 'prices']);
  assert.deepEqual((layout as any).plan_page, ['stays', 'why', 'breakdown', 'book']);
  assert.deepEqual((layout as any).emphasis, ['walk', 'class', 'layover'], 'at most 3');
  assert.deepEqual(Object.keys((layout as any).why_lines), ['cheapest']);
  for (const d of ['plans_page:cards', 'plans_page:hero_banner', 'compare_rows:secret_row', 'emphasis:zzz', 'why_lines:fastest', 'why_lines:ghost']) assert.ok(dropped.includes(d), d);
  assert.deepEqual(numbersIn('$3,008 total, 8.7/10, 12 h'), [3008, 8.7, 10, 12]);
  assert.equal(checkLayout('nope', summary).layout, null);
  assert.equal(checkLayout([], summary).layout, null);
});

// ---- AP4 -------------------------------------------------------------------------
test('AP4: an error from the API → no layout (today\'s page); the run log says source "default" with the reason', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { result, run } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => ({ status: 500, body: { type: 'error', error: { type: 'api_error', message: 'x' } } }) });
    assert.equal('layout' in result, false);
    assert.deepEqual([run!.layout!.source, run!.layout!.plan, run!.layout!.reason], ['default', null, 'http_500']);
  } finally { console.warn = warn; }
  // Bad JSON and a cut-off reply fall back too.
  const bad = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => ({ body: { content: [{ type: 'text', text: '{oops' }], usage: { input_tokens: 10, output_tokens: 5 } } }) });
  assert.deepEqual(['layout' in bad.result, bad.run!.layout!.source, bad.run!.layout!.reason], [false, 'default', 'invalid_json']);
  const cut = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => ({ body: { content: [{ type: 'text', text: '{}' }], stop_reason: 'max_tokens', usage: { input_tokens: 10, output_tokens: 600 } } }) });
  assert.deepEqual([cut.run!.layout!.source, cut.run!.layout!.reason], ['default', 'incomplete_output']);
});

test('AP4: a reply slower than the timeout → source "default", reason "timeout", and the reservation is released (the call is not billed)', async () => {
  assert.equal(LAYOUT_TIMEOUT_MS, 15000);
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const slow = fakeFetch([{ match: () => true, respond: (_u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))) }]);
  const result = { plans: [{ key: 'cheapest', label: 'Lowest price', total: 100, flight: { directions: [], stops_max: 0, airline: 'X' }, stay: { name: 'S', review: null, cancellation: { free: false } } }] };
  const out = await composeLayout(result, { text: 'x' }, { settings, budget, fetch: slow.fn as any, timeoutMs: 30 });
  assert.equal(out.layout, null);
  assert.deepEqual([out.log.source, out.log.reason, out.log.usd], ['default', 'timeout', 0]);
  assert.equal((await budget.usage()).llm_usd_today, 0);
});

// ---- AP5 -------------------------------------------------------------------------
function limits(schema: any) {
  let unions = 0;
  let props = 0;
  let optional = 0;
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (Array.isArray(n.anyOf) || Array.isArray(n.oneOf) || Array.isArray(n.type)) unions += 1;
    if (n.properties) {
      props += Object.keys(n.properties).length;
      const req = new Set(n.required || []);
      optional += Object.keys(n.properties).filter((k) => !req.has(k)).length;
      if (n.additionalProperties !== false) unions += 100; // every object must be closed
    }
    for (const v of Object.values(n)) walk(v);
  };
  walk(schema);
  return { unions, props, optional, len: JSON.stringify(schema).length };
}

test('AP5: the layout schema we send stays small (≤ 8 unions, ≤ 15 properties, none optional, every object closed)', () => {
  const sent = buildLayoutRequest({ trip: {}, plans: [] }, liveSettings()).output_config.format.schema;
  assert.deepEqual(sent, layoutSchema());
  const l = limits(sent);
  assert.ok(l.unions <= 8, `${l.unions} unions`);
  assert.ok(l.props <= 15, `${l.props} properties`);
  assert.equal(l.optional, 0);
  assert.ok(l.len < 5538, `serialized ${l.len} chars (rev 00023 intake schema, the last one accepted, was 5,538)`);
});

test('AP5: one Haiku call per search, counted by the cost guard (daily spend and the run\'s own cost)', async () => {
  const { calls, budget, run } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => haikuReply(STAY_LED) });
  assert.equal(calls.filter((c) => isLayoutCall(c.url, c.init)).length, 1); // HOTEL-1: the stories call (lib/hotel-stories.ts) is counted on its own
  const u = await budget.usage();
  assert.ok(u.llm_usd_today > 0 && u.llm_usd_today < 0.003, `$${u.llm_usd_today}`);
  assert.equal((run as any).cost.calls.anthropic, 2); // the layout, and HOTEL-1's one call for the hotels never judged before
  assert.equal(u.searches_today, 1);
  // Over the daily Anthropic cap: no call, default layout.
  const capped = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true', ITINERA_LLM_USD_PER_DAY: '0' }), { match: isLayoutCall, respond: () => haikuReply(STAY_LED) });
  assert.equal(capped.calls.filter((c) => c.url === ANTHROPIC).length, 0);
  assert.equal(capped.run!.layout!.source, 'default');
});

test('AP5: the model sees the brief and a compact plan summary, never raw provider data or prices beyond the totals', async () => {
  const { calls } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: () => haikuReply(STAY_LED) });
  const req = JSON.parse(calls.find((c) => c.url === ANTHROPIC)!.init.body);
  const input = JSON.parse(req.messages[0].content);
  assert.deepEqual(Object.keys(input), ['trip', 'plans', 'multi', 'hotels']);
  // Roadmap #9 + "Stays with a story": the hotels shown, then the category candidates, by id and name, with the
  // district or address, the source's type and a short plain excerpt of its own description; the first 12 are shown.
  // LAYOUT-1: one city's name is said once (trip.cities), not on every hotel; the reply names hotels by id.
  assert.ok(input.hotels.length >= 1 && input.hotels.length <= 30);
  assert.ok(input.hotels.every((h: any, i: number) => Object.keys(h).join() === 'id,name,area,type,about,shown' && h.id === `h${i + 1}`));
  assert.deepEqual(input.trip.cities, ['lisbon']);
  assert.ok(input.hotels.every((h: any) => h.about === null || (h.about.length <= 241 && !/[<>]/.test(h.about))));
  assert.deepEqual(input.hotels.map((h: any) => h.shown), input.hotels.map((_: any, i: number) => i < 12));
  // Decision #65: Lowest price plus every candidate alternative, with its caveats, for the model to choose 2.
  assert.deepEqual(input.plans.map((p: any) => [p.key, p.total]), [['cheapest', '$3,008'], ['fastest', '$3,090'], ['free_cancel', '$3,060']], 'totals are pre-formatted so the model copies them');
  assert.ok(input.plans.every((p: any) => Array.isArray(p.caveats)));
  assert.deepEqual(Object.keys(input.plans[0].flight), ['airline', 'stops', 'out', 'back', 'longest_layover', 'overnight']);
  assert.doesNotMatch(req.messages[0].content, /price_total|booking|https?:/);
  assert.equal(req.max_tokens, 2000, 'the reply alone: thinking is off (LAYOUT-1)');
  assert.equal(typeof layoutInput, 'function');
});

// ---- Roadmap #24: transfer notes on the same call -----------------------------------------------
test('#24: the layout call asks for transfer words (merged into area_notes); the model sees the arrival airport; digits, long lines and unknown hotels are dropped', async () => {
  const schema: any = layoutSchema();
  assert.ok(!('transfer_notes' in schema.properties), 'merged into area_notes (schema cap)');
  assert.deepEqual(schema.properties.area_notes.items.required, ['hotel', 'words', 'transfer', 'story']);
  assert.match(schema.properties.area_notes.description, /No numbers/);
  let hotel = '';
  const item = (h: string, transfer: string) => ({ hotel: h, words: '', transfer, story: '' });
  const reply = (input: any) => {
    hotel = input.hotels[0].name;
    return { ...STAY_LED, area_notes: [
      item(hotel, 'Most visitors take the metro or a taxi.'),
      item(input.hotels[1]?.name || 'x', 'bus 744 or a taxi'), // a digit: dropped
      item(input.hotels[2]?.name || 'y', 'the airport shuttle and then a long walk up the hill past the castle walls'), // too long
      item('Not a hotel we showed', 'a taxi'),
    ] };
  };
  const { calls, result, run } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: (_u: string, init: any) => haikuReply(reply(JSON.parse(JSON.parse(init.body).messages[0].content))) });
  const input = JSON.parse(JSON.parse(calls.find((c) => c.url === ANTHROPIC)!.init.body).messages[0].content);
  assert.deepEqual(input.trip.arrive, ['LIS']);
  assert.deepEqual(result.layout.transfer_notes, { [hotel]: 'the metro or a taxi' }, 'lead-in trimmed, first word lower-cased, the rest dropped');
  assert.ok((run!.layout as any).dropped.some((d: string) => d.startsWith('transfer:')));
  // checkLayout on its own: no reply field → an empty map (the page shows the distance only).
  assert.deepEqual(checkLayout({}, { plans: [], hotels: [] }).layout!.transfer_notes, {});
  assert.deepEqual(checkLayout({ area_notes: [{ hotel: 'H', words: 'quiet', transfer: 'the 2nd metro line', story: '' }] }, { plans: [], hotels: [{ name: 'H' }] }).layout!.transfer_notes, {});
});

// ---- "Stays with a story" (Kamal): one more part of each area_notes item -----------------------
test('Story: the schema stays in its limits; the model sees each hotel\'s own description excerpt and type, up to 30 hotels', async () => {
  const schema: any = layoutSchema();
  assert.equal(schema.properties.area_notes.items.properties.story.type, 'string');
  assert.match(schema.properties.area_notes.items.properties.story.description, /UNESCO/);
  assert.ok(schema.properties.emphasis.items.enum.includes('story'));
  const long = `<p>Housed in a <b>former 18th-century convent</b> &amp; cloister.</p> ${'Quiet rooms around a garden. '.repeat(20)}`;
  const stay = (i: number, extra: any = {}) => ({ id: `s${i}`, name: `H${i}`, area: 'Alfama', total: 500 + i, stars: 4, type: 'Hotel', review: { score10: 8, count: 100 }, failures: [], description: i === 0 ? long : null, ...extra });
  const result: any = {
    plans: [{ key: 'cheapest', label: 'Lowest price', total: 900, flight: { directions: [], stops_max: 0, airline: 'X' }, stay: stay(0) }],
    hotels: [stay(1)],
    flights: [{ stay_window: { key: 'w1' } }, { stay_window: { key: 'w1' } }],
    staysFor: () => Array.from({ length: 40 }, (_, i) => stay(i, i === 39 ? { failures: ['S1'] } : {})),
  };
  const input: any = layoutInput(result, { text: 'a historic hotel in Lisbon' });
  assert.equal(input.hotels.length, 30);
  assert.deepEqual(input.hotels.slice(0, 2).map((h: any) => h.name), ['H0', 'H1'], 'the plan stays and the hotel list lead');
  assert.ok(!input.hotels.some((h: any) => h.name === 'H39'), 'a stay failing a check is not a candidate');
  assert.equal(input.hotels[0].type, 'Hotel');
  assert.match(input.hotels[0].about, /^Housed in a former 18th-century convent & cloister\. Quiet rooms/);
  assert.ok(input.hotels[0].about.length <= 241 && input.hotels[0].about.endsWith('…'));
  assert.equal(input.hotels[1].about, null);
  assert.equal(input.hotels.filter((h: any) => h.shown).length, 12);
  // The input stays compact: 30 hotels with excerpts, well under 20,000 characters.
  assert.ok(JSON.stringify(input).length < 20000, `${JSON.stringify(input).length} chars`);
});

test('Story: checked like the other notes: digits or a long phrase dropped, the area and transfer parts kept; unknown hotels ignored', () => {
  const summary = { plans: [{ key: 'cheapest' }], hotels: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] };
  const { layout, dropped } = checkLayout({
    emphasis: ['story', 'walk'],
    area_notes: [
      { hotel: 'A', words: 'old town, hilly', transfer: 'the metro or a taxi', story: 'Former royal palace.' },
      { hotel: 'B', words: 'riverside', transfer: 'a taxi', story: '18th-century palace' }, // a digit: only the story goes
      { hotel: 'C', words: '', transfer: '', story: 'x'.repeat(60) }, // too long
      { hotel: 'D', words: '', transfer: '', story: '' },
      { hotel: 'Z', words: 'x', transfer: 'y', story: 'a castle' },
    ],
  }, summary);
  assert.deepEqual(layout!.stories, { A: 'Former royal palace' });
  assert.deepEqual(layout!.area_notes, { A: 'Old town, hilly', B: 'Riverside' });
  assert.deepEqual(layout!.transfer_notes, { A: 'the metro or a taxi', B: 'a taxi' });
  assert.deepEqual(layout!.emphasis, ['story', 'walk']);
  assert.ok(dropped.includes('story:B') && dropped.includes('story:C'));
  assert.deepEqual(checkLayout({}, summary).layout!.stories, {});
  // The 'story' emphasis lights the Stay row.
  const out = layoutRows(ROWS, checkLayout({ emphasis: ['story'], compare_rows: ['stay'] }, summary).layout);
  assert.deepEqual(out.rows.filter((r: any) => r.emph).map((r: any) => r.id), ['stay']);
});

test('Story: a stubbed layout reply through the real search carries the stories on the late layout event', async () => {
  let names: string[] = [];
  const reply = (input: any) => {
    names = input.hotels.slice(0, 2).map((h: any) => h.name);
    return { ...STAY_LED, area_notes: names.map((hotel, i) => ({ hotel, words: '', transfer: '', story: ['built in 1755', 'in a UNESCO-listed old town'][i] })) };
  };
  const { result, run } = await search(liveSettings({ ITINERA_AI_LAYOUT: 'true' }), { match: isLayoutCall, respond: (_u: string, init: any) => haikuReply(reply(JSON.parse(JSON.parse(init.body).messages[0].content))) });
  assert.equal(names.length, 2);
  assert.deepEqual(result.layout.stories, { [names[1]]: 'in a UNESCO-listed old town' }, 'the one with a year is dropped');
  assert.ok((run!.layout as any).dropped.some((d: string) => d.startsWith('story:')));
});
