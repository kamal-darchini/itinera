// North-star #9: "Before you go" entry rules for any destination country. Five hand-checked
// pages stay; any other country gets the official page Claude names once, checked in code.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { officialHost, officialUrl, checkEntry, lookupEntry } from '../../lib/entry-sources.ts';
import { learnCities, entrySourceFor, loadLearned, resetLearnedForTests, LEARNED_DOC } from '../../lib/places-learned.ts';
import { entryItem, beforeYouGo, ENTRY_SOURCES, ENTRY_AI_SUB } from '../../src/curation/handoff.js';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

const fresh = () => ({ places: structuredClone(data.places), airports: structuredClone(data.airports) });
beforeEach(() => resetLearnedForTests());

const ISTANBUL = {
  found: true, name: 'Istanbul', country: 'TR', airport: 'IST', search_code: '', airport_tz: 'Europe/Istanbul',
  airport_lat: 41.2753, airport_lng: 28.7519, center: 'Sultanahmet', center_lat: 41.0054, center_lng: 28.9768,
  center_aliases: ['old city'], areas: [{ name: 'Sultanahmet', lat: 41.0054, lng: 28.9768 }], aliases: ['istanbul'], region: 'Europe',
};
const TURKEY = { found: true, name: 'Türkiye', url: 'https://www.mfa.gov.tr/visa-information-for-foreigners.en.mfa', publisher: 'Türkiye’s Ministry of Foreign Affairs' };
const body = (obj: any) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 300, output_tokens: 60 }, stop_reason: 'end_turn' });
const routes = (entry: any) => [{
  match: (u: string) => u.includes('anthropic.com'),
  respond: (_u: string, init: any) => {
    const m = JSON.parse(init.body).messages[0].content;
    if (m.startsWith('Country:')) return { body: body(entry) };
    if (m.startsWith('Place:')) return { body: body(ISTANBUL) };
    throw new Error(`unexpected call: ${m}`);
  },
}];
const askedCountry = (f: any) => f.calls.filter((c: any) => JSON.parse(c.init.body).messages[0].content.startsWith('Country:'));

test('officialHost: the country\'s government domain or a known official host, never another country\'s', () => {
  assert.ok(officialHost('www.mfa.gov.tr', 'TR'));
  assert.ok(officialHost('www.gov.uk', 'GB'));
  assert.ok(officialHost('travel.gc.ca', 'CA'));
  assert.ok(officialHost('www.canada.ca', 'CA'));
  assert.ok(officialHost('www.diplomatie.gouv.fr', 'FR'));
  assert.ok(officialHost('www.mofa.go.jp', 'JP'));
  assert.ok(officialHost('www.inm.gob.mx', 'MX'));
  assert.ok(officialHost('travel.state.gov', 'US'));
  assert.ok(officialHost('travel-europe.europa.eu', 'DE'));
  assert.ok(officialHost('www.auswaertiges-amt.de', 'DE'));
  assert.ok(!officialHost('www.mfa.gov.tr', 'GR'), 'Türkiye\'s domain is not Greece\'s');
  assert.ok(!officialHost('travel.state.gov', 'TR'), '.gov is the U.S. only');
  assert.ok(!officialHost('travel-europe.europa.eu', 'TR'), 'europa.eu only for EU/Schengen');
  assert.ok(!officialHost('www.canada.ca', 'US'));
  assert.ok(!officialHost('mfa.gov.tr.evil.com', 'TR'));
  assert.ok(!officialHost('www.turkey-visa-online.com', 'TR'));
  assert.ok(!officialHost('evisa-gov.tr', 'TR'));
  assert.ok(!officialHost('203.0.113.9', 'TR'));
  assert.equal(officialUrl('http://www.mfa.gov.tr/', 'TR'), null, 'https only');
  assert.equal(officialUrl('https://www.mfa.gov.tr:8443/', 'TR'), null, 'no port');
  assert.equal(officialUrl('https://user@www.mfa.gov.tr/', 'TR'), null, 'no login');
  assert.equal(officialUrl('javascript:alert(1)', 'TR'), null);
  assert.equal(officialUrl(TURKEY.url, 'TR'), TURKEY.url);
});

test('Türkiye: learned with Istanbul (1 extra call, charged), kept, and the line links the page, labelled as found by AI', async () => {
  const settings = liveSettings();
  const store = new MemoryStore();
  const { budget } = budgetFor(settings, store);
  const d = fresh();
  const f = fakeFetch(routes(TURKEY));
  const r = await learnCities(['Istanbul'], { settings, budget, fetch: f.fn as any, data: d, store });
  assert.equal(f.calls.length, 2); // the city, then its country's page
  assert.equal(askedCountry(f).length, 1);
  assert.deepEqual(r.added.entry?.TR, { name: 'Türkiye', url: TURKEY.url, by: TURKEY.publisher, ai: true });
  assert.ok(Math.abs((await budget.usage()).llm_usd_month - r.usd) < 1e-9 && r.usd > 0);
  const item: any = entryItem('TR', d.places);
  assert.equal(item.text, 'Entry rules for Türkiye');
  assert.deepEqual(item.link, { url: TURKEY.url, text: TURKEY.publisher });
  assert.equal(item.sub, ENTRY_AI_SUB);
  assert.match(item.sub, /found by AI/);
  assert.equal(item.pending, undefined);
  // The kept document carries it; a new instance needs no call.
  const restarted = fresh();
  await loadLearned(store, restarted);
  assert.equal(restarted.places.entry_sources.TR.url, TURKEY.url);
  assert.ok(await store.getResult(LEARNED_DOC));
});

test('a page off a government domain is refused: kept as a neutral line with no link, never asked again', async () => {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const d = fresh();
  const f = fakeFetch(routes({ ...TURKEY, url: 'https://www.turkey-visa-online.com/apply', publisher: 'Turkey Visa Online' }));
  await learnCities(['Istanbul'], { settings, budget, fetch: f.fn as any, data: d, store });
  assert.equal(askedCountry(f).length, 1);
  assert.deepEqual(d.places.entry_sources.TR, { name: 'Türkiye', none: true });
  const item: any = entryItem('TR', d.places);
  assert.equal(item.link, undefined);
  assert.equal(item.text, 'Entry rules for Türkiye');
  assert.equal(item.sub, 'Check your country’s travel advice for Türkiye.');
  assert.equal(item.pending, undefined, 'refused is final: the page does not ask again');
  const f2 = fakeFetch([]);
  const again = await entrySourceFor('TR', { settings, budget, fetch: f2.fn as any, data: d, store });
  assert.equal(f2.calls.length, 0);
  assert.equal(again.body.source.none, true);
  // Other refusals: not found, http, an unreadable reply.
  assert.equal((checkEntry({ ...TURKEY, found: false }, 'TR') as any).source.none, true);
  assert.equal((checkEntry({ ...TURKEY, url: 'http://www.mfa.gov.tr/' }, 'TR') as any).source.none, true);
  assert.equal((checkEntry({ ...TURKEY, url: 'https://www.mfa.gov.gr/' }, 'TR') as any).source.none, true);
  assert.equal((checkEntry(null, 'TR') as any).error, 'invalid_output');
  // A publisher with numbers (a rule slipping in) is replaced by a plain name.
  assert.equal((checkEntry({ ...TURKEY, publisher: 'Visa-free for 90 days' }, 'TR') as any).source.by, 'Türkiye’s government');
});

test('cached: a second ask for the same country costs 0 calls; the 5 hand-checked pages cost none', async () => {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const d = fresh();
  // A city learned before north-star #9: no page yet, so the Plan page asks on demand once.
  d.places.cities.istanbul = { name: 'Istanbul', airport: 'IST', country: 'TR', aliases: ['istanbul'], learned: true };
  assert.equal((entryItem('TR', d.places) as any).pending, 'TR');
  const f = fakeFetch(routes(TURKEY));
  const first = await entrySourceFor('TR', { settings, budget, fetch: f.fn as any, data: d, store });
  assert.equal(f.calls.length, 1);
  assert.equal(first.status, 200);
  assert.equal(first.body.source.url, TURKEY.url);
  const f2 = fakeFetch([]);
  const second = await entrySourceFor('TR', { settings, budget, fetch: f2.fn as any, data: d, store });
  assert.equal(f2.calls.length, 0);
  assert.equal(second.body.source.url, TURKEY.url);
  // Kept across a restart: still 0 calls.
  resetLearnedForTests();
  const restarted = fresh();
  await loadLearned(store, restarted);
  const f3 = fakeFetch([]);
  assert.equal((await entrySourceFor('tr', { settings, budget, fetch: f3.fn as any, data: restarted, store })).body.source.url, TURKEY.url);
  assert.equal(f3.calls.length, 0);
  // Hand-checked: 0 calls, the same page as before.
  const pt = await entrySourceFor('PT', { settings, budget, fetch: f3.fn as any, data: d, store });
  assert.equal(pt.body.source.url, ENTRY_SOURCES.PT.url);
  assert.equal(f3.calls.length, 0);
  // A learned page never replaces a hand-checked one, and a country we don't plan for is refused.
  assert.equal((await entrySourceFor('GR', { settings, budget, fetch: f3.fn as any, data: d, store })).status, 404);
  assert.equal((await entrySourceFor('X1', { settings, budget, fetch: f3.fn as any, data: d, store })).status, 400);
  assert.equal(f3.calls.length, 0);
});

test('kill switch: no call, no page kept, the line stays neutral', async () => {
  const off = liveSettings({ ITINERA_SEARCH_ENABLED: 'false' });
  const { budget, store } = budgetFor(off);
  const d = fresh();
  d.places.cities.istanbul = { name: 'Istanbul', airport: 'IST', country: 'TR', aliases: ['istanbul'], learned: true };
  const f = fakeFetch([]);
  const r = await entrySourceFor('TR', { settings: off, budget, fetch: f.fn as any, data: d, store });
  assert.equal(f.calls.length, 0);
  assert.equal(r.status, 503);
  assert.equal(d.places.entry_sources, undefined);
  assert.equal((await lookupEntry('TR', { settings: off, budget, fetch: f.fn as any })).ok, false);
  assert.equal(f.calls.length, 0);
  const item: any = entryItem('TR', d.places);
  assert.equal(item.link, undefined);
  assert.match(item.sub, /^Check your country’s travel advice for /);
  // The Anthropic cap refuses too, with 0 calls.
  const capped = liveSettings({ ITINERA_LLM_USD_PER_DAY: '0' });
  const c = budgetFor(capped);
  const fc = fakeFetch([]);
  assert.equal((await lookupEntry('TR', { settings: capped, budget: c.budget, fetch: fc.fn as any })).ok, false);
  assert.equal(fc.calls.length, 0);
});

test('Before you go: the entry line points to the page only, never a rule in our words; the page asks once per tab', () => {
  const places = { cities: { lisbon: { country: 'PT' }, seattle: { country: 'US' }, istanbul: { country: 'TR' } }, entry_sources: { TR: { name: 'Türkiye', url: TURKEY.url, by: TURKEY.publisher, ai: true } } };
  const brief = { origin: { value: 'seattle' }, destination: { value: 'istanbul' }, travelers: { children: [] } };
  const items = beforeYouGo({ flight: { directions: [] } }, { brief, places, airports: {} });
  const entry: any = items.find((x: any) => x.id === 'entry:TR');
  assert.equal(entry.link.url, TURKEY.url);
  assert.doesNotMatch(JSON.stringify(items), /you need|you must|required|no visa|visa-free|visa free/i);
  const app = fs.readFileSync(new URL('../../src/ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /const ENTRY_ASKED = new Map\(\)/);
  assert.match(app, /if \(!BACKEND \|\| !BACKEND\.entrySource \|\| S\.sample\) return;/);
  const remote = fs.readFileSync(new URL('../../src/ui/backend-remote.js', import.meta.url), 'utf8');
  assert.match(remote, /fetch\(`\/api\/entry\/\$\{encodeURIComponent\(cc\)\}`/);
  assert.match(remote, /learned\.entry/); // UX-3: the reading and the chat both pass their learned cities through takeLearned
});
