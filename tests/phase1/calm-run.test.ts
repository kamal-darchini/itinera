// Approved backlog 3 (the server half): the run is usable as soon as its plans exist, and a late AI layout
// never changes the plans the one page is already showing. Every reply is a stub: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { snapshotResult } from '../../lib/trip.ts';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const isLayoutCall = (u: string, init: any) => u === ANTHROPIC && String(init?.body || '').includes('compare_rows');
const haikuReply = (plan: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(plan) }], usage: { input_tokens: 1200, output_tokens: 150 }, stop_reason: 'end_turn' } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ids = (plans: any[]) => plans.map((p) => `${p.key}:${p.flight.id}/${p.stay.id}`).join(',');

/**
 * One live-shaped search (recorded providers) with the AI layout on. The layout call waits until the test has
 * looked at the store (as Haiku takes ~13 s live); its reply asks for the 2 alternatives in another order than sent.
 */
async function search(env: Record<string, string | undefined> = {}) {
  const settings = liveSettings({ ITINERA_AI_LAYOUT: 'true' });
  const { budget, store } = budgetFor(settings);
  const events: SearchEvent[] = [];
  const seen: any = {};
  const layoutRoute = {
    match: isLayoutCall,
    respond: async () => {
      // While the layout is on its way: the run is done and its result is kept (the chat and a reload can use it).
      for (let i = 0; i < 200 && !(seen.run && seen.run.status === 'done' && seen.snap); i++) {
        seen.run = await store.getRun('run-1');
        seen.snap = await store.getResult('run-1');
        if (!(seen.run && seen.run.status === 'done' && seen.snap)) await wait(5);
      }
      // Its own choice of the 2 alternatives: the candidates in the other order than the plans sent.
      const first = (events.find((e) => e.type === 'result') as any).result;
      const order = first.plans.slice(1).map((p: any) => p.key);
      const alternatives = (first.options || []).filter((o: any) => !o.runner_up).map((o: any) => o.key).sort((a: string, b: string) => order.indexOf(b) - order.indexOf(a)).slice(0, 2);
      seen.alternatives = alternatives;
      return haikuReply({
        plans_page: ['lead', 'compare_table', 'notes', 'how_we_picked'], compare_rows: ['stay', 'class', 'reviews', 'total', 'flight', 'prices'],
        plan_page: ['why', 'stays', 'journey', 'flight_timeline', 'breakdown', 'book'], emphasis: ['walk'],
        alternatives, why_lines: [{ plan: 'cheapest', line: 'The lowest total, near the center' }], area_notes: [],
      });
    },
  };
  const routes = [layoutRoute, ...providerRoutes().filter((r) => !r.match(ANTHROPIC, {}))];
  const f = fakeFetch(routes);
  let n = 0;
  await runSearch(await lisbonBrief(), {}, {
    settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data,
    now: () => NOW + (n++), newId: () => 'run-1', env,
  }, (e) => events.push(e));
  const first = (events.find((e) => e.type === 'result') as any).result;
  const late = (events.find((e) => e.type === 'layout') as any)?.result || null;
  return { store, events, seen, first, late, run: await store.getRun('run-1'), snap: await store.getResult('run-1') };
}

test('Backlog 3 (a): the run is done, with its result kept, while the AI layout is still on its way; the layout keeps it again when it lands', async () => {
  const { seen, first, late, run, snap, events } = await search();
  assert.equal(seen.run.status, 'done', 'done before the layout answered');
  assert.ok(seen.snap, 'the result is kept before the layout answered');
  assert.equal(ids(snapshotResult(seen.snap).plans), ids(first.plans), 'the plans as sent (the default layout)');
  assert.equal(seen.run.layout, undefined, 'no layout line yet');
  assert.ok(late, 'the layout follows as its own event');
  assert.deepEqual(events.map((e) => e.type).filter((t) => t === 'result' || t === 'layout'), ['result', 'layout']);
  assert.equal(run!.status, 'done');
  assert.equal(run!.layout!.source, 'ai', 'the run log gets its layout line');
  const kept = snapshotResult(snap!);
  assert.deepEqual(kept.layout.emphasis, ['walk'], 'the kept result has the layout');
  assert.ok(Number.isFinite(run!.result_ms) && run!.result_ms! <= run!.ms!);
});

test('Backlog 3 (b): on the one page the layout\'s own choice of plans is not taken (its words are); elsewhere it is, as before', async () => {
  const off = await search();
  assert.equal(off.seen.alternatives.length, 2, 'the fixture has 2 alternatives to ask for');
  assert.notEqual(ids(off.late.plans), ids(off.first.plans), 'flag off: the layout re-chooses the alternatives (here their order)');
  const one = await search({ ITINERA_ONE_PAGE: 'true' });
  assert.equal(ids(one.late.plans), ids(one.first.plans), 'one page: the plans the traveler is picking from stay');
  assert.equal(ids(snapshotResult(one.snap!).plans), ids(one.first.plans), 'and the kept result is the one on screen (a reopen shows the same)');
  assert.equal(one.late.layout.why_lines.cheapest, 'The lowest total, near the center', 'its words still come');
  assert.deepEqual(one.late.layout.emphasis, ['walk']);
});
