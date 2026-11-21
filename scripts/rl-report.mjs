#!/usr/bin/env node
// Roadmap #8: critic score against the traveler's rating, from run records.
// Roadmap #7: also "Which would you book?" (chosen_plan) per run and in total.
//
//   npm run rl:report                         runs from the configured store (memory → none)
//   ITINERA_STORE=firestore GOOGLE_CLOUD_PROJECT=itinera-514907 npm run rl:report
//                                             Firestore, read-only (one read per run, ≤ --limit)
//   npm run rl:report -- --file runs.json     a JSON export: an array of run records, or { runs: [...] }
//   options: --limit N (default 200), --json (machine-readable)
//
// Read-only: it never writes a run. A run without a critic score (from before
// roadmap #8) is scored here from its share-link snapshot when the store has
// one, or from an inline `result` in a file; that score is shown, not saved.
// No paid call: no provider, no Anthropic.

import { gunzipSync } from 'node:zlib';
const unpack = (t) => JSON.parse(t.startsWith('gz:') ? gunzipSync(Buffer.from(t.slice(3), 'base64')).toString('utf8') : t);
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { criticScore, criticVsRating, CRITIC_VERSION } from '../src/curation/critic.js';

function args(argv) {
  const out = { file: null, limit: 200, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file') out.file = argv[++i];
    else if (argv[i] === '--limit') out.limit = Math.max(1, Math.min(1000, Number(argv[++i]) || 200));
    else if (argv[i] === '--json') out.json = true;
  }
  return out;
}

/** Score a run that has none yet, from a result we have (never saved). */
function rescore(run, result) {
  if (typeof run.critic_score === 'number' || !result) return run;
  const c = criticScore(result, run.brief, { intakeSource: run.intake ? run.intake.source : null });
  return { ...run, critic_score: c.score, critic: c, rescored: true };
}

async function fromFile(path) {
  const body = JSON.parse(fs.readFileSync(path, 'utf8'));
  const runs = Array.isArray(body) ? body : body.runs || [];
  return runs.map((r) => rescore(r, r.result));
}

async function fromStore(limit) {
  const { readSettings } = await import('../lib/settings.ts');
  const { getStore } = await import('../lib/store/index.ts');
  const settings = readSettings();
  const store = await getStore(settings);
  if (!store.listRuns) throw new Error('This store cannot list runs.');
  const runs = await store.listRuns(limit);
  const out = [];
  for (const r of runs) {
    if (typeof r.critic_score !== 'number' && r.status === 'done' && r.rating) {
      const snap = await store.getResult(r.cache_of || r.id).catch(() => null);
      out.push(rescore(r, snap ? unpack(snap.json) : null));
    } else out.push(r);
  }
  return { runs: out, store: settings.store };
}

const pad = (s, n) => String(s).padEnd(n);
const num = (x) => (x === null || x === undefined ? '-' : String(x));

export function formatReport(rep, source) {
  const lines = [];
  lines.push(`Critic against rating (${CRITIC_VERSION}) · ${source}`);
  lines.push(`Runs ${rep.runs} · finished ${rep.finished} · with a critic score ${rep.scored} · rated ${rep.rated}${rep.sample_rated ? ` (${rep.sample_rated} on sample data, left out)` : ''}`);
  const ch = Object.entries(rep.chosen || {});
  if (ch.length) lines.push(`Which would you book: ${ch.map(([k, n]) => `${k === 'none' ? 'none of these' : k} ${n}`).join(' · ')}`);
  if (!rep.pairs.length) {
    lines.push('No live run has both a critic score and a rating yet.');
    return lines.join('\n');
  }
  lines.push('');
  lines.push(`${pad('rating', 8)}${pad('runs', 6)}critic avg`);
  for (let v = 1; v <= 5; v++) lines.push(`${pad(v, 8)}${pad(rep.by_rating[v].runs, 6)}${num(rep.by_rating[v].critic_avg)}`);
  lines.push('');
  lines.push(`Pearson ${num(rep.pearson)} · Spearman ${num(rep.spearman)} (n = ${rep.pairs.length}${rep.pairs.length < 20 ? ', too few to trust' : ''})`);
  lines.push('');
  lines.push(`${pad('run', 38)}${pad('critic', 8)}${pad('rating', 8)}${pad('would book', 13)}checks honesty caveats spread intake`);
  for (const p of rep.pairs) {
    const q = p.parts || {};
    lines.push(`${pad(p.id, 38)}${pad(p.critic, 8)}${pad(p.rating, 8)}${pad(p.chosen_plan || '-', 13)}${[q.checks, q.honesty, q.caveats, q.spread, q.intake].map((x) => pad(num(x), 7)).join('')}`.trimEnd());
  }
  return lines.join('\n');
}

async function main() {
  const a = args(process.argv.slice(2));
  const { runs, store } = a.file ? { runs: await fromFile(a.file), store: `file ${a.file}` } : await fromStore(a.limit);
  const rep = criticVsRating(runs);
  if (a.json) console.log(JSON.stringify(rep, null, 2));
  else console.log(formatReport(rep, a.file ? store : `store: ${store}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`rl:report failed: ${e?.message || e}`); process.exit(1); });
}
