// PRICE-TRUST-2 (Kamal, live: the big flight card said nothing about an unverified fare): wherever a flight price is the
// headline (the card, a list row, the selection bar's total, the plan's total, the Book drawer, the key line), an
// unconfirmed fare says "Not confirmed by the airline", one wording; a confirmed fare shows nothing new.
// Fixtures only: no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mixTestHtml, routeTestHtml } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { priceKeyLine, unconfirmedLine, unconfirmedTotalLine, UNCONFIRMED_TEXT } from '../src/curation/labels.js';
import { flightHandoff } from '../src/curation/handoff.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const DATA = { config, places, airports, offers };
const RUN = '11111111-2222-4333-8444-555555555555';
const CLASSIC = '<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>';
const usd = (v) => `$${Math.round(v).toLocaleString('en-US')}`;

/** The Lisbon sample trip (2 travelers), every flight's fare unconfirmed when asked (as Ignav's "unverified" maps it). */
function trip(unconfirmed) {
  const t = runSample(LISBON_TEXT, LISBON_DATES);
  if (unconfirmed) {
    const seen = new Set();
    const mark = (f) => { if (f && !seen.has(f)) { seen.add(f); f.price_unconfirmed = true; } };
    (t.result.flights || []).forEach(mark);
    t.result.plans.forEach((p) => mark(p.flight));
  }
  return t;
}
function planHtml(t) {
  const dom = installFakeDom(CLASSIC);
  try {
    return routeTestHtml({ data: DATA, backend: localBackend(DATA) }, `#/trip/${RUN}/plan/${t.result.plans[0].key}`, { brief: t.brief, result: t.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true });
  } finally { dom.restore(); }
}

test('PRICE-TRUST-2: an unconfirmed fare says so right under the main card\'s price, with the per-person figure', () => {
  const t = trip(true);
  const f = t.result.plans[0].flight;
  const html = mixTestHtml(DATA, t.brief, t.result);
  const card = (new RegExp(`<div class="mcard fcard[^"]*" data-ref="flight:${f.id}">[\\s\\S]*?</label>`).exec(html) || [''])[0];
  assert.ok(card, 'the plan\'s flight has a card');
  const line = `${UNCONFIRMED_TEXT} · about ${usd(f.total / 2)} a person`;
  assert.ok(card.includes(`<small class="punconf"><span class="punconf-i" aria-hidden="true"></span>${line}</small>`), card);
  assert.ok(card.indexOf('class="mprice"') < card.indexOf('punconf'), 'under the price');
  // The selection bar's total names the part.
  const bar = html.slice(html.indexOf('<div class="mixbar"'));
  assert.match(bar, /<p class="mixtot num"[\s\S]*<small class="punconf">[\s\S]*Flight fare not confirmed by the airline<\/small><\/p>/);
});

test('PRICE-TRUST-2: the plan\'s total and its Book drawer say the same; the key line explains it', () => {
  const t = trip(true);
  const html = planHtml(t);
  const pbar = html.slice(html.indexOf('<div class="pbar">'));
  assert.match(pbar, /<span class="punconf"><span class="punconf-i" aria-hidden="true"><\/span>Flight fare not confirmed by the airline<\/span>/);
  const f = t.result.plans[0].flight;
  const b = flightHandoff({ ...f, price_type: 'live_quote', item_url: 'https://example.com/x' }, { brief: t.brief, now: NOW, config, airports }, 'Flight', ['Outbound', 'Return']);
  assert.match(b.hint, /^Not confirmed by the airline\. Check its price for 2 travelers before you pay\./);
  assert.match(priceKeyLine(['unconfirmed', 'live_quote']), /^Not confirmed by the airline: found during this search, but the airline hasn't confirmed the fare; it may cost more\. Checked live:/);
  assert.doesNotMatch(priceKeyLine(['unconfirmed']), /Checked live/, 'an unconfirmed fare is never "checked live"');
});

test('PRICE-TRUST-2: a confirmed fare shows nothing new (card, bar, plan total)', () => {
  const t = trip(false);
  assert.doesNotMatch(mixTestHtml(DATA, t.brief, t.result), /punconf|not confirmed by the airline/i);
  assert.doesNotMatch(planHtml(t), /punconf/);
  assert.equal(unconfirmedLine(t.result.plans[0].flight, 2), '');
  assert.equal(unconfirmedTotalLine([t.result.plans[0].flight]), '');
  assert.equal(unconfirmedLine({ kind: 'stay', price_unconfirmed: true, total: 100 }, 2), '', 'flights only');
  assert.equal(unconfirmedLine({ kind: 'flight', price_unconfirmed: true, total: 1000 }, 1), UNCONFIRMED_TEXT, 'one traveler: no per-person figure');
});
