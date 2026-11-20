// Share link (docs/build-notes/share-link.md): route parsing, the stale-price
// line, the copy action, and reopening a prototype search with no new search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, plansHash, planHash, shareUrl, pricesCheckedLine, copyText, copyFeedback, tripUnavailable } from '../src/ui/share.js';
import { localBackend } from '../src/ui/backend-local.js';
import { config, places, airports, offers, makeBrief } from './helpers.js';

const ID = '3f2a9c1e-7b4d-4e8a-9f10-2b6c8d0e1a57';

test('Share: #/trip/<run_id> opens Plans and #/trip/<run_id>/plan/<key> opens a plan', () => {
  assert.deepEqual(parseRoute(`#/trip/${ID}`), { name: 'plans', runId: ID, key: null });
  assert.deepEqual(parseRoute(`#/trip/${ID}/`), { name: 'plans', runId: ID, key: null });
  assert.deepEqual(parseRoute(`#/trip/${ID}/plan/cheapest`), { name: 'plan', runId: ID, key: 'cheapest' });
  assert.deepEqual(parseRoute(`#/trip/${ID}/plan/free_cancel`), { name: 'plan', runId: ID, key: 'free_cancel' });
});

test('Share: the old routes are unchanged, and a broken trip link is a missing trip', () => {
  assert.equal(parseRoute('#/trip').name, 'trip'); // Check your trip, not a share link
  assert.equal(parseRoute('#/plans').name, 'plans');
  assert.deepEqual(parseRoute('#/plan/fastest'), { name: 'plan', runId: null, key: 'fastest' });
  for (const h of ['', '#/', '#/nope']) assert.equal(parseRoute(h).name, 'home');
  for (const h of ['#/search', '#/how', '#/about']) assert.equal(parseRoute(h).name, h.slice(2));
  for (const h of ['#/trip/abc', `#/trip/${ID}x`, `#/trip/${ID}/plan/`, `#/trip/${ID.toUpperCase()}`]) assert.equal(parseRoute(h).name, 'trip_missing', h);
});

test('Share: links use the run id when there is one, the in-page routes when not', () => {
  assert.equal(plansHash(ID), `#/trip/${ID}`);
  assert.equal(planHash(ID, 'fastest'), `#/trip/${ID}/plan/fastest`);
  assert.equal(plansHash(null), '#/plans');
  assert.equal(planHash(null, 'fastest'), '#/plan/fastest');
  assert.equal(shareUrl('https://itinera.run.app/?layout=ai#/plans', plansHash(ID)), `https://itinera.run.app/?layout=ai#/trip/${ID}`);
  assert.equal(shareUrl('file:///x/proto.html', planHash(ID, 'cheapest')), `file:///x/proto.html#/trip/${ID}/plan/cheapest`);
});

test('Share: the stale-price line says when prices were checked, in the viewer\'s time', () => {
  const tz = { timeZone: 'America/Los_Angeles' };
  const now = Date.parse('2026-11-23T18:00:00Z');
  assert.equal(pricesCheckedLine('2026-11-20T23:12:00Z', now, tz), 'Prices checked Nov 20, 3:12 pm, may have changed.');
  assert.equal(pricesCheckedLine('2026-11-20T17:05:00Z', now, tz), 'Prices checked Nov 20, 9:05 am, may have changed.');
  assert.equal(pricesCheckedLine('2025-12-30T20:00:00Z', now, tz), 'Prices checked Dec 30, 2025, 12:00 pm, may have changed.');
  assert.equal(pricesCheckedLine('not a date', now, tz), '');
});

test('Share: Copy link uses the Clipboard API, falls back to execCommand, and never throws', async () => {
  const copied = [];
  assert.equal(await copyText('L1', { clipboard: { writeText: async (t) => { copied.push(t); } }, document: null }), true);
  assert.deepEqual(copied, ['L1']);
  // Clipboard refused (permissions, file://): the textarea fallback copies and cleans up.
  const body = { kids: [], appendChild(n) { this.kids.push(n); }, removeChild(n) { this.kids = this.kids.filter((k) => k !== n); } };
  const doc = { body, cmds: [], createElement: () => ({ style: {}, setAttribute() {}, select() {} }), execCommand(c) { this.cmds.push(c); return true; } };
  assert.equal(await copyText('L2', { clipboard: { writeText: async () => { throw new Error('denied'); } }, document: doc }), true);
  assert.deepEqual([doc.cmds, body.kids.length], [['copy'], 0]);
  assert.equal(await copyText('L3', { clipboard: null, document: null }), false);
  assert.equal(await copyText('L4', { clipboard: null, document: { ...doc, createElement() { throw new Error('x'); } } }), false);
  assert.equal(copyFeedback(true), 'Link copied');
  assert.match(copyFeedback(false), /address bar/);
});

test('Share: missing and unfinished trips get a calm message (the page adds "Plan a new trip")', () => {
  for (const r of ['missing', 'unfinished', 'failed', 'not_kept', 'offline', undefined]) {
    const m = tripUnavailable(r);
    assert.ok(m.title && m.message, r);
    assert.doesNotMatch(`${m.title} ${m.message}`, /error|404|409|invalid/i);
  }
  assert.match(tripUnavailable('unfinished').title, /still being planned/);
});

test('Share: a prototype search gets a run id and reopens from the kept run with no new search', async () => {
  const data = { config, places, airports, offers };
  const be = localBackend(data);
  const brief = makeBrief();
  const res = await be.search(brief, { config, relaxations: [] }, () => {});
  assert.match(res.runId, /^[0-9a-f-]{36}$/);
  let searched = 0;
  be.search = async () => { searched += 1; throw new Error('must not search'); };
  const got = await be.loadRun(res.runId);
  assert.equal(got.ok, true);
  assert.equal(searched, 0);
  assert.deepEqual(got.run.result.plans.map((p) => [p.key, p.total]), res.result.plans.map((p) => [p.key, p.total]));
  // Swaps still work: stays per window come back as a function.
  const f = got.run.result.plans[0].flight;
  assert.deepEqual(got.run.result.staysFor(f).map((s) => s.id), res.result.staysFor(f).map((s) => s.id));
  assert.equal(got.run.brief.destination.value, 'lisbon');
  assert.ok(Date.parse(got.run.checked_at) > 0);
  assert.deepEqual(await be.loadRun('00000000-0000-4000-8000-000000000000'), { ok: false, reason: 'missing' });
});
