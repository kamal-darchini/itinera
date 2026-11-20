// Loop 6b: a stay window that failed is named on the page; the stay-shorter-
// than-trip note (L4-D6); the Searching zero-pass line (L4-D13). No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { noteText, ZERO_PASSED_TEXT } from '../../src/curation/present.js';
import { stepNote } from '../../src/ui/app.js';
// @ts-ignore: plain JS test helpers
import { rawFlight, rawStay, seg, runSample, LISBON_TEXT, LISBON_DATES } from '../helpers.js';
import { data, NOW, liveSettings, budgetFor, lisbonBrief } from './helpers.ts';

const back = { segments: [seg('LIS', '2027-10-11T10:00', '+01:00', 'SEA', '2027-10-11T14:00', '-07:00')] };
/** SEA → LIS leaving on `day`, landing the next day: each landing date is its own stay window. */
const flight = (id: string, day: string, next: string, fare: number) =>
  rawFlight(id, [{ segments: [seg('SEA', `${day}T08:00`, '-07:00', 'LIS', `${next}T08:00`, '+01:00')] }, back], { fare: { adult: fare } });

async function search(failCheckIn: string | null) {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const sources: any = {
    sample: false,
    flights: { name: 'Ignav', sample: false, search: async () => [flight('f1', '2027-10-04', '2027-10-05', 500), flight('f2', '2027-10-05', '2027-10-06', 520)] },
    liveCheck: null,
    stays: { name: 'LiteAPI', sample: false, search: async (_b: any, w: any) => {
      if (w.check_in === failCheckIn) throw new Error('LiteAPI timed out twice (rates)');
      return [rawStay(`s-${w.check_in}`, { source: 'LiteAPI' })];
    } },
  };
  const events: any[] = [];
  await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources, fetch: (async () => { throw new Error('no network'); }) as any, data, now: () => NOW, newId: () => 'r6b' }, (e) => events.push(e));
  return events.find((e) => e.type === 'result')?.result;
}

test('Loop 6b: one stay window fails → plans from the other, and one line names the source and the dates', async () => {
  const r = await search('2027-10-05');
  assert.ok(r.plans.length >= 1);
  assert.ok(r.plans.every((p: any) => p.stay.check_in_date === '2027-10-06'));
  const note = r.notes.find((n: any) => n.code === 'stay_window_failed');
  assert.equal(noteText(note, { anchor: { value: 'Chiado' } }), "Stays for Oct 5 – 11 didn't load from LiteAPI; plans use the other check-in date.");
  // Nothing failed: no such line.
  const ok = await search(null);
  assert.ok(!ok.notes.some((n: any) => n.code === 'stay_window_failed'));
});

test('L4-D6: the stay is shorter than the trip (it starts on the landing day) → the note says when you land and why', async () => {
  const r = await search('2027-10-05');
  const note = r.notes.find((n: any) => n.code === 'stay_shorter');
  assert.equal(noteText(note, {}), 'You land on Wed Oct 6, so the stay is 5 nights (Oct 6 – 11).');
  assert.equal(r.notes.at(-1).code, 'stay_window_failed'); // the failed-window line comes after it
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.equal(noteText(result.notes.find((n: any) => n.code === 'stay_shorter'), brief), 'You land on Tue Oct 5, so the stay is 6 nights (Oct 5 – 11).');
});

test('L4-D13: a Searching step that finished with 0 passed shows the Designer line; other notes win; running steps stay quiet', () => {
  assert.equal(ZERO_PASSED_TEXT, "None passed. Next we'll show why, and any change that would work."); // R38 (L7-D2)
  assert.equal(stepNote({ status: 'done', passed: 0 }, 'done'), ZERO_PASSED_TEXT);
  assert.equal(stepNote({ status: 'done', passed: 3 }, 'done'), '');
  assert.equal(stepNote({ status: 'done', passed: 0, note: 'No nonstop flights; looking at 1 stop.' }, 'done'), 'No nonstop flights; looking at 1 stop.');
  assert.equal(stepNote({ status: 'running' }, 'now'), '');
});
