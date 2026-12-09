// The eval runner, the one entry (npm run eval; decision #123, docs/agentic/plan.md Step 1). Runs every case in
// evals/datasets/chat.json through the real chat loop with a model adapter, scores each run on every
// dimension in graders/code/, prints a table and writes evals/results/<date>-<mode>.json.
//   npm run eval -- [--mode scripted|live] [--runs N] [--case ID] [--verbose]
// scripted (default) is offline and $0. live is a stub until day 2.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { askRoundUsd } from '../lib/ask/loop.ts';
import { scripted } from './adapters/scripted.ts';
import { live } from './adapters/live.ts';
import { runCase, loadDataset, type CaseRun, type ModelAdapter } from './harness/chat.ts';
import type { Grade, Grader } from './graders/types.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RESULTS = path.join(HERE, 'results');
const ADAPTERS: Record<string, ModelAdapter> = { scripted, live };

export async function loadGraders(): Promise<Grader[]> {
  const dir = path.join(HERE, 'graders', 'code');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).sort();
  return Promise.all(files.map(async (f) => (await import(pathToFileURL(path.join(dir, f)).href)).default as Grader));
}

const hash = (x: any) => (x === undefined ? '' : crypto.createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, 12));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 1);
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
type Tokens = { input: number; output: number; cache_read: number; cache_write: number };
const noTokens = (): Tokens => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 });

/** Tokens and $ of every model round in a case run, from the responses' usage (never estimated). */
function spend(run: CaseRun) {
  const t = noTokens();
  let usd = 0;
  for (const s of run.sessions) for (const resp of s.responses) {
    const u = resp?.usage;
    if (!u) continue;
    t.input += u.input_tokens || 0; t.output += u.output_tokens || 0;
    t.cache_read += u.cache_read_input_tokens || 0; t.cache_write += u.cache_creation_input_tokens || 0;
    usd += askRoundUsd(u, run.settings);
  }
  return { tokens: t, usd };
}

export type EvalOpts = { mode?: string; runs?: number; caseId?: number; write?: boolean; print?: boolean; verbose?: boolean };

/** The app's own run logs ([ask], [run]…) would bury the table; --verbose keeps them. */
function mute() {
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  console.log = console.info = console.warn = console.error = () => {};
  return () => Object.assign(console, saved);
}
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function runEvals(o: EvalOpts = {}) {
  const mode = o.mode || 'scripted';
  const adapter = ADAPTERS[mode];
  if (!adapter) throw new Error(`unknown mode ${mode} (have ${Object.keys(ADAPTERS).join(', ')})`);
  if (adapter.disabled) throw new Error(adapter.disabled);
  const runs = Math.max(1, o.runs || 1);
  const fx = loadDataset();
  const cases = fx.cases.filter((c: any) => o.caseId === undefined || c.id === o.caseId);
  if (!cases.length) throw new Error(`no case ${o.caseId}`);
  const graders = await loadGraders();
  const dims = graders.map((g) => g.dimension);
  let model = '', system: string | undefined, tools: any;
  const total = noTokens();
  let usd = 0;

  const out: any[] = [];
  for (const c of cases) {
    const perDim: Record<string, Grade[]> = Object.fromEntries(dims.map((d) => [d, []]));
    const tokens = noTokens();
    let caseUsd = 0;
    let allPass = 0;
    for (let i = 0; i < runs; i++) {
      let run: CaseRun | null = null;
      let error = '';
      const quiet = o.verbose ? null : mute();
      try { run = await runCase(c, adapter, fx.pages); } catch (e: any) { error = String(e?.message || e); } finally { quiet?.(); }
      let ok = true;
      for (const g of graders) {
        let grade: Grade;
        if (!run) grade = { score: 0, reason: `run failed: ${error}` };
        else { try { grade = g.grade({ c, expect: c.expect, run }); } catch (e: any) { grade = { score: 0, reason: `grader error: ${e?.message || e}` }; } }
        perDim[g.dimension].push(grade);
        if (grade && grade.score < 1) ok = false;
      }
      if (ok) allPass++;
      if (run) {
        const req = run.session.reqs[0];
        if (req) { model ||= req.model; system ??= req.system?.[0]?.text; tools ??= req.tools; }
        const s = spend(run);
        for (const k of Object.keys(tokens) as (keyof Tokens)[]) { tokens[k] += s.tokens[k]; total[k] += s.tokens[k]; }
        caseUsd += s.usd; usd += s.usd;
      }
    }
    const dimensions: Record<string, any> = {};
    for (const d of dims) {
      const graded = perDim[d].filter((g): g is NonNullable<Grade> => g !== null);
      dimensions[d] = graded.length ? { pass_rate: round(mean(graded.map((g) => g.score))), runs: graded } : { pass_rate: null, runs: [] };
    }
    out.push({ id: c.id, screen: c.screen, message: c.message, pass_rate: round(allPass / runs), dimensions, tokens, usd: round(caseUsd, 6) });
  }

  const dimSummary: Record<string, { pass_rate: number | null; graded: number }> = {};
  const allScores: number[] = [];
  for (const d of dims) {
    const scores = out.flatMap((c) => c.dimensions[d].runs.map((g: any) => g.score));
    allScores.push(...scores);
    dimSummary[d] = { pass_rate: scores.length ? round(mean(scores)) : null, graded: scores.length };
  }
  const result = {
    date: new Date().toISOString(), mode, model, prompt_hash: hash(system), tools_hash: hash(tools), runs,
    cases: out.length, case_filter: o.caseId ?? null,
    overall: round(mean(allScores)), cases_all_pass: round(mean(out.map((c) => c.pass_rate))),
    dimensions: dimSummary, tokens: total, usd: round(usd, 6),
    results: out,
  };
  if (o.print !== false) print(result, graders);
  if (o.write !== false) {
    fs.mkdirSync(RESULTS, { recursive: true });
    const file = path.join(RESULTS, `${localDay()}-${mode}${o.caseId !== undefined ? `-case${o.caseId}` : ''}.json`);
    fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
    if (o.print !== false) console.log(`\nwrote ${path.relative(process.cwd(), file)}`);
  }
  return result;
}

const pct = (x: number | null) => (x === null ? '   n/a' : `${(x * 100).toFixed(1).padStart(5)}%`);

function print(r: any, graders: Grader[]) {
  console.log(`\nAsk evals · mode ${r.mode} · model ${r.model || '-'} · prompt ${r.prompt_hash} · ${r.cases} cases × ${r.runs} run(s)\n`);
  console.log('dimension   pass    graded  what it checks');
  for (const g of graders) { const d = r.dimensions[g.dimension]; console.log(`${g.dimension.padEnd(10)} ${pct(d.pass_rate)}  ${String(d.graded).padStart(6)}  ${g.about}`); }
  console.log(`\noverall ${pct(r.overall)} · cases passing every dimension ${pct(r.cases_all_pass)} · tokens in ${r.tokens.input} out ${r.tokens.output} cache read ${r.tokens.cache_read} write ${r.tokens.cache_write} · cost $${r.usd.toFixed(4)}`);
  const fails = r.results.flatMap((c: any) => Object.entries<any>(c.dimensions).flatMap(([d, v]) => v.runs.filter((g: any) => g.score < 1).map((g: any) => `  case ${c.id} · ${d}: ${g.reason}`)));
  if (fails.length) console.log(`\nfailures (${fails.length}):\n${fails.slice(0, 40).join('\n')}`);
  if (r.runs > 1) {
    const flaky = r.results.filter((c: any) => c.pass_rate > 0 && c.pass_rate < 1);
    if (flaky.length) console.log(`\nvaries across runs: ${flaky.map((c: any) => `case ${c.id} ${pct(c.pass_rate)}`).join(', ')}`);
  }
}

function args(argv: string[]): EvalOpts {
  const o: EvalOpts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--mode') { o.mode = v; i++; }
    else if (a === '--runs') { o.runs = Number(v); i++; }
    else if (a === '--case') { o.caseId = Number(v); i++; }
    else if (a === '--verbose') o.verbose = true;
    else throw new Error(`unknown argument ${a} (use --mode, --runs, --case, --verbose)`);
  }
  return o;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runEvals(args(process.argv.slice(2))).then((r) => { process.exitCode = r.overall === 1 ? 0 : 1; }, (e) => { console.error(String(e?.message || e)); process.exitCode = 2; });
}
