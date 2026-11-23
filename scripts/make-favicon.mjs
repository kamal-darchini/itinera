// SMALL-1 (Kamal: "no Itinera icon in the browser tab"): app/favicon.ico (16, 32, 48) and app/apple-icon.png (180)
// drawn from the Itinera mark in app/icon.svg, with Node alone (no packages, no downloads): the mark's four shapes are
// drawn by their exact geometry, 16 × 16 samples a pixel, and written as PNG (zlib) and an ICO of PNG images.
// Run: node scripts/make-favicon.mjs (again whenever app/icon.svg changes; tests/small-1-icons.test.js checks the files).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('..', import.meta.url);
const svg = fs.readFileSync(new URL('app/icon.svg', ROOT), 'utf8');

// The mark (32 × 32 units), read from icon.svg so the two never drift apart.
const num = (re) => { const m = re.exec(svg); if (!m) throw new Error(`icon.svg: ${re}`); return m.slice(1).map(Number); };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const [rx] = num(/<rect[^>]*rx="([\d.]+)"/);
const bg = hex(/<rect[^>]*fill="(#[0-9A-Fa-f]{6})"/.exec(svg)[1]);
const path = num(/<path d="M([\d.]+) ([\d.]+)C([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/);
const [pathW] = num(/<path[^>]*stroke-width="([\d.]+)"/);
const [dashOn, dashOff] = num(/stroke-dasharray="([\d.]+) ([\d.]+)"/);
const ink = hex(/<path[^>]*stroke="(#[0-9A-Fa-f]{6})"/.exec(svg)[1]);
const ring = num(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="none"[^>]*stroke-width="([\d.]+)"/);
const disc = num(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="#/);
const discC = hex(/<circle cx="[\d.]+" cy="[\d.]+" r="[\d.]+" fill="(#[0-9A-Fa-f]{6})"/.exec(svg)[1]);

// The dotted route: dashes of `dashOn` every `dashOn + dashOff` along the cubic, round caps (capsules of radius w/2).
const [x0, y0, x1, y1, x2, y2, x3, y3] = path;
const bez = (t) => { const u = 1 - t; return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]; };
const pts = [];
let len = 0;
for (let i = 0, prev = bez(0); i <= 4000; i++) { const p = bez(i / 4000); len += Math.hypot(p[0] - prev[0], p[1] - prev[1]); pts.push({ p, s: len }); prev = p; }
const at = (s) => (pts.find((x) => x.s >= s) || pts[pts.length - 1]).p;
const dashes = [];
for (let s = 0; s <= len; s += dashOn + dashOff) dashes.push([at(s), at(Math.min(len, s + dashOn))]);
const segDist = (px, py, [a, b]) => {
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
};

/** The colour at one point of the mark (32-unit space), or null outside it. full: a square tile (the apple icon). */
function sample(x, y, full) {
  if (x < 0 || y < 0 || x > 32 || y > 32) return null;
  if (!full) { const cx = Math.min(Math.max(x, rx), 32 - rx); const cy = Math.min(Math.max(y, rx), 32 - rx); if (Math.hypot(x - cx, y - cy) > rx) return null; }
  if (Math.hypot(x - disc[0], y - disc[1]) <= disc[2]) return discC;
  if (Math.abs(Math.hypot(x - ring[0], y - ring[1]) - ring[2]) <= ring[3] / 2) return ink;
  for (const d of dashes) if (segDist(x, y, d) <= pathW / 2) return ink;
  return bg;
}

/** RGBA pixels of the mark at `size` px (16 × 16 samples a pixel, straight alpha). */
function render(size, full = false) {
  const N = 16;
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0; let g = 0; let b = 0; let a = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const c = sample(((px + (i + 0.5) / N) * 32) / size, ((py + (j + 0.5) / N) * 32) / size, full);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
    }
    const o = (py * size + px) * 4;
    out[o] = a ? Math.round(r / a) : 0; out[o + 1] = a ? Math.round(g / a) : 0; out[o + 2] = a ? Math.round(b / a) : 0; out[o + 3] = Math.round((a / (N * N)) * 255);
  }
  return out;
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const x of buf) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let off = head.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head[e] = size >= 256 ? 0 : size; head[e + 1] = size >= 256 ? 0 : size; head[e + 2] = 0; head[e + 3] = 0;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += data.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.data)]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const icoOut = ico([16, 32, 48].map((size) => ({ size, data: png(size, render(size)) })));
  fs.writeFileSync(new URL('app/favicon.ico', ROOT), icoOut);
  const apple = png(180, render(180, true)); // iOS rounds the corners itself: a full square, no transparent corners
  fs.writeFileSync(new URL('app/apple-icon.png', ROOT), apple);
  console.log(`app/favicon.ico ${icoOut.length} B (16, 32, 48) · app/apple-icon.png ${apple.length} B (180)`);
}
