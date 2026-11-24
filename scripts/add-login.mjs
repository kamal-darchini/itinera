#!/usr/bin/env node
// Decision #90: make one sign-in line for ITINERA_LOGINS (Secret Manager `itinera-logins`).
//
//   node scripts/add-login.mjs [existing-lines-file]
//
// Asks for a username and a password (hidden, asked twice). Prompts go to the terminal
// (stderr); stdout gets ONLY the lines, so it can be piped straight into Secret Manager:
//
//   node scripts/add-login.mjs | gcloud secrets versions add itinera-logins --data-file=- --project itinera-514907
//
// With a file of existing lines, it prints those lines (minus any old line for the same
// name, so this also changes a password) and then the new one. The password itself is
// never printed, written or logged; only its scrypt hash is.
//
// DEMO-1 (#111): --guest makes a guest login (its line ends in " guest"): small daily caps of its own
// (lib/guest.ts) and the sample trips on Home. Without it, a normal login as before.
//
//   node scripts/add-login.mjs --guest <(gcloud secrets versions access latest --secret itinera-logins --project itinera-514907) | …

import fs from 'node:fs';
import { hashPassword, normalizeUser, USERNAME_RE } from '../lib/auth.ts';

const say = (s) => process.stderr.write(s);
let pending = ''; // piped input read ahead of the current question

function ask(prompt, hidden) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    say(prompt);
    if (!hidden || !input.isTTY) {
      // One line at a time; what came after it stays in `pending` for the next question.
      const take = () => {
        const nl = pending.indexOf('\n');
        if (nl < 0) return false;
        const line = pending.slice(0, nl).replace(/\r$/, '');
        pending = pending.slice(nl + 1);
        input.off('data', onData); input.off('end', onEnd); input.pause();
        if (!input.isTTY && hidden) say('\n');
        resolve(line);
        return true;
      };
      const onData = (d) => { pending += d.toString('utf8'); take(); };
      const onEnd = () => { if (!take()) { if (pending) { pending += '\n'; take(); } else reject(new Error('No input.')); } };
      if (take()) return;
      input.on('data', onData);
      input.on('end', onEnd);
      input.resume();
      return;
    }
    let value = '';
    input.setRawMode(true);
    input.resume();
    const onData = (d) => {
      for (const ch of d.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          input.setRawMode(false); input.off('data', onData); input.pause(); say('\n'); resolve(value); return;
        }
        if (ch === '\u0003') { input.setRawMode(false); say('\n'); reject(new Error('Cancelled.')); return; }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    input.on('data', onData);
  });
}

async function main() {
  const args = process.argv.slice(2);
  const guest = args.includes('--guest');
  const file = args.find((a) => a !== '--guest');
  const existing = file ? fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];

  const user = normalizeUser(await ask('Username (lowercase letters, digits, . _ -): ', false));
  if (!USERNAME_RE.test(user)) throw new Error('Use 1–40 lowercase letters, digits, dots, dashes or underscores.');
  const pw = await ask('Password (hidden): ', true);
  if (pw.length < 10) throw new Error('Use at least 10 characters.');
  const again = await ask('Password again: ', true);
  if (pw !== again) throw new Error("The two passwords didn't match. Nothing was printed.");

  const kept = existing.filter((l) => normalizeUser(l.slice(0, l.indexOf(':'))) !== user);
  const lines = [...kept, `${user}:${await hashPassword(pw)}${guest ? ' guest' : ''}`];
  process.stdout.write(lines.join('\n') + '\n');
  say(`Done: ${lines.length} sign-in line${lines.length === 1 ? '' : 's'} (${user}${guest ? ', a guest' : ''} ${kept.length < existing.length ? 'replaced' : 'added'}).\n`);
}

main().catch((e) => { say(`${e.message}\n`); process.exit(1); });
