#!/usr/bin/env node
// DEMO-1 (#111): build fixtures/demo/samples.json, the instant sample trips a guest opens from Home (no search).
//
//   node scripts/build-samples.mjs <firestore-copy.json> [ideas.json]
//
// <firestore-copy.json>: { "runs/<id>": run, "run_results/<id>": snapshot } for the recorded real runs below (a
// read-only copy of Kamal's own Lisbon + Porto searches of 2026-11-21/22). Each is stored again under a fixed sample
// id, owned by the demo user, with the traveler's words replaced by neutral ones (no personal words kept). Prices,
// flights and hotels stay exactly as the providers answered, with their check date. [ideas.json]: one recorded
// Discover answer (lib/discover.ts cards) for the sample board. No key, no network, no paid call.

import fs from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { versionLabel, versionPlan } from '../src/ui/versions.js';

const places = JSON.parse(fs.readFileSync(new URL('../fixtures/places.json', import.meta.url), 'utf8'));
const [src, ideasFile] = process.argv.slice(2);
const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
const unpack = (t) => JSON.parse(t.startsWith('gz:') ? gunzipSync(Buffer.from(t.slice(3), 'base64')).toString('utf8') : t);
const pack = (o) => `gz:${gzipSync(Buffer.from(JSON.stringify(o), 'utf8')).toString('base64')}`;

const TEXT = 'Seattle to Lisbon and Porto in late February, 3 nights in each, then home. 2 adults. Luxury hotels, very walkable.';
const id = (n) => `5a3b1e00-0000-4000-8000-00000000000${n}`;
// [sample id, recorded run, label override]
const RUNS = [
  [id(1), 'b730b67a-f0b6-4998-a597-f4f77b2b2906', null],
  [id(2), '4b48b238-2326-4853-b240-2424507224c9', null],
  [id(3), 'ba041f22-f269-4afd-81fe-bf31508b2916', null],
  [id(4), 'd4deb906-4524-483a-a2e8-9b1da4f08a59', { label: 'Premium economy', sub: 'Same dates' }],
];
const KEEP = ['created_at', 'brief', 'config_version', 'status', 'sample', 'usd', 'ms', 'result_ms', 'plans', 'summary', 'thresholds', 'layout'];

const runs = [];
const results = [];
const picks = {};
const versions = [];
let base = null;
RUNS.forEach(([sid, rid, over], i) => {
  const r = raw[`runs/${rid}`];
  const s = raw[`run_results/${rid}`];
  if (!r || !s) throw new Error(`missing ${rid}`);
  const run = { id: sid, text: TEXT, steps: [] };
  for (const k of KEEP) if (r[k] !== undefined) run[k] = r[k];
  run.brief = { ...r.brief, text: TEXT };
  if (i > 0) { run.version_of = id(1); }
  if (/wife|husband|my (son|daughter|kid)/i.test(JSON.stringify(run))) throw new Error(`personal words left in ${rid}`);
  const result = unpack(s.json);
  if (/wife/i.test(JSON.stringify(result))) throw new Error(`personal words in result ${rid}`);
  runs.push(run);
  results.push({ run_id: sid, checked_at: s.checked_at, sample: false, relaxations: s.relaxations || [], json: pack(result), ...(s.prices ? { prices: { ...s.prices, run_id: sid } } : {}) });
  const p = result.plans[0];
  picks[sid] = { f: p.flights.map((f) => f.id), s: p.stays.map((x) => x.id) };
  if (i === 0) base = run.brief;
  const lab = over || (i === 0 ? versionLabel(base, base, places) : versionLabel(base, run.brief, places));
  const vp = versionPlan(result, run.brief, null);
  const d = run.brief.dates || {};
  versions.push({ id: `v${i}`, run: sid, label: lab.label, sub: i === 0 ? 'As asked' : lab.sub, state: 'landed', start: d.start, end: d.end, dest: 'lisbon+porto',
    ...(vp ? { total: Math.round(vp.total), per: vp.per, air: [...new Set(vp.flights.map((f) => f.airline).filter(Boolean))].join(' + '), hotel: vp.stays.map((x) => x.name).join(' + ') } : {}) });
});

// Starred hotels: the plan's two hotels and one more 5-star in each city (as the providers listed them).
const first = unpack(results[0].json);
const stars = [];
for (const c of first.cities) {
  const chosen = first.plans[0].stays.filter((x) => (c.stays || []).some((y) => y.id === x.id));
  const more = (c.stays || []).filter((x) => x.stars === 5 && !chosen.some((y) => y.hotel_id === x.hotel_id)).slice(0, 1);
  for (const x of [...chosen, ...more]) if (!stars.some((y) => y.hotel_id === x.hotel_id)) stars.push({ city: c.city, hotel_id: x.hotel_id, name: x.name, ...(x.stars ? { stars: x.stars } : {}), ...(x.area ? { area: String(x.area).slice(0, 60) } : {}), at: Date.parse(results[0].checked_at) });
}

const ideas = ideasFile ? JSON.parse(fs.readFileSync(ideasFile, 'utf8')) : null;
const out = {
  _about: 'DEMO-1 (#111): built by scripts/build-samples.mjs from recorded real runs (prices as checked then). Do not edit by hand.',
  trip: id(1),
  title: 'Lisbon + Porto in late February',
  sub: '2 adults · 3 nights each · 2 date versions and premium economy',
  checked: results[0].checked_at,
  runs, results, picks, stars,
  versions: { trip: id(1), chosen: id(1), versions },
  ...(ideas ? { ideas } : {}),
};
const file = new URL('../fixtures/demo/samples.json', import.meta.url);
fs.mkdirSync(new URL('.', file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out));
console.log(`fixtures/demo/samples.json: ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${runs.length} runs, ${stars.length} stars${ideas ? `, ${ideas.cards.length} ideas` : ''}`);
for (const v of versions) console.log(' ', v.id, v.label, '·', v.sub, '·', v.total, v.air, '·', v.hotel);
