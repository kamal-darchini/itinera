// HF-403 (live, rev 00194, 2026-11-22 22:38–22:44 UTC): every Anthropic call from Cloud Run got HTTP 403
// with no API error in the body, so the log said only "Anthropic HTTP 403". Now a failed call logs its status,
// content type, Anthropic's request-id and Cloudflare's cf-ray, and the start of a body that is not JSON
// (never the headers sent, never a key); a 403 with no JSON error body is tried once more after a short wait;
// a JSON 4xx never is. Stubbed fetch only: no network, $0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, fetchJson, fetchJsonEdgeRetry, describeHttpError, isEdgeBlock, bodySnippet, EDGE_RETRY } from '../../lib/http.ts';
import { readWithHaiku } from '../../lib/intake/haiku.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, NOW, TODAY, budgetFor, liveSettings, recorded } from './helpers.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const KEY = 'test-anthropic';

const WAF = `<!DOCTYPE html>
<html><head><title>Attention Required! | Cloudflare</title><style>body{color:red}</style><script>var x = 1;</script></head>
<body>  <h1>Sorry, you have been blocked</h1>
  <p>You are unable to access   api.anthropic.com</p> <p>token sk-ant-api03-abcdefghijklmnop leaked?</p></body></html>`;

type Step = { status: number; body?: any; headers?: Record<string, string> } | 'timeout';
const HTML_403: Step = { status: 403, body: WAF, headers: { 'content-type': 'text/html; charset=UTF-8', 'cf-ray': '8f1a2b3c4d5e6f70-SJC' } };
const JSON_403: Step = { status: 403, body: { type: 'error', error: { type: 'permission_error', message: 'Your API key does not have permission to use the specified resource.' } }, headers: { 'content-type': 'application/json', 'request-id': 'req_011CXyz' } };
const BAD_GATEWAY: Step = { status: 502, body: '<html><body>502 Bad Gateway</body></html>', headers: { 'content-type': 'text/html' } };

/** A fetch that plays steps in order (the last repeats), as the platform's fetch does: headers.get, text() once. */
function seq(steps: Step[], ok: any) {
  const calls: { url: string; init: any; at: number }[] = [];
  const fn = async (url: string, init: any = {}) => {
    calls.push({ url, init, at: Date.now() });
    const s = steps.length ? steps[Math.min(calls.length - 1, steps.length - 1)] : { status: 200, body: ok };
    if (calls.length > steps.length && ok !== undefined) return reply({ status: 200, body: ok });
    if (s === 'timeout') throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    return reply(s);
  };
  return { fn, calls };
}
function reply(s: { status: number; body?: any; headers?: Record<string, string> }) {
  const text = typeof s.body === 'string' ? s.body : s.body === undefined ? '' : JSON.stringify(s.body);
  const h = Object.fromEntries(Object.entries(s.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  let used = false;
  const read = async () => { if (used) throw new TypeError('Body is unusable: Body has already been read'); used = true; return text; };
  return { ok: s.status >= 200 && s.status < 300, status: s.status, headers: { get: (n: string) => h[n.toLowerCase()] ?? null }, text: read, json: async () => JSON.parse(await read()) };
}

async function quiet<T>(fn: () => Promise<T>): Promise<{ out: T; warns: string[]; logs: string[] }> {
  const warns: string[] = [];
  const logs: string[] = [];
  const w = console.warn;
  const l = console.log;
  console.warn = (...a: any[]) => { warns.push(a.join(' ')); };
  console.log = (...a: any[]) => { logs.push(a.join(' ')); };
  try { return { out: await fn(), warns, logs }; } finally { console.warn = w; console.log = l; }
}
const noSecrets = (lines: string[]) => {
  const all = lines.join('\n');
  assert.doesNotMatch(all, new RegExp(KEY));
  assert.doesNotMatch(all, /x-api-key|anthropic-version|sk-ant-api03/i);
};

// ---- What a failed response says -----------------------------------------------------------------

test('HF-403 · an HTML 403 keeps its content type, cf-ray and the start of its text (tags gone, key-like text masked); the message stays bare', async () => {
  const f = seq([HTML_403], undefined);
  const e: any = await fetchJson(f.fn as any, ANTHROPIC, { method: 'POST', headers: { 'x-api-key': KEY } }, 1000).catch((x) => x);
  assert.ok(e instanceof HttpError);
  assert.equal(e.message, 'HTTP 403 from api.anthropic.com', 'the message names only the status and host');
  assert.equal(e.detail, undefined);
  assert.deepEqual({ ...e.info, snippet: undefined }, { contentType: 'text/html; charset=UTF-8', cfRay: '8f1a2b3c4d5e6f70-SJC', json: false, snippet: undefined });
  assert.equal(e.info!.snippet, 'Attention Required! | Cloudflare Sorry, you have been blocked You are unable to access api.anthropic.com token [masked] leaked?');
  assert.ok(e.info!.snippet!.length <= 200);
  assert.equal(isEdgeBlock(e), true);
  assert.equal(describeHttpError(e), 'HTTP 403 (text/html; charset=UTF-8; cf-ray 8f1a2b3c4d5e6f70-SJC): body "Attention Required! | Cloudflare Sorry, you have been blocked You are unable to access api.anthropic.com token [masked] leaked?"');
  assert.equal(bodySnippet('x'.repeat(500)).length <= 200, true);
});

test('HF-403 · a JSON 403 is the API\'s own refusal: its type and message, its request-id; not an edge block', async () => {
  const e: any = await fetchJson(seq([JSON_403], undefined).fn as any, ANTHROPIC, {}, 1000).catch((x) => x);
  assert.deepEqual(e.detail, { type: 'permission_error', message: 'Your API key does not have permission to use the specified resource.' });
  assert.equal(e.info.json, true);
  assert.equal(e.info.requestId, 'req_011CXyz');
  assert.equal(e.info.snippet, undefined);
  assert.equal(isEdgeBlock(e), false);
  assert.equal(describeHttpError(e), 'HTTP 403 (application/json; request-id req_011CXyz): permission_error Your API key does not have permission to use the specified resource.');
  // An empty 403 (no body at all) is not the API's refusal either.
  const empty: any = await fetchJson(seq([{ status: 403 }], undefined).fn as any, ANTHROPIC, {}, 1000).catch((x) => x);
  assert.equal(isEdgeBlock(empty), true);
  assert.equal(describeHttpError(empty), 'HTTP 403: no JSON body');
  // The older stubs (json() only, or text() empty) still give the API's error.
  const old: any = await fetchJson((async () => ({ ok: false, status: 400, json: async () => ({ error: { type: 'invalid_request_error', message: 'm' } }), text: async () => '' })) as any, ANTHROPIC, {}, 1000).catch((x) => x);
  assert.deepEqual(old.detail, { type: 'invalid_request_error', message: 'm' });
  assert.equal(isEdgeBlock(old), false);
});

// ---- One more try: only for a 403 with no JSON error body ------------------------------------------

test('HF-403 · fetchJsonEdgeRetry: an HTML 403 is tried once more after the wait; twice is the end; a JSON 403, a 502 and a timeout are not tried again here', async () => {
  EDGE_RETRY.ms = 40;
  try {
    const ok = { content: [] };
    const once = seq([HTML_403], ok);
    const retried: HttpError[] = [];
    assert.deepEqual(await fetchJsonEdgeRetry(once.fn as any, ANTHROPIC, {}, 1000, (e) => retried.push(e)), ok);
    assert.equal(once.calls.length, 2);
    assert.equal(retried.length, 1);
    assert.ok(once.calls[1].at - once.calls[0].at >= 35, 'a short wait between the tries');
    const twice = seq([HTML_403, HTML_403, HTML_403], ok);
    await assert.rejects(fetchJsonEdgeRetry(twice.fn as any, ANTHROPIC, {}, 1000), (e: any) => e instanceof HttpError && e.status === 403);
    assert.equal(twice.calls.length, 2, 'one more try, never two');
    for (const s of [JSON_403, BAD_GATEWAY, 'timeout' as Step]) {
      const f = seq([s], ok);
      await assert.rejects(fetchJsonEdgeRetry(f.fn as any, ANTHROPIC, {}, 1000));
      assert.equal(f.calls.length, 1, JSON.stringify(s).slice(0, 30));
    }
  } finally { EDGE_RETRY.ms = 500; }
});

// ---- The callers ------------------------------------------------------------------------------------

test('HF-403 · the trip reading: an HTML 403 then 200 reads (2 calls, one line saying it tried again); a JSON 403 is 1 call; 502 and a timeout keep their one retry; no key in any line', async () => {
  EDGE_RETRY.ms = 0;
  try {
    const good = recorded('anthropic-intake.json');
    const cases: [string, Step[], number, boolean | string][] = [
      ['HTML 403 then ok', [HTML_403], 2, true],
      ['HTML 403 twice', [HTML_403, HTML_403], 2, 'http_403'],
      ['JSON 403', [JSON_403, JSON_403], 1, 'http_403'],
      ['502 twice', [BAD_GATEWAY, BAD_GATEWAY], 2, 'http_502'],
      ['timeout twice', ['timeout', 'timeout'], 2, 'timeout'],
    ];
    for (const [name, steps, calls, outcome] of cases) {
      const settings = liveSettings();
      const { budget } = budgetFor(settings);
      const f = seq(steps, outcome === true ? good : undefined);
      const { out, warns } = await quiet(() => readWithHaiku('Lisbon from Seattle, Oct 4 – 11, 2 adults', TODAY, data.places, { settings, budget, fetch: f.fn as any }));
      assert.equal(f.calls.length, calls, `${name}: calls`);
      if (outcome === true) assert.equal(out.ok, true, name);
      else assert.deepEqual([out.ok, (out as any).reason], [false, outcome], name);
      assert.equal((await budget.usage()).llm_usd_today, outcome === true ? out.usd : 0, `${name}: a failed call is not billed`);
      noSecrets(warns);
      if (name.startsWith('HTML')) {
        assert.ok(warns.some((w) => w.startsWith('[intake] Anthropic HTTP 403 (text/html; charset=UTF-8; cf-ray 8f1a2b3c4d5e6f70-SJC): body "Attention Required!') && w.endsWith('; one more try')), `${name}: the first try said`);
      }
      if (name === 'JSON 403') assert.deepEqual(warns, ['[intake] Anthropic HTTP 403 (application/json; request-id req_011CXyz): permission_error Your API key does not have permission to use the specified resource.']);
      if (name === '502 twice') assert.ok(warns.every((w) => /^\[intake\] Anthropic HTTP 502 \(text\/html\): body "502 Bad Gateway"$/.test(w)) && warns.length === 2, warns.join(' | '));
    }
  } finally { EDGE_RETRY.ms = 500; }
});

test('HF-403 · Ask: an HTML 403 twice is a 502 for the page after 2 calls (logged with where it came from); then 200 answers; a JSON 403 is 1 call', async () => {
  EDGE_RETRY.ms = 0;
  try {
    const answer = { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: 'Hello. Tell me about your trip.', source: 'general' }], cites: [], change_said: 'none' }) }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 20 } };
    const run = async (steps: Step[], ok?: any) => {
      const settings = liveSettings();
      const store = new MemoryStore();
      const { budget } = budgetFor(settings, store);
      const f = seq(steps, ok);
      const { out, warns } = await quiet(() => askItinera({ screen: 'home', message: 'hi', today: '2026-11-16' }, { settings, budget, store, fetch: f.fn as any, sources: { sample: false }, data, env: {}, now: () => NOW } as any));
      return { r: out, warns, calls: f.calls.length, usd: (await budget.usage()).llm_usd_today };
    };
    const blocked = await run([HTML_403, HTML_403]);
    assert.deepEqual([blocked.r.status, blocked.r.body.reason, blocked.calls, blocked.usd], [502, 'llm', 2, 0]);
    assert.equal(blocked.r.log.reason, 'http_403');
    assert.equal(blocked.warns.filter((w) => w.startsWith('[ask] Anthropic HTTP 403 (text/html; charset=UTF-8; cf-ray 8f1a2b3c4d5e6f70-SJC): body "Attention Required!')).length, 2, blocked.warns.join(' | '));
    noSecrets(blocked.warns);
    const passed = await run([HTML_403], answer);
    assert.deepEqual([passed.r.status, passed.calls], [200, 2]);
    const refused = await run([JSON_403, JSON_403]);
    assert.deepEqual([refused.r.status, refused.calls], [502, 1]);
    assert.ok(refused.warns.includes('[ask] Anthropic HTTP 403 (application/json; request-id req_011CXyz): permission_error Your API key does not have permission to use the specified resource.'));
  } finally { EDGE_RETRY.ms = 500; }
});

test('HF-403 · every Anthropic caller goes through fetchAnthropic and logs with logAnthropicError (ask, intake, layout, arrange, places, entry, guide)', () => {
  const files: Record<string, string[]> = {
    'lib/ask/loop.ts': ['ask'], 'lib/intake/haiku.ts': ['intake'], 'lib/layout.ts': ['layout', 'arrange'],
    'lib/places-learned.ts': ['places'], 'lib/entry-sources.ts': ['entry'], 'lib/city-guide.ts': ['guide'],
  };
  for (const [file, tags] of Object.entries(files)) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.doesNotMatch(src, /fetchJson\(deps\.fetch, ANTHROPIC_URL/, file);
    assert.doesNotMatch(src, /console\.warn\(`\[\w+\] Anthropic HTTP/, `${file}: the old bare line`);
    for (const t of tags) {
      assert.match(src, new RegExp(`fetchAnthropic\\([\\s\\S]*?'${t}'\\)`), `${file}: ${t} call`);
      assert.match(src, new RegExp(`logAnthropicError\\('${t}', e\\)`), `${file}: ${t} log`);
    }
  }
});
