#!/usr/bin/env node
// Roadmap #14: one type and spacing scale.
//
// Lists every font-size, margin, padding, gap, border-radius and box-shadow value
// in src/ui/styles.css that is not on the scale (a var(--…) token from the :root
// block, or a neutral keyword) and is not an explicit, commented exception.
//
//   node scripts/css-scale.mjs [file]      prints the off-scale values; exit 1 if any
//
// On the scale:   var(--s-4), var(--fs-ui), var(--r-pill), var(--shadow-2), calc() of
//                 tokens, and 0, auto, none, inherit, initial, unset, normal.
// An exception:   a comment starting "scale:" right after the declaration, with the
//                 reason, e.g.  .dot{border-radius:50% /* scale: a circle */}
//                 It covers that one declaration only.
// Not checked:    custom properties (the tokens themselves and runtime values such
//                 as --pbar-h), and every other property.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCALE_PROPS = /^(font-size|font|margin(-(top|right|bottom|left|block|inline)(-(start|end))?)?|padding(-(top|right|bottom|left|block|inline)(-(start|end))?)?|gap|row-gap|column-gap|border(-(top|bottom)-(left|right)|-(start|end)-(start|end))?-radius|box-shadow)$/;
const KEYWORDS = new Set(['0', 'auto', 'none', 'inherit', 'initial', 'unset', 'normal', 'revert', '!important']);

/** Replace every comment with spaces of the same length (offsets stay true) and list the comments. */
function maskComments(text) {
  const comments = [];
  const masked = text.replace(/\/\*[\s\S]*?\*\//g, (c, at) => {
    comments.push({ at, end: at + c.length, text: c.slice(2, -2).trim() });
    return c.replace(/[^\n]/g, ' ');
  });
  return { masked, comments };
}

/** Values left once tokens and keywords are taken out; '' = on the scale. */
export function offScale(prop, value) {
  let v = value.replace(/!important/g, ' ').trim();
  if (prop === 'font') {
    // The shorthand: only its size is a scale value ("500 var(--fs-ui)/1.45 var(--f)").
    // Strip the family names, keep what sits before the line height.
    const m = /(^|\s)((?:var\([^)]*\)|calc\([^)]*\)|clamp\([^)]*\)|[\d.]+[a-z%]*))(?:\/\S+)?\s+(?:var\(--f\)|["'A-Za-z])/.exec(v);
    if (!m) return '';
    v = m[2];
  }
  // A token, or calc()/clamp()/min()/max() made only of tokens and plain factors.
  const rest = v
    .replace(/var\(--[\w-]+(?:,[^)]*)?\)/g, ' ')
    .replace(/\b(?:calc|min|max|clamp)\(/g, '(')
    .replace(/[()*/+,]/g, ' ')
    .replace(/(^|\s)-(?=\s|$)/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((t) => !KEYWORDS.has(t))
    // Plain factors inside a calc (e.g. "* 2", "-1") are not lengths.
    .filter((t) => !/^-?\d*\.?\d+$/.test(t));
  return rest.join(' ');
}

/** Every declaration of a scale property that is off the scale and not excepted. */
export function scanCss(text) {
  const { masked, comments } = maskComments(text);
  const lineOf = (at) => masked.slice(0, at).split('\n').length;
  const out = [];
  const excepted = [];
  // Declarations: "prop: value" ending at ";" or "}". Selectors and at-rules are skipped
  // because we only look inside { … } blocks that hold no further "{".
  const block = /\{([^{}]*)\}/g;
  let b;
  while ((b = block.exec(masked))) {
    const bodyStart = b.index + 1;
    const body = b[1];
    const decl = /([\w-]+)\s*:\s*([^;]*?)\s*(;|$)/g;
    let d;
    while ((d = decl.exec(body))) {
      const prop = d[1].toLowerCase();
      if (prop.startsWith('--') || !SCALE_PROPS.test(prop)) continue;
      const rest = offScale(prop, d[2]);
      if (!rest) continue;
      const start = bodyStart + d.index;
      const end = start + d[0].length;
      // The exception comment: after this declaration, before the next one (or the block's end).
      const nextDecl = body.slice(d.index + d[0].length).search(/[\w-]+\s*:/);
      const limit = nextDecl < 0 ? bodyStart + body.length + 1 : end + nextDecl;
      const why = comments.find((c) => c.at >= start && c.at <= limit && /^scale:\s*\S/.test(c.text));
      const sel = masked.slice(0, b.index).split(/[}{;]/).pop().trim();
      const item = { line: lineOf(start), selector: sel, prop, value: d[2].trim(), off: rest };
      if (why) excepted.push({ ...item, reason: why.text.replace(/^scale:\s*/, '') });
      else out.push(item);
    }
  }
  return { offenders: out, exceptions: excepted };
}

const here = path.dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(here, '..', 'src', 'ui', 'styles.css');
  const { offenders, exceptions } = scanCss(fs.readFileSync(file, 'utf8'));
  for (const o of offenders) console.log(`${path.basename(file)}:${o.line}  ${o.selector}  ${o.prop}: ${o.value}   (off: ${o.off})`);
  console.log(`${offenders.length} off-scale value${offenders.length === 1 ? '' : 's'}, ${exceptions.length} commented exception${exceptions.length === 1 ? '' : 's'}.`);
  process.exit(offenders.length ? 1 : 0);
}
