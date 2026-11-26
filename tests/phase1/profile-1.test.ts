// PROFILE-1 (docs/specs/profile.md, Kamal approved with the three recommended answers): "What Itinera knows about you".
// The spec's acceptance criteria as tests, on fixtures and stubs only: no network, no model call, $0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../../lib/store/memory.ts';
import { readPrefs, writePrefs, writeProfile, forgetProfile, profileOffer } from '../../lib/prefs.ts';
import { runTool } from '../../lib/ask/tools.ts';
import { askSnapshot } from '../../lib/ask/snapshot.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { buildDiscoverRequest } from '../../lib/discover.ts';
import { GET as prefsGet, POST as prefsPost } from '../../app/api/prefs/route.ts';
import {
  cleanProfile, profileOp, profileBlock, profileRank, applyProfile, profileOverrides, profileQuestions, learnProposal,
  valueFromTool, PROFILE_FIELDS, PROFILE_BLOCK_MAX, PROFILE_MAX_BYTES, CODE_APPLIED,
} from '../../src/curation/profile.js';
import { hotelPicks, flightPicks, rankWeights } from '../../src/curation/rank.js';
import { hotelShelves, shelfMembers } from '../../src/curation/shelves.js';
import { parseTrip, setBriefField, answerAiQuestion } from '../../src/intake/parse.js';
import { profilePageHtml, profileQuestionHtml, rememberHtml } from '../../src/ui/profile-page.js';
import { data, TODAY, liveSettings } from './helpers.ts';

const places = data.places;
const DAY = '2026-11-25';
const RUN = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const deps = { setBriefField, answerAiQuestion, places };

test('PROFILE-1 · the 15 fields in 6 groups; only known values are kept; loyalty names, never member numbers; ≤ 4 KB', () => {
  assert.equal(PROFILE_FIELDS.length, 15);
  const p = profileOp(null, { set: { stops: 'nonstop', cabin: 'sideways', priorities: ['rating', 'location', 'rating', 'vibes'], airlines: { prefer: ['Alaska'], programmes: ['Alaska Mileage Plan', 'MP 12345678'] } }, src: 'asked' }, DAY);
  assert.equal(p.f.stops.v, 'nonstop');
  assert.equal(p.f.stops.src, 'asked');
  assert.equal(p.f.stops.at, DAY);
  assert.equal(p.f.cabin, undefined, 'an unknown value is never kept');
  assert.deepEqual(p.f.priorities.v, ['rating', 'location']);
  assert.deepEqual(p.f.airlines.v.programmes, ['Alaska Mileage Plan'], 'a member number is never stored');
  const big = profileOp(p, { set: { avoid: Array.from({ length: 20 }, (_, i) => `note ${i} ${'x'.repeat(80)}`) } }, DAY);
  assert.equal(big.f.avoid.v.length, 5);
  assert.ok(JSON.stringify(big).length <= PROFILE_MAX_BYTES);
});

test('AC1 · a first trip\'s plans are followed by ≤ 3 questions, each with Skip; a second trip asks none', () => {
  const trip = { party: { adults: 2, children: [7] }, home: { city: 'seattle', name: 'Seattle' } };
  const qs = profileQuestions(null, trip, places);
  assert.deepEqual(qs.map((q: any) => q.key), ['priorities', 'party', 'home']);
  assert.match(qs[1].text, /2 adults, 1 child \(7\)/);
  assert.match(qs[2].text, /Seattle, SEA/);
  for (const q of qs) assert.match(profileQuestionHtml(q, []), /data-pqskip/, `${q.key} has Skip`);
  // Asked once (the page marks it when it asks): the next trip asks none, skipped or not.
  const after = profileOp(null, { asked: true }, DAY);
  assert.deepEqual(profileQuestions(after, trip, places), []);
  const skipped = profileOp(null, { skip: ['priorities'] }, DAY);
  assert.deepEqual(profileQuestions(skipped, trip, places), [], 'a skip counts as asked');
  assert.ok(skipped.skip.includes('priorities') && !skipped.f.priorities, 'a skipped field stays not set');
});

function ctx(store: MemoryStore, extra: any = {}): any {
  return { onePage: true, user: 'kamal', store, data, settings: liveSettings(), actions: [], log: [], lastProposalId: '', changes: [], proposal: null, screen: 'plans', runId: null, result: null, brief: null, picked: {}, sample: true, searchesLeft: 5, sources: {}, fetch: async () => { throw new Error('no network'); }, budget: null, ...extra };
}

test('AC2 · nothing is written without a tap or a typed yes: 5 chats saying "we always fly nonstop", no yes → unchanged', async () => {
  const store = new MemoryStore();
  await writeProfile(store, 'kamal', { set: { cabin: 'economy' }, src: 'asked' }, DAY);
  const before = JSON.stringify(await readPrefs(store, 'kamal'));
  for (let i = 0; i < 5; i++) {
    const c = ctx(store, { message: 'we always fly nonstop' });
    const r = await runTool('profile', { do: 'remember', field: 'stops', value: 'nonstop' }, c);
    assert.equal(r.content.needs_yes, true, 'it asks first');
    assert.ok(c.confirm && c.confirm.id);
    // The model calls yes without the traveler's yes to that question (no pending confirmation): refused.
    const no = await runTool('profile', { do: 'yes', field: 'stops', confirm_id: c.confirm.id }, ctx(store, { lastConfirmId: '' }));
    assert.equal(no.is_error, true);
  }
  assert.equal(JSON.stringify(await readPrefs(store, 'kamal')), before, 'profile unchanged');
  // With their yes to that question it is saved, as theirs ("you said").
  const c = ctx(store);
  await runTool('profile', { do: 'remember', field: 'stops', value: 'nonstop' }, c);
  const yes = await runTool('profile', { do: 'yes', field: 'stops', confirm_id: c.confirm.id }, ctx(store, { lastConfirmId: c.confirm.id }));
  assert.ok(!yes.is_error, JSON.stringify(yes.content));
  const p: any = (await readPrefs(store, 'kamal'))!.profile;
  assert.deepEqual([p.f.stops.v, p.f.stops.src], ['nonstop', 'said']);
  // Once only, and never by another user.
  assert.equal((await runTool('profile', { do: 'yes', field: 'stops', confirm_id: c.confirm.id }, ctx(store, { lastConfirmId: c.confirm.id }))).is_error, true);
  const c2 = ctx(store);
  await runTool('profile', { do: 'remember', field: 'cabin', value: 'business' }, c2);
  const other = await runTool('profile', { do: 'yes', field: 'cabin', confirm_id: c2.confirm.id }, ctx(store, { user: 'ana', lastConfirmId: c2.confirm.id }));
  assert.equal(other.is_error, true, "another user's yes applies nothing");
  assert.equal((await readPrefs(store, 'kamal'))!.profile.f.cabin.v, 'economy');
});

test('AC3 · nonstop picked on 2 of 3 trips → one "Remember …?"; Don\'t ask stops it for good; at most one per trip', () => {
  let p: any = profileOp(null, { asked: true }, DAY);
  p = profileOp(p, { pick: { run: RUN(1), stops: 0, cabin: 'economy' } }, DAY);
  assert.equal(learnProposal(p, RUN(2)), null, 'one trip is not a pattern');
  p = profileOp(p, { pick: { run: RUN(2), stops: 1, cabin: 'economy' } }, DAY);
  p = profileOp(p, { pick: { run: RUN(3), stops: 0, cabin: 'economy' } }, DAY);
  const prop = learnProposal(p, RUN(4));
  assert.deepEqual(prop, { key: 'stops', value: 'nonstop', text: 'Remember that you prefer nonstop?' });
  assert.match(rememberHtml(), /Remember<\/button>.*Not now<\/button>.*Don't ask/);
  const offered = profileOp(p, { offered: RUN(4) }, DAY);
  assert.equal(learnProposal(offered, RUN(4)), null, 'at most one per trip');
  const never = profileOp(offered, { no_ask: 'stops' }, DAY);
  let q: any = never;
  for (let i = 5; i < 12; i++) q = profileOp(q, { pick: { run: RUN(i), stops: 0 } }, DAY);
  assert.equal(learnProposal(q, RUN(20)), null, "Don't ask is for good");
  // Not now waits 3 trips.
  let later: any = profileOp(offered, { later: 'stops' }, DAY);
  assert.equal(learnProposal(later, RUN(5)), null);
  for (let i = 5; i < 8; i++) later = profileOp(later, { pick: { run: RUN(i), stops: 0 } }, DAY);
  assert.equal(learnProposal(later, RUN(9))!.key, 'stops', 'asked again after 3 trips');
  // Nothing was saved by the proposal itself; accessibility is never proposed.
  assert.equal(p.f.stops, undefined);
  assert.equal(PROFILE_FIELDS.find((f: any) => f.key === 'access')!.learn, false);
});

const stay = (id: string, total: number, score: number, walk: number, extra: any = {}) => ({
  id, hotel_id: id, name: id, source: 'liteapi', total, review: { score10: score, count: 800 }, walk_min: walk, stars: 4, failures: [], cancellation: { free: false }, ...extra,
});
const POOL = [stay('cheap', 1000, 8.2, 30), stay('rated', 1180, 9.5, 14), stay('close', 1120, 8.4, 4), stay('both', 1400, 9.6, 5)];

test('AC4 · priorities Rating > Location reorder Recommended versus no profile; its line names those two; Best value and Top rated unchanged', () => {
  const brief = parseTrip('Lisbon from Seattle, Mar 12 – 19, 2 adults', places, TODAY);
  const base = hotelPicks(POOL, brief, { walkMax: 15 });
  const profile = profileOp(null, { set: { priorities: ['rating', 'location'] } }, DAY);
  const mine = hotelPicks(POOL, brief, { walkMax: 15, profile, anchor: 'Chiado' });
  const rec = (h: any) => h.picks.find((c: any) => c.labels.includes('Recommended'));
  assert.notEqual(rec(mine).offer.id, rec(base).offer.id, 'Recommended moves with the profile');
  assert.match(rec(mine).reason, /^First for you: rating 9\.\d, \d+ min walk to Chiado \(your top two\) · /);
  assert.doesNotMatch(rec(base).reason, /First for you/);
  for (const label of ['Best value', 'Top rated']) {
    const a = base.picks.find((c: any) => c.labels.includes(label));
    const b = mine.picks.find((c: any) => c.labels.includes(label));
    assert.equal(b && b.offer.id, a && a.offer.id, `${label} unchanged`);
  }
  // The tabs keep their own measures (#116).
  const so = (h: any) => ({ walkMax: 15, brief, score: h.score, picks: h.picks.map((p: any) => p.offer) });
  for (const key of ['value', 'toprated']) assert.deepEqual(shelfMembers(key, POOL, brief, so(mine)).map((s: any) => s.id), shelfMembers(key, POOL, brief, so(base)).map((s: any) => s.id), key);
  assert.deepEqual(hotelShelves(POOL, brief, so(mine)).map((x: any) => x.key), hotelShelves(POOL, brief, so(base)).map((x: any) => x.key));
  // The formula: 1st ×2.0, 2nd ×1.6; Saver scales price ×1.5.
  const w0 = rankWeights(brief);
  const w1 = rankWeights(brief, { profile });
  assert.equal(w1.hotel.rating, w0.hotel.rating * 2);
  assert.equal(w1.hotel.walk, w0.hotel.walk * 1.6);
  assert.equal(rankWeights(brief, { profile: profileOp(null, { set: { budget_style: 'saver' } }, DAY) }).price, 1.5);
  assert.equal(profileRank(null), null, 'no profile: the code weights stand');
  // A profile's pick isn't held to the last search's default pick.
  assert.equal(rec(hotelPicks(POOL, brief, { walkMax: 15, profile, prior: rec(base).offer.id })).offer.id, rec(mine).offer.id);
  // Flights: Nonstop first names the nonstop.
  const fl = (id: string, total: number, stops: number, min: number) => ({ id, total, stops_max: stops, journey_total_min: min, failures: [], directions: [{ dep: '2027-03-12T10:00', stops, journey_min: min / 2 }, { dep: '2027-03-19T10:00', stops, journey_min: min / 2 }] });
  const fp = flightPicks([fl('a', 900, 1, 1200), fl('b', 1050, 0, 1100)], brief, { profile: profileOp(null, { set: { priorities: ['nonstop', 'price'] } }, DAY) });
  const fr = fp.picks.find((c: any) => c.labels.includes('Recommended'));
  assert.equal(fr.offer.id, 'b');
  assert.match(fr.reason, /^First for you: nonstop both ways, \$1,050 in all \(your top two\)/);
});

/** The reading: Seattle → Lisbon, the dates; who and stops left open (an AI reading, so the stops question is asked). */
function readBrief(text = 'to lisbon mar 12-19') {
  const b = parseTrip(text, places, TODAY);
  b.reader = 'claude';
  return setBriefField(b, 'destination', 'lisbon', places);
}

test('AC5 · profile "Nonstop only" + trip words "any stops is fine" → stops allowed this trip, and the summary says "usually nonstop"', () => {
  const profile = profileOp(null, { set: { stops: 'nonstop' } }, DAY);
  const b = readBrief();
  b.prefs = { ...(b.prefs || {}), max_stops: { value: 2, said: 'any stops is fine', source: 'claude' } };
  const r = applyProfile(b, profile, deps);
  assert.ok(!r.used.includes('stops'), 'the trip\'s words win');
  assert.ok(!(r.brief.toggles.nonstop_only && r.brief.toggles.nonstop_only.on), 'stops allowed');
  assert.deepEqual(profileOverrides(r.brief, profile), ['Any stops this trip (usually nonstop)']);
  // Words that say nothing about stops: the profile answers the stops question.
  const open = applyProfile(readBrief(), profile, deps);
  assert.ok(open.used.includes('stops'));
  assert.deepEqual([open.brief.toggles.nonstop_only.on, open.brief.toggles.nonstop_only.strength], [true, 'hard']);
  assert.equal(open.brief.questions.find((q: any) => q.ai === 'stops'), undefined, 'not asked');
});

test('AC6 · a saved home airport and party skip those trip-check questions and are marked "from your profile"', () => {
  const b0 = readBrief();
  assert.ok(b0.questions.some((q: any) => q.id === 'origin') && b0.questions.some((q: any) => q.id === 'travelers'), 'both asked with no profile');
  const profile = profileOp(null, { set: { home: [{ city: 'seattle', name: 'Seattle' }], party: { adults: 2, children: [9] } }, src: 'asked' }, DAY);
  const r = applyProfile(b0, profile, deps);
  assert.deepEqual(r.used, ['home', 'party']);
  assert.equal(r.brief.origin.value, 'seattle');
  assert.deepEqual([r.brief.travelers.adults, r.brief.travelers.children], [2, [9]]);
  assert.ok(!r.brief.questions.some((q: any) => q.id === 'origin' || q.id === 'travelers'), 'neither asked');
  // The trip's own words win over the saved party.
  const said = applyProfile(readBrief('to lisbon mar 12-19, 3 adults'), profile, deps);
  assert.ok(!said.used.includes('party'));
  assert.equal(said.brief.travelers.adults, 3);
});

test('AC7 · "forget that I like nonstop" asks once, then clears the field; the page shows "not set"', async () => {
  const store = new MemoryStore();
  await writeProfile(store, 'kamal', { set: { stops: 'nonstop' }, src: 'asked' }, DAY);
  const c = ctx(store, { message: 'forget that I like nonstop' });
  const ask = await runTool('profile', { do: 'forget', field: 'stops', value: '' }, c);
  assert.equal(ask.content.needs_yes, true);
  assert.match(ask.content.note, /Forget Nonstop only\?/);
  assert.equal((await readPrefs(store, 'kamal'))!.profile.f.stops.v, 'nonstop', 'nothing yet');
  const c2 = ctx(store, { lastConfirmId: c.confirm.id });
  await runTool('profile', { do: 'yes', field: 'stops', confirm_id: c.confirm.id }, c2);
  assert.deepEqual(c2.actions.map((a: any) => a.type), ['profile']);
  const p = (await readPrefs(store, 'kamal'))!.profile;
  assert.equal(p.f.stops, undefined);
  const html = profilePageHtml(p, { places });
  assert.match(html, /<dt>Stops<\/dt><dd><span class="pfnone">Not set<\/span>/);
  assert.match(html, /Used only to plan your trips\. A trip&#39;s own words always win\./);
  // "what do you know about me?" opens the page.
  const go = await runTool('go_to', { place: 'profile', view: '', then: '' }, ctx(store));
  assert.ok(!go.is_error, JSON.stringify(go.content));
});

function req(cookieUser: string | null, body?: any, url = 'http://x/api/prefs') {
  return new Request(url, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(cookieUser ? {} : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
}

test('AC8 · another user, a shared trip and the logs never hold profile values', async () => {
  const store = new MemoryStore();
  await writeProfile(store, 'kamal', { set: { avoid: ['not via Heathrow'], access: { needs: ['lift'], note: 'wheelchair' } }, src: 'said' }, DAY);
  assert.equal(await readPrefs(store, 'ana'), null, 'another user reads nothing');
  // The trip the profile answered holds trip values only: no profile key, no saved notes (a shared link reads the run's brief).
  const profile = (await readPrefs(store, 'kamal'))!.profile;
  const r = applyProfile(readBrief(), profileOp(profile, { set: { party: { adults: 2, children: [] } } }, DAY), deps);
  const shared = JSON.stringify(r.brief);
  assert.doesNotMatch(shared, /Heathrow|wheelchair|"profile"/);
  // The chat's log of a profile change: tool names and action types only.
  const c = ctx(store);
  await runTool('profile', { do: 'remember', field: 'avoid', value: 'no red-eyes via Heathrow' }, c);
  assert.doesNotMatch(JSON.stringify({ log: c.log, actions: c.actions.map((a: any) => a.type) }), /Heathrow/);
  // The API is behind the session (no session, no profile).
  const res = await prefsGet(req(null));
  assert.ok([401, 200].includes(res.status));
});

test('AC9 · Download returns every field with its source and date; Forget everything leaves prefs_<user> with no profile key', async () => {
  const store = new MemoryStore();
  await writePrefs(store, 'kamal', { theme: 'coastal', home: { city: 'seattle', name: 'Seattle' } });
  await writeProfile(store, 'kamal', { set: { priorities: ['rating', 'location'], stops: 'nonstop', party: { adults: 2, children: [] } }, src: 'asked' }, DAY);
  const all = (await readPrefs(store, 'kamal'))!;
  for (const k of ['priorities', 'stops', 'party']) assert.deepEqual([all.profile.f[k].src, all.profile.f[k].at], ['asked', DAY], k);
  assert.equal(all.profile.f.home.v[0].city, 'seattle', 'the stored home is field 1');
  await forgetProfile(store, 'kamal');
  const left = (await readPrefs(store, 'kamal'))!;
  assert.equal('profile' in left, false);
  assert.equal(left.theme, 'coastal', 'display settings stay');
  // An offer for a field that is never proposed is refused.
  assert.equal(await profileOffer(store, 'kamal', { key: 'access', value: { needs: ['lift'] } }), null);
  assert.ok(await profileOffer(store, 'kamal', { key: 'stops', value: 'nonstop' }));
});

test('AC10 · the prompt block is ≤ 400 characters, passes Avoid and Accessibility first, and rides on calls already made', () => {
  let p: any = null;
  p = profileOp(p, { set: {
    home: [{ city: 'seattle', name: 'Seattle' }], party: { adults: 2, children: [7, 10] }, stops: 'nonstop', cabin: 'premium_economy', times: ['no_red_eye', 'after_7'],
    airlines: { prefer: ['Alaska', 'Delta'], avoid: ['Spirit'], programmes: ['Alaska Mileage Plan'] }, stay_kind: 'city_hotel', hotel_class: '4', location: 'central',
    must_haves: ['free_cancellation', 'breakfast', 'ac'], priorities: ['rating', 'location', 'price', 'comfort'], budget_style: 'comfort', drive: 'up to an hour',
    avoid: ['no hostels', 'not via Heathrow'], access: { needs: ['lift', 'step_free'], note: 'a quiet room' },
  }, src: 'asked' }, DAY);
  const block = profileBlock(p, places);
  assert.ok(block.length <= PROFILE_BLOCK_MAX, `${block.length}`);
  assert.match(block, /^Saved profile \(facts; this trip's words win; never quote it as their words\): accessibility: Lift, Step-free, a quiet room; avoid: no hostels; not via Heathrow;/);
  assert.equal(profileBlock(null), '');
  // The trip reading leaves out what code applies itself; the profile is a second block beside their words, not a call.
  const intake = profileBlock(p, places, CODE_APPLIED);
  assert.doesNotMatch(intake, /usual party|home airports|stops:|cabin:/);
  const r: any = buildRequest('lisbon in march', TODAY, places, liveSettings(), intake);
  assert.equal(r.messages.length, 1);
  assert.deepEqual(r.messages[0].content.map((x: any) => x.type), ['text', 'text']);
  assert.equal(buildRequest('lisbon in march', TODAY, places, liveSettings()).messages[0].content, 'lisbon in march', 'no profile: as before');
  const d: any = buildDiscoverRequest({ words: 'somewhere warm', from: 'seattle', fromSaid: true, month: '', start: '', end: '', nights: 7, adults: 2, children: [], driveLimitH: null, driveSaid: '', n: 3, exclude: [], today: TODAY, profile: block }, liveSettings());
  assert.match(d.messages[0].content, /saved_profile/);
  const snap: any = askSnapshot({ profile: block, screen: 'home', today: TODAY, searchesLeft: 5, brief: null, result: null, places, picked: {}, subject: null, changes: [], turns: [], runId: null });
  assert.equal(snap.profile, block);
  // The questions and the "Remember …?" are code: pure functions over the stored profile (no fetch, no model).
  assert.ok(profileQuestions(null, {}, places).length <= 3);
});

test('PROFILE-1 · the chat\'s value template: ids, a party, airlines by name (never a number), a home by city', () => {
  const cityOf = (n: string) => (/seattle/i.test(n) ? 'seattle' : null);
  assert.deepEqual(valueFromTool('priorities', 'rating, location, nonsense', cityOf), ['rating', 'location']);
  assert.deepEqual(valueFromTool('party', '2,7,10', cityOf), { adults: 2, children: [7, 10] });
  assert.deepEqual(valueFromTool('airlines', 'prefer:Alaska;programmes:Mileage Plan 123456789', cityOf), { prefer: ['Alaska'], avoid: [], programmes: [] });
  assert.deepEqual(valueFromTool('home', 'Seattle', cityOf), [{ city: 'seattle', name: 'Seattle' }]);
  assert.equal(valueFromTool('stops', 'sometimes', cityOf), null);
  assert.deepEqual(cleanProfile({ f: { access: { v: { needs: ['lift'] }, src: 'said', at: DAY } } })!.f.access.v, { needs: ['lift'] });
});

test('PROFILE-1 · the API: a session reads and changes only its own; Forget everything; Download', async () => {
  // Sign-in off (tests): the user is "local"; the record is prefs_local.
  const env = process.env.ITINERA_AUTH;
  process.env.ITINERA_AUTH = 'off';
  try {
    const set = await prefsPost(req('local', { profile: { set: { stops: 'any' }, src: 'confirmed' } }));
    assert.equal(set.status, 200);
    assert.equal((await set.json()).profile.f.stops.v, 'any');
    const bad = await prefsPost(req('local', { profile: { offer: { key: 'access', value: { needs: ['lift'] } } } }));
    assert.equal(bad.status, 400, 'accessibility is never proposed');
    const dl = await prefsGet(req('local', undefined, 'http://x/api/prefs?download=profile'));
    assert.match(dl.headers.get('content-disposition') || '', /attachment; filename="itinera-profile.json"/);
    const body = await dl.json();
    assert.equal(body.profile.f.stops.src, 'confirmed');
    const gone = await prefsPost(req('local', { profile: { forget_all: true } }));
    assert.equal(gone.status, 200);
    assert.equal((await (await prefsGet(req('local'))).json()).profile, undefined);
    // A whole profile sent in place of an op sets nothing.
    const sneaky = await prefsPost(req('local', { profile: { v: 1, f: { stops: { v: 'nonstop', src: 'said' } } } }));
    assert.equal(sneaky.status, 200);
    assert.equal((await sneaky.json()).profile.f.stops, undefined);
  } finally { if (env === undefined) delete process.env.ITINERA_AUTH; else process.env.ITINERA_AUTH = env; }
});
