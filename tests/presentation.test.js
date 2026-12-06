// What the traveler sees: tables, labels, links, journey, swaps, booking (spec R7–R15, §4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  comparisonTable, flightTable, stayTable, bookRows, breakdownRows, howWePicked, planWarnings, bagsText, noteText,
  R13_LABEL, BOOK_NOTE, FOOTER_NOTE, TOTALS_NOTE, whyText,
} from '../src/curation/present.js';
import { priceLabel, viewLink, bannedWords, SAMPLE_LABEL } from '../src/curation/labels.js';
import { swapOptions, swapPart } from '../src/curation/pick.js';
import { leaveHomeTime, journeyRows } from '../src/curation/journey.js';
import { normalizeFlight, normalizeStay } from '../src/curation/normalize.js';
import { fmtDuration } from '../src/curation/time.js';
import {
  config, airports, offers, NOW, makeBrief, rawFlight, rawStay, seg, nonstop, curate, runSample,
  LISBON_TEXT, LISBON_DATES, MEXICO_TEXT, MEXICO_DATES,
} from './helpers.js';

const lisbon = () => runSample(LISBON_TEXT, LISBON_DATES);
const mexico = () => runSample(MEXICO_TEXT, MEXICO_DATES);

test('AC5: after a fixture search every offer has all §5 fields, each a value or "missing"', () => {
  const { result } = lisbon();
  const present = (v) => v !== undefined && v !== null;
  for (const f of result.flights) {
    for (const k of ['source', 'price_type', 'retrieved_at', 'expires_at', 'currency', 'item_url', 'search_url', 'carrier_type', 'ticketing']) {
      assert.ok(present(f[k]), `${f.id}.${k}`);
    }
    assert.ok(present(f.fare_per_traveler.adult) && present(f.fare_per_traveler.child), `${f.id} fares`);
    assert.ok(present(f.bag_fees.carry_on) && present(f.bag_fees.checked), `${f.id} bag fees`);
    for (const d of f.directions) {
      for (const s of d.segments) for (const k of ['carrier', 'flight_no', 'from', 'to', 'dep', 'dep_tz', 'arr', 'arr_tz', 'duration_min']) assert.ok(present(s[k]), `${f.id} segment ${k}`);
      for (const l of d.layovers) for (const k of ['minutes', 'airport_change', 'terminal_change', 'international']) assert.ok(present(l[k]), `${f.id} layover ${k}`);
    }
  }
  for (const s of result.stays) {
    for (const k of ['source', 'price_type', 'retrieved_at', 'expires_at', 'currency', 'item_url', 'search_url', 'id', 'name', 'type', 'lat', 'lng',
      'nightly', 'taxes_total', 'fees_total', 'total', 'check_in', 'check_out', 'amenities']) assert.ok(present(s[k]), `${s.id}.${k}`);
    for (const k of ['score', 'scale', 'count']) assert.ok(present(s.review[k]), `${s.id} review ${k}`);
    for (const k of ['type', 'sleeps', 'beds', 'bathroom']) assert.ok(present(s.room[k]), `${s.id} room ${k}`);
    assert.ok(present(s.cancellation.free) && present(s.cancellation.deadline), `${s.id} cancellation`);
  }
  // A missing value is the explicit marker, not a gap.
  assert.equal(result.flights.find((f) => f.id === 'lis-ua').bag_fees.carry_on, 'missing');
  assert.equal(result.flights.find((f) => f.id === 'lis-ac').expires_at, 'missing');
});

test('AC10c (display): a fare without bag data shows "$280 estimated" with "Fare excl. bags", and the plan warns', () => {
  const { result } = lisbon();
  const cheapest = result.plans[0];
  assert.deepEqual(bagsText(cheapest.flight), { main: '$280 estimated', sub: 'Fare excl. bags' });
  assert.ok(planWarnings(cheapest).includes('Fare excl. bags'));
});

test('AC14b (display): a stay with unknown fees is labeled "excl. possible local fees"', () => {
  const brief = makeBrief();
  const s = normalizeStay(rawStay('x', { price: { nightly: 100, taxes_total: 20 } }), brief);
  const plan = { flight: normalizeFlight(nonstop('f'), brief, config, airports), stay: s };
  assert.ok(planWarnings(plan).includes('Excl. possible local fees'));
  assert.equal(breakdownRows({ ...plan, total: 0 })[2].amount, '$420 (excl. possible local fees)');
});

test('AC18: any run shows ≤ 3 plans, each with a "why this one" cell containing a number', () => {
  for (const run of [lisbon(), mexico()]) {
    const { result, ctx } = run;
    assert.ok(result.plans.length >= 1 && result.plans.length <= 3);
    const why = comparisonTable(result.plans, ctx).rows.find((r) => r.id === 'why');
    for (const c of why.cells) assert.match(c.main, /\d/, c.main);
  }
});

test('AC18 (copy): "why this one" follows the spec patterns', () => {
  const { result, ctx } = lisbon();
  const whys = result.plans.map((p) => whyText(p, ctx.brief, airports));
  assert.deepEqual(whys, [
    'Lowest total. Trade-off: 1 stop, 4 h 15 m in Newark; about 14 min walk to Chiado.', // Designer loop-1 copy; Loop 5 "about" (R33)
    '+$106 · 4 h 15 m less travel, both ways combined, departs 10:15 am · same stay', // Loop 5 (R30); roadmap #2 trade-off; backlog 5 format
    '+$408 · 4★, rated 9.2, 10 min closer to Chiado · same flight',
  ]);
});

test('AC19: price labels match §4; "may have changed" on the old live quote and the cached price; expired cached is dropped; no banned words', () => {
  const at = (min) => new Date(NOW - min * 60000).toISOString();
  const live = { kind: 'flight', source: 'Ignav', price_type: 'live_quote', retrieved_at: at(90) };
  const cached = { kind: 'flight', source: 'Aviasales', price_type: 'cached', retrieved_at: at(360) };
  const est = { kind: 'stay', source: 'Itinera', price_type: 'estimate', retrieved_at: at(5) };
  const fresh = { kind: 'flight', source: 'Ignav', price_type: 'live_quote', retrieved_at: at(12) };

  const l = priceLabel(live, NOW, config);
  assert.equal(l.full, 'Checked live on Ignav, 2 h ago · may have changed');
  assert.equal(l.may_have_changed, true);
  assert.equal(priceLabel(fresh, NOW, config).full, 'Checked live on Ignav, 12 min ago');
  const c = priceLabel(cached, NOW, config);
  assert.equal(c.full, 'Seen on Aviasales 6 h ago — not a quote, may have changed');
  assert.equal(priceLabel(est, NOW, config).full, 'Itinera estimate — not a live price');
  assert.equal(SAMPLE_LABEL, 'Sample data, not real prices');

  for (const [o, lab] of [[live, l], [cached, c], [est, priceLabel(est, NOW, config)]]) {
    assert.deepEqual(bannedWords(`${lab.full} ${lab.main} ${lab.sub} ${lab.compact}`, o.price_type), []);
  }
  assert.deepEqual(bannedWords('Book now at this price', 'cached'), ['book now at this price']);

  const expired = rawFlight('old', nonstop('x').directions, { expires_at: new Date(NOW - 60000).toISOString() });
  const r = curate(makeBrief(), [expired, nonstop('ok')], [rawStay('s')]);
  assert.deepEqual(r.flights.find((f) => f.id === 'old').failures, ['expired']);
  assert.ok(r.plans.every((p) => p.flight.id !== 'old'));
});

test('AC21: one link per part; each plan says its parts are booked separately; no "package" or "bundle" wording anywhere', () => {
  const { result, ctx } = lisbon();
  const copy = [R13_LABEL, BOOK_NOTE, FOOTER_NOTE, TOTALS_NOTE];
  for (const p of result.plans) {
    const rows = bookRows(p, ctx.brief);
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.link && r.link.url));
    copy.push(JSON.stringify(comparisonTable(result.plans, ctx)), JSON.stringify(flightTable(p, result.plans, ctx)),
      JSON.stringify(stayTable(p, result.plans, ctx)), JSON.stringify(rows), JSON.stringify(breakdownRows(p)));
  }
  for (const n of result.notes) copy.push(noteText(n, ctx.brief));
  assert.match(R13_LABEL, /booked separately/);
  for (const text of copy) assert.doesNotMatch(text, /package|bundle/i);
});

test('AC23: "How we picked" shows counts per type and offers dropped per check', () => {
  const { result } = lisbon();
  const h = howWePicked(result);
  assert.deepEqual(h.summary, ['We looked at 10 flights and 10 stays.', '3 flights and 6 stays passed every check.']); // STAY-1: 2 rated lower, ranked not cut
  const rows = Object.fromEntries(h.rows.map((r) => [r.check, r.dropped]));
  assert.equal(rows['Flights: more than 1 stop'], 1);
  // Loop 4 (R28): the F3 line is split by cause.
  assert.equal(rows['Flights: risky connection: 1 on separate tickets, 1 too short'], 2);
  assert.equal(rows['Flights: no link to the source'], 1); // AC30c
  assert.equal(rows['Stays: no link to the source'], 1);
  assert.equal(rows['Flights: price expired at the source'], 1); // AC19
  assert.equal(rows['Stays: more than 15 min walk from Chiado'], 1);
  const dropped = h.rows.reduce((s, r) => s + r.dropped, 0);
  assert.equal(dropped, (10 - 3) + (10 - 6)); // every dropped offer counted exactly once
});

test('AC25: international departure 10:00 with 45 min to the airport → leave home at 06:15', () => {
  assert.equal(leaveHomeTime('2027-03-12T10:00', true, 45, config), '2027-03-12T06:15');
  assert.equal(leaveHomeTime('2027-03-12T10:00', false, 45, config), '2027-03-12T07:15');
});

test('R10: the journey table is built from the plan data only', () => {
  const { result, ctx } = lisbon();
  const rows = journeyRows(result.plans[0], ctx.brief, config, airports);
  assert.deepEqual(rows.map((r) => [r.day, r.time, r.text]), [
    ['Mon Oct 4', '3:20 am', 'Leave home. 45 min to SEA, 3 h before an international flight.'],
    ['Mon Oct 4', '7:05 am', 'UA 1288 SEA → EWR, lands 3:30 pm.'],
    ['Mon Oct 4', '7:45 pm', 'UA 64 EWR → LIS, after 4 h 15 m to connect.'],
    ['Tue Oct 5', '8:15 am', 'Land in Lisbon. Taxi to Casa Graça, about 25 min (estimate). Check-in from 2:00 pm · 6 nights.'],
    ['Oct 6 – 10', '—', 'Free days near Chiado, about 14 min walk, uphill on the way back.'],
    ['Mon Oct 11', '7:15 am', 'Check out and leave for the airport.'],
    ['Mon Oct 11', '10:40 am', 'UA 65 · UA 2131 LIS → EWR → SEA, lands 7:50 pm.'],
  ]);
});

test('AC26: "Change stay" offers only stays from the other shown plans, with price differences; flight unchanged; total updated', () => {
  const { result, ctx } = lisbon();
  const cheapest = result.plans[0];
  const opts = swapOptions(cheapest, result.plans, 'stay');
  assert.deepEqual(opts.map((o) => [o.offer.id, o.delta, o.in_plans]), [['lis-rua-nova', 408, ['Best located']]]);
  const table = stayTable(cheapest, result.plans, ctx);
  assert.equal(table.others.length, 1);
  assert.equal(table.others[0].total.delta, '+$408 vs. current');

  const swapped = swapPart(cheapest, 'stay', opts[0].offer, ctx.brief, cheapest.total);
  assert.equal(swapped.flight.id, cheapest.flight.id);
  assert.equal(swapped.stay.id, 'lis-rua-nova');
  assert.equal(swapped.total, 2900);
  assert.equal(swapped.delta, 408);
});

test('AC27: a plan with cached prices → two provider links, labeled as searches, flight first', () => {
  const { result, ctx } = lisbon();
  const rows = bookRows(result.plans[0], ctx.brief);
  assert.deepEqual(rows.map((r) => [r.part, r.link.text, r.link.is_search]), [
    ['Flight · United', 'Search on FareSite', true],
    ['Stay · Casa Graça', 'Search on StaySite', true],
  ]);
  assert.match(rows[0].order, /^First/);
  // A live quote with an item page says "Book on".
  const fast = bookRows(result.plans[1], ctx.brief);
  assert.equal(fast[0].link.text, 'Book on FareSite');
});

test('AC29: plans, flights and stays each appear in their R14 table with every minimum column', () => {
  const { result, ctx } = lisbon();
  const cmp = comparisonTable(result.plans, ctx);
  assert.deepEqual(cmp.columns.map((c) => c.label), ['Lowest price', 'Fastest', 'Best located']);
  // Plan table fix (decision #51): one reading order, cost → why → flight → stay → watch → prices checked.
  assert.deepEqual(cmp.rows.map((r) => r.id), ['total', 'why', 'flight', 'bags', 'stay', 'class', 'reviews', 'cancel', 'warnings', 'prices']);
  assert.equal(cmp.detailsFrom, undefined);
  assert.equal(cmp.rows.find((r) => r.id === 'warnings').label, 'Good to know');
  assert.equal(cmp.rows.find((r) => r.id === 'prices').label, 'Prices checked'); // Loop 5 (R32)
  for (const r of cmp.rows) for (const c of r.cells) assert.ok(c.main, `comparison ${r.id} empty`);
  assert.deepEqual(cmp.rows[0].cells.map((c) => c.main), ['$2,492', '$2,598', '$2,900']);
  assert.deepEqual(cmp.rows[0].cells.map((c) => c.sub), ['$1,246 each', '$1,299 each', '$1,450 each']); // Per person joins the Total

  const ft = flightTable(result.plans[0], result.plans, ctx);
  for (const body of [ft.current, ...ft.others]) {
    assert.equal(body.directions.length, 2, 'one row per direction');
    for (const d of body.directions) for (const k of ['airline', 'numbers', 'depart', 'arrive', 'stops', 'journey']) assert.ok(d[k], `flight ${k}`);
    assert.ok(body.bags.main && body.fare.main && body.source.main && body.source.link);
  }
  assert.equal(ft.current.fare.main, '$1,766');
  assert.equal(ft.current.fare.sub, 'Fare $1,486');

  const st = stayTable(result.plans[0], result.plans, ctx);
  for (const row of [st.current, ...st.others]) {
    for (const k of ['stay', 'class', 'area', 'to_anchor', 'reviews', 'room', 'cancellation', 'source', 'total']) assert.ok(row[k], `stay ${k}`);
    assert.ok(row.source.link);
  }
  assert.equal(st.current.cancellation, 'Free until Sep 28');
});

test('AC30: item page → "View on <source>"; search only → "View search on <source>"; neither → excluded and counted under "no link"', () => {
  const { result } = lisbon();
  const byId = (id) => [...result.flights, ...result.stays].find((o) => o.id === id);
  assert.deepEqual(viewLink(byId('lis-ac')), { text: 'View on FareSite', url: byId('lis-ac').item_url, link_type: 'item_page' });
  assert.equal(viewLink(byId('lis-ribeira-flats')).text, 'View search on StaySite');
  assert.equal(viewLink(byId('lis-ribeira-flats')).link_type, 'prefilled_search');
  assert.equal(viewLink(byId('lis-chiado-terrace')), null);
  assert.deepEqual(byId('lis-chiado-terrace').failures, ['no_link']);
  assert.deepEqual(byId('lis-nolink').failures, ['no_link']);
  assert.ok(result.plans.every((p) => p.flight.id !== 'lis-nolink' && p.stay.id !== 'lis-chiado-terrace'));
});

test('AC31: every shown flight and stay link goes to the source that priced it, with no affiliate ID and no "Compare on" link', () => {
  const AFFILIATE = /[?&](marker|aid|affid|affiliate|affiliate_id|partner|ref|subid|clickref)=/i;
  for (const run of [lisbon(), mexico()]) {
    const { result, ctx } = run;
    for (const p of result.plans) {
      const ft = flightTable(p, result.plans, ctx);
      const st = stayTable(p, result.plans, ctx);
      const links = [
        ...[ft.current, ...ft.others].map((b) => [b.id, b.source.link]),
        ...[st.current, ...st.others].map((r) => [r.id, r.source.link]),
        ...bookRows(p, ctx.brief).map((r, i) => [i === 0 ? p.flight.id : p.stay.id, r.link]),
      ];
      for (const [id, link] of links) {
        const offer = [...result.flights, ...result.stays].find((o) => o.id === id);
        const host = new URL(link.url).hostname;
        assert.equal(host, offers.sources[offer.source].host, `${id} links to ${host}`);
        assert.doesNotMatch(link.url, AFFILIATE);
        assert.doesNotMatch(link.text, /compare on/i);
        assert.match(link.text, new RegExp(offer.source));
      }
    }
  }
});

test('Phase 0 (D-02, D-15): source cells are a Sample tag + the simulated label in two lines; the Prices row reads "Sample data"', () => {
  const { result, ctx } = lisbon();
  const ft = flightTable(result.plans[0], result.plans, ctx);
  const st = stayTable(result.plans[0], result.plans, ctx);
  assert.deepEqual([ft.current.source.sample, ft.current.source.main, ft.current.source.sub],
    [true, 'Seen on FareSite 3 h ago', 'Not a quote, may have changed']);
  assert.deepEqual([st.current.source.sample, st.current.source.main], [true, 'Seen on StaySite 2 h ago']);
  const prices = comparisonTable(result.plans, ctx).rows.find((r) => r.id === 'prices');
  assert.ok(prices.cells.every((c) => c.main === 'Sample data'));
  assert.equal(prices.cells[1].sub, 'As if: flight checked live 12 min ago, stay seen 2 h ago');
  for (const c of prices.cells) assert.doesNotMatch(c.sub, /:.*:/); // no double colon
});

test('D-06: the stay subline is the per-night price including taxes, matching the total', () => {
  const { result, ctx } = lisbon();
  const st = stayTable(result.plans[0], result.plans, ctx);
  assert.deepEqual([st.current.total.main, st.current.total.sub], ['$726', '$121 a night']);
});

test('D-12: "Overnight flight" is not repeated per plan when every plan is overnight (fallback note shown)', () => {
  const { result, ctx } = lisbon();
  const warnings = comparisonTable(result.plans, { ...ctx, overnightFallback: result.overnight_fallback }).rows.find((r) => r.id === 'warnings');
  assert.deepEqual(warnings.cells.map((c) => c.main), ['Fare excl. bags', 'None', 'Fare excl. bags']);
});

test('D-05: "How we picked" names a relaxed toggle in words, not its internal key', () => {
  const { result } = lisbon();
  assert.equal(howWePicked(result).rules, `Rules ${config.version}. No overnight flights was relaxed: no daytime flights on this route.`);
});

test('D-16: multi-hour durations always show minutes ("16 h 00 m"), short ones stay "45 m"', () => {
  assert.deepEqual([fmtDuration(960), fmtDuration(1030), fmtDuration(45), fmtDuration(120)], ['16 h 00 m', '17 h 10 m', '45 m', '2 h 00 m']);
});
