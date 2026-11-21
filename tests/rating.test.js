// Roadmap #7, the rating card (src/ui/rating.js): markup and state, in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rateStart, rateVisible, rateTap, rateSaved, rateCardHtml, RATE_WORDS } from '../src/ui/rating.js';

const RUN = '00000000-0000-4000-8000-000000000001';
const PLANS = [{ key: 'cheapest', label: 'Lowest price' }, { key: 'fastest', label: 'Fastest' }, { key: 'best_located', label: 'Best located' }];

test('Shown only for a stored run, with rating from the page on, a backend that can post, and plans; "Not now" hides it', () => {
  const st = rateStart(RUN);
  const on = { runId: RUN, ratingOpen: true, canRate: true, plans: PLANS };
  assert.equal(rateVisible(st, on), true);
  for (const off of [{ runId: null }, { ratingOpen: false }, { canRate: false }, { plans: [] }]) assert.equal(rateVisible(st, { ...on, ...off }), false, JSON.stringify(off));
  assert.equal(rateVisible(rateStart('other'), on), false, 'a card state from another trip');
  const { st: closed, send } = rateTap(st, { close: true });
  assert.equal(send, null);
  assert.equal(rateVisible(closed, on), false);
});

test('One tap rates: the tapped value is sent alone; a plan choice is sent alone; a failure puts the answer back', () => {
  const st = rateStart(RUN);
  const a = rateTap(st, { rate: '4' });
  assert.deepEqual(a.send, { rating: 4 });
  assert.equal(a.st.value, 4);
  const saved = rateSaved(a.st, true, st);
  assert.equal(saved.status, 'saved');
  const b = rateTap(saved, { choose: 'none' });
  assert.deepEqual(b.send, { chosen_plan: 'none' });
  const failed = rateSaved(b.st, false, saved);
  assert.deepEqual([failed.chosen, failed.value, failed.status], [null, 4, 'error']);
  assert.equal(rateTap(st, { rate: '9' }).send, null);
  assert.equal(rateTap(st, { rate: '0' }).send, null);
});

test('Markup: 5 radio pills (44 px class, labelled), the plans plus "None of these", Not now, a live status; no ids shown', () => {
  const html = rateCardHtml({ ...rateStart(RUN), value: 3 }, PLANS);
  assert.match(html, /<h3 id="rateH">How good were these options\?<\/h3>/);
  assert.match(html, /<h4 id="bookH">Which would you book\?<\/h4>/);
  assert.equal((html.match(/class="rpill/g) || []).length, 5);
  assert.match(html, /role="radiogroup" aria-labelledby="rateH"/);
  assert.match(html, /data-rate="3" aria-checked="true" aria-label="3 of 5, OK"/);
  assert.match(html, /data-rate="5" aria-checked="false" aria-label="5 of 5, very good"/);
  assert.deepEqual([...html.matchAll(/data-choose="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]), [
    ['cheapest', 'Lowest price'], ['fastest', 'Fastest'], ['best_located', 'Best located'], ['none', 'None of these'],
  ]);
  assert.match(html, /data-rate-close>Not now</);
  assert.match(html, /role="status" aria-live="polite"/);
  assert.ok(!html.includes(RUN), 'the run id is not on the card');
  assert.equal(Object.keys(RATE_WORDS).length, 5);
  // A label with markup is escaped.
  assert.match(rateCardHtml(rateStart(RUN), [{ key: 'x', label: '<b>Odd</b>' }]), /&lt;b&gt;Odd&lt;\/b&gt;/);
});

test('Both answered: the card folds to a thank-you line with Change; Change opens it again with the answers kept', () => {
  const st = { ...rateStart(RUN), value: 5, chosen: 'fastest', status: 'saved' };
  const done = rateCardHtml(st, PLANS);
  assert.match(done, /class="ratecard done"/);
  assert.match(done, /Thanks for rating these options\./);
  assert.match(done, /data-rate-edit>Change</);
  const { st: open } = rateTap(st, { edit: true });
  const html = rateCardHtml(open, PLANS);
  assert.match(html, /data-rate="5" aria-checked="true"/);
  assert.match(html, /data-choose="fastest" aria-checked="true"/);
  // A save while editing with both answered folds it again.
  assert.equal(rateSaved({ ...open, value: 4 }, true, open).editing, false);
  // The error status is said, in terra.
  assert.match(rateCardHtml({ ...rateStart(RUN), status: 'error' }, PLANS), /class="rstatus err"[^>]*>Couldn't save that\./);
});

test('Styles: 44 px targets, focus ring, reduced motion, hidden in print; the module is in the page build', () => {
  const css = fs.readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.rpill\{[^}]*min-height:44px/);
  assert.match(css, /\.rchip\{[^}]*min-height:44px/);
  assert.match(css, /\.rpill:focus-visible,\.rchip:focus-visible\{outline/);
  assert.match(css, /prefers-reduced-motion:reduce\)\{\.rpill,\.rchip\{transition:none\}/);
  assert.match(css, /\.takelink,\.ratecard,\.copyrow/);
  const build = fs.readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
  assert.ok(build.indexOf("'src/ui/rating.js'") > 0 && build.indexOf("'src/ui/rating.js'") < build.indexOf("'src/ui/app.js'"));
});
