// Test-only switch ITINERA_ALLOW_UNLINKED_STAYS: LiteAPI stays without a
// booking link are dropped (AC30c) unless it is exactly "true".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSettings, publicStatus } from '../../lib/settings.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { stayTable, bookRows, howWePicked, NO_LINK_TEST_TEXT } from '../../src/curation/present.js';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, never } from './helpers.ts';

async function liveSearch(extra: Record<string, string>) {
  const settings = liveSettings(extra);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(providerRoutes());
  const events: any[] = [];
  // No ITINERA_LITEAPI_BOOKING_URL: LiteAPI stays have no link.
  await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data, now: () => NOW, newId: () => 'r' }, (e) => events.push(e));
  const brief = await lisbonBrief();
  return { result: events.find((e) => e.type === 'result').result, brief, settings };
}

test('Switch: on only when ITINERA_ALLOW_UNLINKED_STAYS is exactly "true"; shown in /api/health', () => {
  for (const v of [undefined, '', 'false', 'TRUE', '1', 'yes']) assert.equal(readSettings({ ITINERA_ALLOW_UNLINKED_STAYS: v }).allowUnlinkedStays, false, String(v));
  const on = readSettings({ ITINERA_ALLOW_UNLINKED_STAYS: 'true' });
  assert.equal(on.allowUnlinkedStays, true);
  assert.equal(publicStatus(on).unlinked_stays_test_mode, true);
});

test('Switch off (default): LiteAPI stays without a link are dropped under "no link", so no plan (AC30c unchanged)', async () => {
  const { result } = await liveSearch({});
  assert.equal(result.plans.length, 0);
  assert.equal(result.unlinked_test_mode, false);
  const drops = Object.fromEntries(result.dropped.map((d: any) => [`${d.kind}:${d.check}`, d.count]));
  assert.equal(drops['stay:no_link'], 8);
  assert.doesNotMatch(howWePicked(result).rules, /Test mode/);
});

test('Switch on: the same stays are kept; rows and the Book table say "No booking link (test mode)"; How we picked notes test mode', async () => {
  const { result, brief } = await liveSearch({ ITINERA_ALLOW_UNLINKED_STAYS: 'true' });
  assert.deepEqual(result.plans.map((p: any) => [p.label, p.stay.name, p.total]), [
    ['Lowest price', 'Hotel Chiado Test', 3008],
    ['Fastest', 'Hotel Chiado Test', 3090],
    ['Free cancellation', 'Rossio Aparthotel', 3060], // decision #65
  ]);
  assert.equal(result.unlinked_test_mode, true);
  const ctx = { brief, config: data.config, airports: data.airports, now: NOW, sample: false, staysFor: result.staysFor };
  const row = stayTable(result.plans[0], result.plans, ctx).current;
  // G1 (review 5): the test-mode stay still goes to the hotel (a web search for it by name and city).
  assert.deepEqual([row.source.link?.text, row.source.link?.hotel, row.source.no_link], ['Book with the hotel', 'search', '']);
  assert.equal(NO_LINK_TEST_TEXT, 'No booking link: book with the hotel directly');
  const book = bookRows(result.plans[0], brief);
  assert.equal(book[0].link?.text, 'Book on Ignav'); // flights keep their links
  assert.deepEqual([book[1].link?.text, book[1].no_link], ['Book with the hotel', '']);
  assert.match(howWePicked(result).rules, /Stays without a booking link are kept/);
  // Other stay checks still apply: the shared-bathroom and far stays are still dropped.
  const drops = Object.fromEntries(result.dropped.map((d: any) => [`${d.kind}:${d.check}`, d.count]));
  assert.equal(drops['stay:no_link'], undefined);
  assert.equal(drops['stay:S4'], 1);
});

test('Switch on changes nothing for sample data or flights: a sample stay without a link is still dropped', async () => {
  const settings = readSettings({ ITINERA_ALLOW_UNLINKED_STAYS: 'true' }); // kill switch off → sample data
  const { budget, store } = budgetFor(settings);
  const events: any[] = [];
  await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW, newId: () => 'r' }, (e) => events.push(e));
  const r = events.find((e) => e.type === 'result').result;
  const byId = Object.fromEntries([...r.flights, ...r.stays].map((o: any) => [o.id, o.failures]));
  assert.deepEqual(byId['lis-chiado-terrace'], ['no_link']);
  assert.deepEqual(byId['lis-nolink'], ['no_link']);
  assert.equal(r.unlinked_test_mode, false);
});
