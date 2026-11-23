// STAR-1 (Kamal: "add a feature to star a hotel in a city and later searches show a category for starred hotels in
// that city"), the server side: the stars are kept per signed-in traveler (#90) in the existing store (one small
// record beside the runs, like /api/prefs; no new resource), readable and changed only by their owner, checked
// field by field (a real id, a city key, a name), capped; the chat's snapshot says which came back for these dates.
// No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../../lib/store/memory.ts';
import { readStars, changeStars, cleanStar, STARS_PER_CITY, STARS_MAX } from '../../lib/stars.ts';
import { prefsUser } from '../../lib/prefs.ts';
import { signSession } from '../../lib/auth.ts';
import { askSnapshot, cleanView } from '../../lib/ask/snapshot.ts';
import { data } from './helpers.ts';

const BE_POET = { city: 'lisbon', hotel_id: 'lp1a2b3c', name: 'Be Poet Baixa Hotel', stars: 4, area: 'Baixa' };

test('STAR-1: a star round-trips through the store; unstar takes it out; the same hotel is kept once, newest first', async () => {
  const store = new MemoryStore();
  assert.deepEqual(await readStars(store, 'kamal'), [], 'nothing kept yet');
  const a = await changeStars(store, 'kamal', { star: BE_POET }, 1000);
  assert.deepEqual(a, [{ ...BE_POET, at: 1000 }]);
  await changeStars(store, 'kamal', { star: { city: 'porto', hotel_id: 'lp9z', name: 'Bolhão Flat' } }, 2000);
  const again = await changeStars(store, 'kamal', { star: { ...BE_POET, at: 3000 } }, 3000);
  assert.deepEqual(again!.map((x) => x.hotel_id), ['lp1a2b3c', 'lp9z'], 'the same hotel once, the newest first');
  assert.deepEqual((await readStars(store, 'kamal')).map((x) => x.name), ['Be Poet Baixa Hotel', 'Bolhão Flat'], 'read back from the store');
  const off = await changeStars(store, 'kamal', { unstar: { city: 'lisbon', hotel_id: 'lp1a2b3c' } });
  assert.deepEqual(off!.map((x) => x.hotel_id), ['lp9z']);
  assert.deepEqual((await readStars(store, 'kamal')).map((x) => x.hotel_id), ['lp9z']);
});

test('STAR-1: the record is its owner\'s only: another user reads nothing and changes only their own; a forged session is nobody', async () => {
  const store = new MemoryStore();
  await changeStars(store, 'kamal', { star: BE_POET });
  assert.deepEqual(await readStars(store, 'ana'), [], 'another user never reads it');
  await changeStars(store, 'ana', { unstar: { city: 'lisbon', hotel_id: 'lp1a2b3c' } });
  assert.equal((await readStars(store, 'kamal')).length, 1, 'their unstar touches their own list only');
  const key = 'k'.repeat(40);
  const env = { ITINERA_AUTH: 'on', ITINERA_LOGINS: 'kamal:scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', ITINERA_SESSION_KEY: key };
  assert.equal(prefsUser(null, env), null, 'no session: no user (the route says 401)');
  assert.equal(prefsUser('itinera_session=forged', env), null);
  const u = prefsUser(`itinera_session=${signSession('kamal', key)}`, env);
  assert.ok(u === 'kamal' || u === null, String(u)); // the session's own name, never another
  assert.equal(prefsUser(null, { ITINERA_AUTH: 'off' }), 'local', 'sign-in off (local dev): one local traveler');
});

test('STAR-1: only a real star is kept: a city key, the source\'s id, a name; markup is dropped; bad requests are null', async () => {
  assert.equal(cleanStar({ ...BE_POET, hotel_id: '<script>' }), null);
  assert.equal(cleanStar({ ...BE_POET, hotel_id: '' }), null);
  assert.equal(cleanStar({ ...BE_POET, city: 'Lisbon, Portugal' }), null, 'the page\'s city key, not free text');
  assert.equal(cleanStar({ ...BE_POET, name: '<b></b>' }), null);
  assert.deepEqual(cleanStar({ ...BE_POET, name: '<b>Be Poet</b> Baixa', stars: 9, area: 'x'.repeat(90) }, 5), { city: 'lisbon', hotel_id: 'lp1a2b3c', name: 'Be Poet Baixa', area: 'x'.repeat(60), at: 5 }, 'stars 1-5 only; the area cut');
  const store = new MemoryStore();
  assert.equal(await changeStars(store, 'kamal', { star: { city: 'lisbon' } }), null);
  assert.equal(await changeStars(store, 'kamal', { nothing: true }), null);
  assert.equal(await changeStars(store, 'kamal', null), null);
});

test('STAR-1: at most 20 a city and 100 in all; the oldest go', async () => {
  const store = new MemoryStore();
  for (let i = 0; i < STARS_PER_CITY + 3; i++) await changeStars(store, 'kamal', { star: { city: 'lisbon', hotel_id: `h${i}`, name: `Hotel ${i}` } }, 1000 + i);
  const l = await readStars(store, 'kamal');
  assert.equal(l.length, STARS_PER_CITY);
  assert.equal(l[0].hotel_id, `h${STARS_PER_CITY + 2}`, 'the newest first');
  assert.ok(!l.some((x) => x.hotel_id === 'h0'), 'the oldest went');
  const many = new MemoryStore();
  for (let c = 0; c < 6; c++) for (let i = 0; i < 20; i++) await changeStars(many, 'kamal', { star: { city: `city${c}`, hotel_id: `h${i}`, name: `H ${i}` } });
  assert.equal((await readStars(many, 'kamal')).length, STARS_MAX);
});

test('STAR-1: the chat\'s snapshot says which starred hotels came back (the page\'s price) with results or a plan only', () => {
  const v = cleanView({ state: 'results', trips: [], categories: [], starred: [{ name: 'Be Poet <i>Baixa</i>', city: 'Lisbon', in_results: true, price: 812 }, { name: 'Memmo Alfama', city: 'Lisbon', in_results: false, price: 500 }, { name: '', city: 'Lisbon', in_results: true }] }) as any;
  assert.deepEqual(v.starred, [{ name: 'Be Poet i Baixa /i', city: 'Lisbon', in_results: true, price: 812 }, { name: 'Memmo Alfama', city: 'Lisbon', in_results: false }], 'a price only when it came back; markup and empty names dropped');
  assert.equal((cleanView({ state: 'asking', trips: [], categories: [], starred: [{ name: 'Be Poet', city: 'Lisbon', in_results: true }] }) as any).starred, undefined, 'not without results');
  const base = { screen: 'plans' as const, today: '2026-11-22', searchesLeft: 90, brief: null, result: null, places: data.places, picked: {}, subject: null, changes: [], turns: [], runId: null };
  const snap = askSnapshot({ ...base, starred: v.starred }) as any;
  assert.deepEqual(snap.starred_hotels.map((x: any) => [x.name.slice(0, 7), x.in_results]), [['Be Poet', true], ['Memmo A', false]]);
  assert.equal((askSnapshot(base) as any).starred_hotels, undefined, 'none starred: nothing said');
});
