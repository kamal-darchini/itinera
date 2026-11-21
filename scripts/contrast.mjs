#!/usr/bin/env node
// Roadmap #21: WCAG contrast for the colour tokens the page actually pairs, in light and dark.
//
//   node scripts/contrast.mjs [file]      prints every pair and its ratio; exit 1 if any fails
//
// The tokens are read from src/ui/styles.css (the :root block, then [data-theme="dark"] over it),
// so a token change is checked as soon as it's made. Thresholds (WCAG 2.2 AA):
//   text   4.5:1  ink, ash and terra text on every surface; light text on the filled buttons and pins
//   large  3:1    the Home box's placeholder (24–32 px), drawn at its opacity over the sheet
//   ui     3:1    the focus ring (terra) and the rings that mark a control (ash: radios, off switches)
// Hairlines (--mist, --line-strong) only decorate, so they are not checked.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SURFACES = ['bg', 'sheet', 'sheet-2', 'tint', 'mist', 'fill'];
export const PAIRS = [
  ...['ink', 'ash', 'terra'].flatMap((fg) => SURFACES.map((bg) => ({ kind: 'text', fg, bg }))),
  { kind: 'text', fg: 'sheet', bg: 'ink', why: 'primary button, chosen chip, map pin' },
  { kind: 'text', fg: 'sheet', bg: 'terra', why: 'button hover, chosen map pin' },
  { kind: 'large', fg: 'ash', bg: 'sheet', alpha: 'placeholder', why: 'Home box placeholder' },
  ...['bg', 'sheet', 'sheet-2'].map((bg) => ({ kind: 'ui', fg: 'terra', bg, why: 'focus ring' })),
  ...['bg', 'sheet', 'sheet-2'].map((bg) => ({ kind: 'ui', fg: 'ash', bg, why: 'radio and switch rings' })),
];
export const MIN = { text: 4.5, large: 3, ui: 3 };

/** The custom properties of one CSS block body ("--a:#fff; --b:var(--a)"). */
function props(body) {
  const out = {};
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

/** { light: {name: '#rrggbb'}, dark: {...} } with var() aliases resolved. */
export function readTokens(css) {
  const root = /:root\{([\s\S]*?)\n\}/.exec(css);
  const dark = /\[data-theme="dark"\]\{([\s\S]*?)\n\}/.exec(css);
  if (!root || !dark) throw new Error('contrast: no :root or [data-theme="dark"] block');
  const resolve = (raw) => {
    const out = {};
    const get = (k, seen = new Set()) => {
      const v = raw[k];
      if (v === undefined || seen.has(k)) return null;
      const alias = /^var\(--([\w-]+)\)$/.exec(v);
      if (alias) return get(alias[1], new Set([...seen, k]));
      return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : null;
    };
    for (const k of Object.keys(raw)) { const v = get(k); if (v) out[k] = v; }
    return out;
  };
  const light = props(root[1]);
  return { light: resolve(light), dark: resolve({ ...light, ...props(dark[1]) }) };
}

/** The placeholder's opacity, as styles.css draws it. */
export function placeholderAlpha(css) {
  const m = /\.sheetbox textarea::placeholder\{[^}]*opacity:([\d.]+)/.exec(css);
  return m ? Number(m[1]) : 1;
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (hex) => {
  const [r, g, b] = channels(hex).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** fg drawn at `alpha` over bg. */
export function blend(fg, bg, alpha) {
  const f = channels(fg);
  const b = channels(bg);
  return `#${f.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
/** WCAG 2 contrast ratio of two #rrggbb colours. */
export function contrastRatio(a, b) {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Every pair in both themes: { theme, kind, fg, bg, ratio, min, ok }. */
export function checkContrast(css) {
  const t = readTokens(css);
  const alpha = placeholderAlpha(css);
  const rows = [];
  for (const theme of ['light', 'dark']) {
    for (const p of PAIRS) {
      const bg = t[theme][p.bg];
      let fg = t[theme][p.fg];
      if (!fg || !bg) throw new Error(`contrast: token --${!fg ? p.fg : p.bg} has no colour in ${theme}`);
      if (p.alpha === 'placeholder') fg = blend(fg, bg, alpha);
      const ratio = contrastRatio(fg, bg);
      rows.push({ theme, kind: p.kind, fg: p.fg, bg: p.bg, why: p.why || '', ratio, min: MIN[p.kind], ok: ratio >= MIN[p.kind] });
    }
  }
  return rows;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const file = process.argv[2] || path.join(ROOT, 'src/ui/styles.css');
  const rows = checkContrast(fs.readFileSync(file, 'utf8'));
  for (const r of rows) {
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.theme.padEnd(5)} ${r.kind.padEnd(5)} --${r.fg} on --${r.bg}`.padEnd(44) + `${r.ratio.toFixed(2)}:1 (min ${r.min})${r.why ? `  ${r.why}` : ''}`);
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(`${rows.length} pairs, ${bad.length} below the minimum.`);
  process.exit(bad.length ? 1 : 0);
}
