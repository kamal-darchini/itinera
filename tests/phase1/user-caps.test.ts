// B2 (public release, #127): every signed-in person's own daily caps, and the cost alarms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { roleOf, capTake, capLeft, capGive, capLimit, memberText, GUEST_LIMITS } from '../../lib/user-caps.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { Budget, resetAlarmsForTests } from '../../lib/cost.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { askStatusFor, askStateHtml } from '../../src/ui/chat.js';
import { searchFailure } from '../../src/curation/present.js';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

const fakeHash = () => `scrypt$16384$${randomBytes(16).toString('base64')}$${randomBytes(32).toString('base64')}`;
const ENV = {
  ITINERA_LOGINS: [`boss:${fakeHash()} owner`, `ann:${fakeHash()}`, `bob:${fakeHash()}`, `visitor:${fakeHash()} guest`, `both:${fakeHash()} owner guest`].join('\n'),
  ITINERA_SESSION_KEY: 'k'.repeat(40),
};
const DAY = new Date(NOW).toISOString().slice(0, 10);

test('roles: an `owner` line or ITINERA_OWNERS is an owner; `guest` a guest (wins over owner); everyone else signed in is a member', () => {
  assert.equal(roleOf('boss', ENV), 'owner');
  assert.equal(roleOf('ann', ENV), 'member');
  assert.equal(roleOf('visitor', ENV), 'guest');
  assert.equal(roleOf('both', ENV), 'guest');
  assert.equal(roleOf('bob', { ...ENV, ITINERA_OWNERS: 'x, Bob' }), 'owner');
  assert.equal(roleOf('nobody', ENV), null, 'not a listed login');
  assert.equal(roleOf(null, ENV), null);
  assert.equal(roleOf('ann', {}), null, 'sign-in not set up: no one to count');
  // Local only (sign-in off): `local` is an owner unless ITINERA_LOCAL_ROLE says otherwise.
  assert.equal(roleOf('local', { ITINERA_AUTH: 'off' }), 'owner');
  assert.equal(roleOf('local', { ITINERA_AUTH: 'off', ITINERA_LOCAL_ROLE: 'member' }), 'member');
});

test('member caps: 3 searches, 40 messages, 1 version, 5 discoveries, 2 cabin checks a day by default; env overrides; owners none', async () => {
  assert.deepEqual(readSettings({}).limits.perUser, { ask: 40, searches: 3, versions: 1, discover: 5, cabin: 2 });
  assert.equal(readSettings({ ITINERA_USER_SEARCHES_PER_DAY: '7' }).limits.perUser.searches, 7);
  assert.equal(readSettings({ ITINERA_USER_SEARCHES_PER_DAY: '-1' }).limits.perUser.searches, 3, 'a bad value never lifts a cap');
  assert.equal(capLimit('guest', 'searches', ENV), GUEST_LIMITS.searches);
  const store = new MemoryStore();
  for (const [kind, n] of Object.entries(readSettings({}).limits.perUser) as [any, number][]) {
    for (let i = 0; i < n; i++) assert.equal((await capTake(store, 'ann', kind, NOW, ENV)).ok, true, `${kind} ${i + 1}`);
    const over = await capTake(store, 'ann', kind, NOW, ENV);
    assert.equal(over.ok, false, `${kind} over the cap`);
    assert.match(over.message!, /^You've used .*reset.* at midnight UTC \(4 pm Pacific, 5 pm in summer\); your trip stays here until then\.$/);
    assert.equal(await capLeft(store, 'ann', kind, NOW, ENV), 0);
    assert.equal(await capLeft(store, 'bob', kind, NOW, ENV), n, 'each person has their own wall');
    assert.equal((await capTake(store, 'ann', kind, NOW + 86_400_000, ENV)).ok, true, 'the next UTC day starts again');
  }
  const t = await capTake(store, 'ann', 'searches', NOW + 2 * 86_400_000, ENV);
  await capGive(store, t.key);
  assert.equal(await capLeft(store, 'ann', 'searches', NOW + 2 * 86_400_000, ENV), 3, 'a count is given back');
  const more = await capTake(store, 'ann', 'searches', NOW + 3 * 86_400_000, { ...ENV, ITINERA_USER_SEARCHES_PER_DAY: '1' });
  assert.equal(more.ok, true);
  assert.equal((await capTake(store, 'ann', 'searches', NOW + 3 * 86_400_000, { ...ENV, ITINERA_USER_SEARCHES_PER_DAY: '1' })).ok, false);
  for (let i = 0; i < 50; i++) assert.equal((await capTake(store, 'boss', 'searches', NOW, ENV)).ok, true);
  assert.equal(await capLeft(store, 'boss', 'searches', NOW, ENV), Infinity);
  assert.equal(memberText('searches', 3), "You've used your 3 searches for today. They reset at midnight UTC (4 pm Pacific, 5 pm in summer); your trip stays here until then.");
  assert.equal(memberText('versions', 1), "You've used today's version search. It resets at midnight UTC (4 pm Pacific, 5 pm in summer); your trip stays here until then.");
});

test("member caps: the 4th search is blocked before any call, with a calm 'No more searches today' and no Try again; the owner isn't", async () => {
  const was = { ...process.env };
  Object.assign(process.env, ENV);
  try {
    const store = new MemoryStore();
    const settings = readSettings({});
    const { budget } = budgetFor(settings, store);
    const brief = await lisbonBrief();
    const run = async (user: string) => {
      const ev: any[] = [];
      await runSearch(brief, { relaxations: [], user }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW, env: ENV }, (e) => ev.push(e));
      return ev.find((e) => e.type === 'result' || e.type === 'blocked');
    };
    for (let i = 0; i < 3; i++) assert.equal((await run('ann')).type, 'result', `search ${i + 1}`);
    const fourth = await run('ann');
    assert.deepEqual([fourth.type, fourth.reason], ['blocked', 'user_cap']);
    assert.equal(await store.getCounter(`searches_${DAY}`), 3, 'the blocked one never reached the daily search count');
    const page = searchFailure({ blocked: true, reason: fourth.reason, message: fourth.message });
    assert.deepEqual([page.kind, page.title, page.retry], ['cap', "You've used today's searches.", false]);
    assert.match(page.message, /^Searches reset (today|tomorrow) at \d/, 'roadmap #6: the reset in the traveler\'s clock');
    assert.equal(page.state.kind, 'search_mine');
    for (let i = 0; i < 4; i++) assert.equal((await run('boss')).type, 'result', 'the owner keeps the global limits only');
    assert.equal((await run('bob')).type, 'result', 'another member is not affected');
  } finally {
    for (const k of Object.keys(ENV)) if (!(k in was)) delete process.env[k];
  }
});

test('member caps: the 41st chat message is refused with no model call; the page says it is their own limit, with no Try again', async () => {
  const store = new MemoryStore();
  await store.increment(`member_ask_ann_${DAY}`, 40);
  const settings = liveSettings({});
  const f = fakeFetch([never]);
  const r = await askItinera({ screen: 'home', message: 'hi', today: DAY }, { settings, budget: budgetFor(settings, store).budget, store, fetch: f.fn as any, sources: { sample: false }, data, env: ENV, now: () => NOW, user: 'ann' });
  assert.equal(r.status, 429);
  assert.deepEqual(r.body, { reason: 'ask_limit', scope: 'person' });
  assert.equal(f.calls.length, 0);
  assert.equal(await store.getCounter(`ask_${DAY}`), 0, 'the global count is given back');
  const kind = askStatusFor({ body: r.body });
  assert.equal(kind, 'mylimit');
  const html = askStateHtml(kind);
  assert.match(html, /You&#39;ve used today&#39;s chat messages\./);
  assert.match(html, /Messages reset (today|tomorrow) at \d/);
  assert.doesNotMatch(html, /Try again/);
  assert.equal(askStatusFor({ body: { reason: 'ask_limit' } }), 'limit', "Itinera's global limit keeps its own words");
});

test('cost alarms: one [cost-alarm] line at 50% and 80% of each cap, once per period, and none below', async () => {
  resetAlarmsForTests();
  const lines: string[] = [];
  const warn = console.warn;
  console.warn = (s: any) => { if (String(s).startsWith('[cost-alarm]')) lines.push(String(s)); };
  try {
    const settings = readSettings({ ITINERA_SEARCH_ENABLED: 'true', ITINERA_SEARCHES_PER_DAY: '10', ITINERA_IGNAV_CALLS_PER_DAY: '4' });
    const store = new MemoryStore();
    let now = NOW;
    const budget = new Budget(settings, store, () => new Date(now));
    for (let i = 0; i < 4; i++) await budget.startSearch();
    assert.deepEqual(lines, []);
    await budget.startSearch();
    assert.deepEqual(lines, [`[cost-alarm] searches_day 50% (5 of 10) period=${DAY}`]);
    for (let i = 0; i < 4; i++) await budget.startSearch();
    assert.deepEqual(lines.slice(1), [`[cost-alarm] searches_day 80% (8 of 10) period=${DAY}`]);
    // Another instance (its own memory, the same store) never says it twice.
    resetAlarmsForTests();
    await new Budget(settings, store, () => new Date(now)).startSearch();
    assert.equal(lines.length, 2);
    lines.length = 0;
    for (let i = 0; i < 4; i++) await budget.allowCall('ignav');
    assert.deepEqual(lines, [`[cost-alarm] ignav_calls_day 50% (2 of 4) period=${DAY}`, `[cost-alarm] ignav_calls_day 80% (4 of 4) period=${DAY}`]);
    // Anthropic: read after settling (a reservation is a worst case, not spend). $50/month: 80% is $40.
    lines.length = 0;
    const month = DAY.slice(0, 7);
    await store.increment(`llm_microusd_${month}`, 39_900_000);
    const res = await budget.reserveLlm(0.5);
    assert.deepEqual(lines, [], 'no alarm on the reservation');
    await budget.settleLlm(res.reserved!, 0.22);
    assert.deepEqual(lines, [`[cost-alarm] anthropic_month 50% ($40.12 of $50) period=${month}`, `[cost-alarm] anthropic_month 80% ($40.12 of $50) period=${month}`]);
    // The day cap ($2): $1.10 so far today crosses 50%.
    lines.length = 0;
    const r2 = await budget.reserveLlm(0.9);
    await budget.settleLlm(r2.reserved!, 0.88);
    assert.deepEqual(lines, [`[cost-alarm] anthropic_day 50% ($1.10 of $2) period=${DAY}`]);
    // A new day: the day alarms can fire again; the month's don't.
    lines.length = 0;
    now += 86_400_000;
    const r3 = await budget.reserveLlm(1.2);
    await budget.settleLlm(r3.reserved!, 1.1);
    assert.deepEqual(lines, [`[cost-alarm] anthropic_day 50% ($1.10 of $2) period=${new Date(now).toISOString().slice(0, 10)}`]);
  } finally {
    console.warn = warn;
    resetAlarmsForTests();
  }
});
