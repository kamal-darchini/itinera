// SMALL-1 (Kamal, live 2026-11-23: "no Itinera icon in the browser tab"): the tab shows the Itinera mark.
// app/favicon.ico holds the mark at 16, 32 and 48 px (PNG images; the old one was a 229-byte near-empty image Chrome
// picked first), app/apple-icon.png is the 180 px touch icon, both drawn from app/icon.svg by scripts/make-favicon.mjs,
// and all three open past the sign-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { isPublicPath } from '../lib/auth.ts';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url));
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
/** A PNG's size and its pixels (8-bit RGBA, filter 0 rows: what the script writes). */
function decode(buf) {
  assert.ok(buf.subarray(0, 8).equals(SIG), 'a PNG');
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20);
  assert.equal(buf[24], 8); assert.equal(buf[25], 6, 'RGBA');
  const idat = [];
  for (let o = 8; o < buf.length;) { const n = buf.readUInt32BE(o); const t = buf.toString('ascii', o + 4, o + 8); if (t === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = (x, y) => { const o = y * (w * 4 + 1) + 1 + x * 4; return [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]]; };
  return { w, h, px };
}

test('SMALL-1 favicon.ico: the Itinera mark at 16, 32 and 48 px (more than 1 KB), drawn from icon.svg', () => {
  const ico = read('app/favicon.ico');
  assert.ok(ico.length > 1024, `${ico.length} B`);
  assert.equal(ico.readUInt16LE(2), 1, 'an icon');
  const n = ico.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < n; i++) {
    const e = 6 + 16 * i;
    const img = decode(ico.subarray(ico.readUInt32LE(e + 12), ico.readUInt32LE(e + 12) + ico.readUInt32LE(e + 8)));
    assert.equal(img.w, ico[e]); assert.equal(img.h, ico[e + 1]);
    sizes.push(img.w);
    // The mark, not an empty image: the dark tile in the middle, the terra sun top right, clear corners.
    const s = img.w;
    assert.equal(img.px(0, 0)[3], 0, 'rounded corners');
    const mid = img.px(Math.floor(s * 0.45), Math.floor(s * 0.55));
    assert.ok(mid[3] === 255 && mid[0] < 60, `${s}: the dark tile ${mid}`);
    const sun = img.px(Math.floor((23.4 / 32) * s), Math.floor((9.6 / 32) * s));
    assert.ok(sun[0] > 200 && sun[1] > 110 && sun[1] < 160 && sun[2] < 120, `${s}: the terra sun ${sun}`);
  }
  assert.deepEqual(sizes, [16, 32, 48]);
});

test('SMALL-1 apple-icon.png: 180 px, a full square (iOS rounds it); every icon opens past the sign-in', () => {
  const a = decode(read('app/apple-icon.png'));
  assert.deepEqual([a.w, a.h], [180, 180]);
  assert.equal(a.px(0, 0)[3], 255, 'no transparent corners (they turn black on iOS)');
  assert.ok(fs.readFileSync(new URL('../app/icon.svg', import.meta.url), 'utf8').includes('#E08A62'), 'icon.svg is the mark');
  for (const p of ['/favicon.ico', '/icon.svg', '/apple-icon.png']) assert.equal(isPublicPath(p), true, p);
});
