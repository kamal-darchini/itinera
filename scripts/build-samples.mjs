#!/usr/bin/env node
// DEMO-2 (decision #112): build fixtures/demo/samples.json, the instant sample trips a guest opens from Home (no search).
//
//   node scripts/build-samples.mjs <state.json>
//
// <state.json> is what scripts/capture-samples.mjs kept: one made-up trip searched with the real providers and the
// in-memory store (nobody's data, no database). Prices, flights and hotels stay exactly as the providers answered,
// with their check date; internal notes are stripped. No key, no network, no paid call, no database.

import fs from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { versionLabel, versionPlan } from '../src/ui/versions.js';

const places = JSON.parse(fs.readFileSync(new URL('../fixtures/places.json', import.meta.url), 'utf8'));
const state = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const unpack = (t) => JSON.parse(t.startsWith('gz:') ? gunzipSync(Buffer.from(t.slice(3), 'base64')).toString('utf8') : t);
const pack = (o) => `gz:${gzipSync(Buffer.from(JSON.stringify(o), 'utf8')).toString('base64')}`;
const stored = (kind, id) => { const x = state.store[kind].find(([k]) => k === id); if (!x) throw new Error(`missing ${kind} ${id}`); return x[1]; };

// New ids: the DEMO-1 samples' ids are retired (lib/samples.ts) and never used again.
const id = (n) => `7c1d2e00-0000-4000-8000-00000000000${n}`;
const RUNS = [[id(1), state.trip], [id(2), state.version]];
const KEEP = ['created_at', 'brief', 'config_version', 'status', 'sample', 'usd', 'ms', 'result_ms', 'plans', 'summary', 'thresholds', 'layout'];

/** Without the team's notes: keys that start with "_" and any text that names a person. */
const clean = (v) => {
  if (Array.isArray(v)) return v.map(clean);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k, x]) => !k.startsWith('_') && !(typeof x === 'string' && /kamal/i.test(x))).map(([k, x]) => [k, clean(x)]));
};

// PLACE-1: the text says the nights the page shows (the flight out lands the next day, so Lisbon's 3 are 2 at the hotel;
// dates.lead counts that travel day), and a heading never says a wish the text doesn't have.
const SHOWN_TEXT = 'Two friends from San Francisco, Lisbon 2 nights then Porto 3 nights, late April 2027, flying between, about $4,500';
const LEAD_DAYS = 1;
const SAMPLE_REV = 2;
const HEADINGS = { "Nonstop, as you'd like": 'Nonstop' };
const plainHeadings = (result) => { for (const st of Object.values(result.arrange?.steps || {})) for (const g of st.groups || []) g.title = HEADINGS[g.title] || g.title; return result; };

const runs = [];
const results = [];
const picks = {};
const versions = [];
const row = (v, p) => ({ ...v, total: Math.round(p.total), per: p.per, air: [...new Set(p.flights.map((f) => f.airline).filter(Boolean))].join(' + '), hotel: p.stays.map((x) => x.name).join(' + ') });
let first = null;
RUNS.forEach(([sid, rid], i) => {
  const r = stored('runs', rid);
  const s = stored('results', rid);
  const run = { id: sid, text: SHOWN_TEXT, steps: [], sample_rev: SAMPLE_REV };
  for (const k of KEEP) if (r[k] !== undefined) run[k] = r[k];
  // A place the app knows is not an unknown place.
  run.brief = { ...r.brief, unknown_places: (r.brief.unknown_places || []).filter((u) => !Object.values(places.cities).some((c) => c.name === u.name)) };
  run.brief = { ...run.brief, text: SHOWN_TEXT, dates: { ...run.brief.dates, lead: LEAD_DAYS } };
  if (i > 0) run.version_of = id(1);
  const result = plainHeadings(clean(unpack(s.json)));
  runs.push(clean(run));
  results.push({ run_id: sid, checked_at: s.checked_at, sample: false, relaxations: s.relaxations || [], json: pack(result), ...(s.prices ? { prices: clean({ ...s.prices, run_id: sid }) } : {}) });
  const p = result.plans[0];
  picks[sid] = { f: p.flights.map((f) => f.id), s: p.stays.map((x) => x.id) };
  if (i === 0) first = { brief: run.brief, result };
  const lab = versionLabel(first.brief, run.brief, places);
  const d = run.brief.dates;
  versions.push(row({ id: `v${i}`, run: sid, label: lab.label, sub: i === 0 ? 'As asked' : lab.sub, state: 'landed', start: d.start, end: d.end, dest: 'lisbon+porto' }, versionPlan(result, run.brief, null)));
});

// The premium economy version: the same trip with the checked flight in that cabin (its cheapest fare), as the page builds it.
const cabins = {};
if (state.cabin && state.cabin.flights.length) {
  const c = { ...clean(state.cabin), run_id: id(1) };
  cabins[`${id(1)}:${c.cabin}:${c.leg}`] = c;
  const at = first.result.legs.findIndex((l) => l.key === c.leg);
  const p = first.result.plans[0];
  const best = c.flights.filter((f) => Number.isFinite(f.total)).sort((a, b) => a.total - b.total)[0];
  const flights = p.flights.map((f, i) => (i === at ? best : f));
  const total = [...flights, ...p.stays].reduce((t, x) => t + x.total, 0);
  const d = first.brief.dates;
  versions.push(row({ id: 'v2', run: id(1), cabin: c.cabin, label: 'Premium economy', sub: 'Same dates and hotels', state: 'landed', start: d.start, end: d.end, dest: 'lisbon+porto' }, { flights, stays: p.stays, total, per: Math.round(total / first.brief.travelers.adults) }));
}

// Starred hotels: the plan's two hotels and one more 5-star in each city (as the providers listed them).
const stars = [];
for (const c of first.result.cities) {
  const chosen = first.result.plans[0].stays.filter((x) => (c.stays || []).some((y) => y.id === x.id));
  const more = (c.stays || []).filter((x) => x.stars === 5 && !chosen.some((y) => y.hotel_id === x.hotel_id)).slice(0, 1);
  for (const x of [...chosen, ...more]) if (!stars.some((y) => y.hotel_id === x.hotel_id)) stars.push({ city: c.city, hotel_id: x.hotel_id, name: x.name, ...(Number.isFinite(x.stars) ? { stars: x.stars } : {}), ...(x.area ? { area: String(x.area).slice(0, 60) } : {}), at: Date.parse(results[0].checked_at) });
}

// The places the app looked up for these samples (San Francisco and the ideas), so a new instance knows them too.
const kept = state.store.results.find(([k]) => k === 'places_learned');
const learned = kept ? unpack(kept[1].json) : { cities: {}, airports: {} };

const ideas = state.ideas ? { ...clean(state.ideas), id: '7c1d2e00-0000-4000-8000-0000000000d1' } : null;
const out = {
  about: 'Built by scripts/build-samples.mjs from scripts/capture-samples.mjs: a made-up trip, prices as the providers answered then. Do not edit by hand.',
  trip: id(1),
  title: 'Lisbon + Porto in late April',
  sub: `2 adults · ${versions[0].label} · a later week${versions.length > 2 ? ' and premium economy' : ''}`,
  checked: results[0].checked_at,
  runs, results, picks, stars, cabins, learned,
  versions: { trip: id(1), chosen: id(1), versions },
  ...(ideas ? { ideas } : {}),
};
const file = new URL('../fixtures/demo/samples.json', import.meta.url);
fs.mkdirSync(new URL('.', file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out));
console.log(`fixtures/demo/samples.json: ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${runs.length} runs, ${stars.length} stars${ideas ? `, ${ideas.cards.length} ideas` : ''}, learned ${Object.keys(learned.cities).join(', ')}`);
for (const v of versions) console.log(' ', v.id, v.label, '·', v.sub, '·', v.total, v.air, '·', v.hotel);
for (const x of first.result.plans[0].stays) console.log('  stay', x.name, x.check_in_date, x.check_out_date);
