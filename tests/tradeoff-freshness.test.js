// Roadmap #2 "Say the trade-off" and #4 "Freshness and sources on every price". Sample data and stubs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { comparisonTable, priceBadge, flightTable, stayTable } from '../src/curation/present.js';
import { priceLabel } from '../src/curation/labels.js';
import { layoutRows, aiAgrees, numbersIn } from '../src/curation/layout.js';
import { staleHead, STALE_AFTER_H } from '../src/ui/share.js';
import { config, airports, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');

test('#2 (a): each alternative gets one code-built line against Lowest price; every number is from the two plans; only what differs is named', () => {
  const { result } = runSample(LISBON_TEXT, LISBON_DATES);
  const [base, ...alts] = result.plans;
  assert.equal(base.tradeoff, undefined, 'Lowest price has no trade-off');
  assert.ok(alts.length >= 2);
  for (const p of alts) {
    const t = p.tradeoff;
    assert.ok(t && t.line, p.key);
    assert.equal(t.delta, p.total - base.total);
    // Numbers: the price difference, class, rating, minutes, hours — all from the plans' own facts.
    const facts = new Set([Math.abs(t.delta), p.stay.stars, p.stay.review.score10, Math.abs(base.stay.minutes_to_anchor - p.stay.minutes_to_anchor)]);
    const saved = Math.abs(base.flight.journey_total_min - p.flight.journey_total_min);
    facts.add(Math.floor(saved / 60)); facts.add(saved % 60); facts.add(saved);
    // Backlog 5: a clock time the part of the day changed ("departs 10:15 am").
    for (const d of p.flight.directions) for (const k of ['dep', 'arr']) { const [h, m] = d[k].slice(11, 16).split(':').map(Number); facts.add(h % 12 === 0 ? 12 : h % 12); facts.add(m); }
    for (const n of numbersIn(t.line)) assert.ok(facts.has(n), `${n} in "${t.line}"`);
    // Only what differs: a shared part is "same", never described.
    if (p.flight.id === base.flight.id) assert.match(t.line, / · same flight$/);
    if (p.stay.id === base.stay.id) assert.match(t.line, / · same stay$/);
  }
  const t = comparisonTable(result.plans, { brief: result.plans[0] && runSample(LISBON_TEXT, LISBON_DATES).brief, airports, config, now: NOW, sample: true, staysFor: result.staysFor });
  assert.equal(t.rows.find((r) => r.id === 'why').cells[1].main, alts[0].tradeoff.line);
});

test('#2 (c): the AI why line never contradicts the trade-off; on a conflict the code line wins', () => {
  const t = { line: '+$496 · 5★, rated 9.8 · same flight', delta: 496, same: 'flight' };
  assert.equal(aiAgrees('A calmer, bigger room near the river.', t), true);
  assert.equal(aiAgrees('A 5★ rated 9.8 for $496 more.', t), true);
  assert.equal(aiAgrees('Cheaper and nicer.', t), false, 'price direction');
  assert.equal(aiAgrees('A faster flight and a nicer hotel.', t), false, 'calls the same flight different');
  assert.equal(aiAgrees('Rated 9.9 by guests.', t), false, 'a number the code line does not have');
  assert.equal(aiAgrees('Same hotel, better seats.', { line: '+$80 · 40 m less travel · same stay', delta: 80, same: 'stay' }), true);
  assert.equal(aiAgrees('Same flight, quieter hotel.', { line: '+$80 · 40 m less travel · same stay', delta: 80, same: 'stay' }), false);
  // In the compare table: the code line stays the cell; an agreeing AI line joins as its sub, a conflicting one is dropped.
  const rows = [{ id: 'why', cells: [{ main: 'Lowest total.' }, { main: t.line, tradeoff: t }, { main: t.line, tradeoff: t }] }];
  const out = layoutRows(rows, { compare_rows: ['why'], why_lines: { cheapest: 'Best value.', more_comfort: 'Cheaper overall.', best_located: 'A quieter room.' } }, ['cheapest', 'more_comfort', 'best_located']);
  const cells = out.rows.concat(out.more).find((r) => r.id === 'why').cells;
  assert.deepEqual(cells.map((c) => [c.main, c.sub || '']), [['Best value.', ''], [t.line, ''], [t.line, 'A quieter room.']]);
  // The Plan page uses the same check.
  assert.match(app, /plan\.tradeoff && !plan\.closest \? \(aiLine && aiAgrees\(aiLine, plan\.tradeoff\)/);
});

test('#4 (a, c): every price row has a source and an age; sample data says "Sample", never "Live"', () => {
  const at = (min) => new Date(NOW - min * 60000).toISOString();
  const f = (o) => ({ kind: 'flight', source: 'Ignav', ...o });
  assert.equal(priceLabel(f({ price_type: 'live_quote', retrieved_at: at(4) }), NOW, config).badge, 'Live, Ignav, 4 min ago');
  assert.equal(priceLabel(f({ price_type: 'live_quote', retrieved_at: at(90) }), NOW, config).badge, 'Checked on Ignav, 2 h ago · may have changed');
  assert.equal(priceLabel(f({ source: 'Aviasales', price_type: 'cached', retrieved_at: at(48 * 60), age_is_max: true }), NOW, config).badge, 'Cached, Aviasales, up to 48 h old');
  assert.equal(priceLabel(f({ source: 'FareSite', price_type: 'cached', retrieved_at: at(180) }), NOW, config).badge, 'Cached, FareSite, 3 h ago');
  assert.equal(priceBadge(f({ price_type: 'live_quote', retrieved_at: at(4) }), { sample: true, now: NOW, config }), 'Sample, Ignav');
  // Sample run: every flight and stay row (the plan's and the other plans') carries a badge, none says "Live".
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  const ft = flightTable(plan, result.plans, ctx);
  const st = stayTable(plan, result.plans, ctx);
  const badges = [ft.current, ...ft.others].map((x) => x.source.badge).concat([st.current, ...st.others].map((x) => x.source.badge));
  assert.ok(badges.length >= 3 && badges.every((b) => /^Sample, \w/.test(b)), badges.join(' | '));
  assert.ok(!badges.some((b) => /Live/.test(b)));
  assert.match(app, /<small class="pbadge">\$\{esc\(body\.source\.badge\)\}<\/small>/);
  assert.match(app, /<small class="pbadge">\$\{esc\(row\.source\.badge\)\}<\/small>/);
});

test('#4 (b): a reopened link 24 h or older opens with the stale bar and "Check prices again"', () => {
  const checked = '2026-11-15T18:00:00Z';
  const h = (n) => Date.parse(checked) + n * 3600000;
  assert.equal(STALE_AFTER_H, 24);
  assert.equal(staleHead(checked, h(23.9)), '');
  assert.equal(staleHead(checked, h(24)), 'These prices are 1 day old.');
  assert.equal(staleHead(checked, h(50)), 'These prices are 2 days old.');
  assert.equal(staleHead('not a date', h(50)), '');
  assert.match(app, /if \(old\) return `<div class="tripbar stale old" role="status">[\s\S]*?data-recheck data-paid="a new search">Check prices again →<\/button>/);
  assert.match(app, /if \(old\) return `<div class="tripbar stale old pstale" role="status">/);
});
