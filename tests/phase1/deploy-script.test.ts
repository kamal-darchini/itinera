// deploy/deploy.sh against a fake gcloud (tests/phase1/stubs/gcloud): no
// cloud call is made. Checks that a redeploy keeps Kamal's switches and that a
// first deploy starts with paid calls off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STUBS = path.join(ROOT, 'tests', 'phase1', 'stubs');

function deploy(startEnv: Record<string, string> | null, goAhead = 'yes') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itinera-deploy-'));
  const state = path.join(dir, 'service.json');
  const log = path.join(dir, 'calls.log');
  if (startEnv) fs.writeFileSync(state, JSON.stringify({ env: startEnv }));
  const env: Record<string, string> = { ...process.env as any, PATH: `${STUBS}:${process.env.PATH}`, STUB_STATE: state, STUB_LOG: log };
  if (goAhead) env.I_HAVE_KAMALS_GO_AHEAD = goAhead; else delete env.I_HAVE_KAMALS_GO_AHEAD;
  const r = spawnSync('bash', ['deploy/deploy.sh'], { cwd: ROOT, env: env as NodeJS.ProcessEnv, encoding: 'utf8' });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const after = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')).env : null;
  return { code: r.status, out: r.stdout + r.stderr, calls, after, deployCall: calls.find((c: string[]) => c[0] === 'run' && c[1] === 'deploy') };
}

test('deploy.sh refuses to run without Kamal\'s go-ahead, and makes no gcloud call', () => {
  const r = deploy(null, '');
  assert.notEqual(r.code, 0);
  assert.match(r.out, /Refusing to run/);
  assert.equal(r.calls.length, 0);
});

test('First deploy (no service yet): --set-env-vars with paid calls OFF; switches printed', () => {
  const r = deploy(null);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.deployCall.includes('--set-env-vars'));
  assert.ok(!r.deployCall.includes('--update-env-vars'));
  assert.equal(r.after.ITINERA_SEARCH_ENABLED, 'false');
  assert.equal(r.after.ITINERA_STORE, 'firestore');
  assert.match(r.out, /ITINERA_SEARCH_ENABLED=false/);
  assert.match(r.out, /ITINERA_FLIGHT_SOURCE=\(not set/);
  assert.match(r.out, /ITINERA_ALLOW_UNLINKED_STAYS=\(not set/);
});

test('Redeploy keeps Kamal\'s switches: only --update-env-vars with image-level keys; values printed unchanged', () => {
  const r = deploy({ ITINERA_SEARCH_ENABLED: 'true', ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_STORE: 'firestore' });
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.deployCall.includes('--set-env-vars'), 'never --set-env-vars on an existing service');
  const upd = r.deployCall[r.deployCall.indexOf('--update-env-vars') + 1];
  assert.doesNotMatch(upd, /ITINERA_SEARCH_ENABLED|ITINERA_FLIGHT_SOURCE|ITINERA_ALLOW_UNLINKED_STAYS/);
  assert.deepEqual([r.after.ITINERA_SEARCH_ENABLED, r.after.ITINERA_FLIGHT_SOURCE, r.after.ITINERA_ALLOW_UNLINKED_STAYS], ['true', 'ignav', 'true']);
  assert.match(r.out, /ITINERA_SEARCH_ENABLED=true\n\s+ITINERA_FLIGHT_SOURCE=ignav\n\s+ITINERA_ALLOW_UNLINKED_STAYS=true/);
});

test('Redeploy of a service without the kill switch set: adds ITINERA_SEARCH_ENABLED=false (fails closed), keeps the rest', () => {
  const r = deploy({ ITINERA_FLIGHT_SOURCE: 'ignav' });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual([r.after.ITINERA_SEARCH_ENABLED, r.after.ITINERA_FLIGHT_SOURCE], ['false', 'ignav']);
});

test('One page is main (#92): every deploy sets ITINERA_ONE_PAGE=true (never inherits an old false); NEXT=1 is a new no-traffic revision tagged next; CLASSIC=1 builds the old flow', () => {
  const r = deploy({ ITINERA_SEARCH_ENABLED: 'true', ITINERA_ONE_PAGE: 'false' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.deployCall[r.deployCall.indexOf('--update-env-vars') + 1], /ITINERA_ONE_PAGE=true/);
  assert.equal(r.after.ITINERA_ONE_PAGE, 'true');
  assert.ok(!r.deployCall.includes('--no-traffic') && !r.deployCall.includes('--tag'));
  const prev = process.env.NEXT;
  process.env.NEXT = '1';
  try {
    const n = deploy({ ITINERA_SEARCH_ENABLED: 'true' });
    assert.equal(n.code, 0, n.out);
    assert.match(n.deployCall[n.deployCall.indexOf('--update-env-vars') + 1], /ITINERA_ONE_PAGE=true/);
    assert.ok(n.deployCall.includes('--no-traffic'));
    assert.equal(n.deployCall[n.deployCall.indexOf('--tag') + 1], 'next');
    assert.ok(!n.calls.some((c: string[]) => c[0] === 'run' && c[2] === 'update-traffic'), 'traffic is never moved');
  } finally { if (prev === undefined) delete process.env.NEXT; else process.env.NEXT = prev; }
  const prevC = process.env.CLASSIC;
  process.env.CLASSIC = '1';
  try {
    const c = deploy({ ITINERA_SEARCH_ENABLED: 'true', ITINERA_ONE_PAGE: 'true' });
    assert.equal(c.code, 0, c.out);
    assert.match(c.deployCall[c.deployCall.indexOf('--update-env-vars') + 1], /ITINERA_ONE_PAGE=false/);
  } finally { if (prevC === undefined) delete process.env.CLASSIC; else process.env.CLASSIC = prevC; }
});

test('Redeploy carries the own domain over (docs/domain.md): ITINERA_PUBLIC_URL and the redirect flag kept and printed', () => {
  const r = deploy({ ITINERA_SEARCH_ENABLED: 'true', ITINERA_PUBLIC_URL: 'https://itinera.io', ITINERA_REDIRECT_TO_PUBLIC: 'false' });
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.deployCall[r.deployCall.indexOf('--update-env-vars') + 1], /ITINERA_PUBLIC_URL|ITINERA_REDIRECT_TO_PUBLIC/);
  assert.equal(r.after.ITINERA_PUBLIC_URL, 'https://itinera.io');
  assert.equal(r.after.ITINERA_REDIRECT_TO_PUBLIC, 'false');
  assert.match(r.out, /ITINERA_PUBLIC_URL=https:\/\/itinera\.io/);
  assert.match(r.out, /ITINERA_REDIRECT_TO_PUBLIC=false/);
});

test('deploy.sh parses with bash -n', () => {
  execFileSync('bash', ['-n', path.join(ROOT, 'deploy/deploy.sh')]);
});
