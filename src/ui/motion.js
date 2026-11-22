// Calm motion, no jumps (approved backlog 3; Kamal: "sleek, calm, every detail in the right place").
//
// Every change of the one page moves the same way:
//   - short and soft: 150–250 ms, ease-out, no bounce (MOTION);
//   - only transform and opacity move, so nothing reflows while it moves (no layout shift);
//   - what the traveler is looking at stays where it is on screen (an anchor, held in the same frame);
//   - the page scrolls only when they went somewhere (a step, the plan, a part the chat named), and then
//     calmly: a short glide, never a long flight over content (a long way lands most of it at once);
//   - reduced motion: the same end state, instantly (no fade, no glide, no smooth scroll).
// The helpers read and move the DOM they are given; nothing here knows the trip.

export const MOTION = {
  ms: 220, // a part rising into place or gliding to its new place (--dur-move)
  fade: 180, // a row settling in
  delay: 60, // the next step waits for the row it folds into: one thing moves at a time
  rise: 8, // px a new part rises from
  ease: 'cubic-bezier(.16,1,.3,1)', // --ease-out
  scrollMin: 220, // a calm scroll's duration, longer for a longer way, never slow
  scrollMax: 340,
  glideMax: 0.5, // of the window's height: the most a scroll glides (the rest lands at once, with the new content)
  gap: 16, // px between the pinned strip and the part scrolled to
};

/** Reduced motion, as the system says it. */
export function motionReduced() {
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** How long a calm scroll over `px` takes: 220 ms, plus a little for a longer way, at most 340 ms. */
export function calmScrollMs(px) {
  const d = Math.abs(Number(px) || 0);
  return Math.round(Math.min(MOTION.scrollMax, MOTION.scrollMin + d / 8));
}

/** Ease-out (cubic): a quick start and a soft landing, never past the end (no bounce). */
export function calmEase(t) {
  const x = Math.min(1, Math.max(0, Number(t) || 0));
  return 1 - (1 - x) ** 3;
}

/**
 * Where a calm scroll from y0 to y1 starts gliding: a way longer than glideMax × the window lands the rest
 * at once (the content there was just drawn, so nothing the traveler was reading jumps), and only the last
 * stretch glides. Returns the y the glide starts from.
 */
export function calmGlideFrom(y0, y1, viewport) {
  const max = Math.max(120, Math.round((Number(viewport) || 800) * MOTION.glideMax));
  const d = y1 - y0;
  return Math.abs(d) <= max ? y0 : y1 - Math.sign(d) * max;
}

const motionCan = (el) => Boolean(el && typeof el.animate === 'function') && !motionReduced();

/**
 * A new part rises into place: from a little lower and faded, to where it is. Transform and opacity only.
 * o: { y (px, default 8), from (opacity, default 0), ms, delay }. Returns the Animation, or null.
 */
export function calmRise(el, o = {}) {
  if (!motionCan(el)) return null;
  const y = o.y === undefined ? MOTION.rise : o.y;
  try {
    return el.animate([{ opacity: o.from === undefined ? 0 : o.from, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }],
      { duration: o.ms || MOTION.ms, delay: o.delay || 0, easing: MOTION.ease, fill: 'backwards' });
  } catch { return null; }
}

/** A part that changed in place fades in (opacity only: nothing moves). */
export function calmFade(el, o = {}) {
  return calmRise(el, { ...o, y: 0, ms: o.ms || MOTION.fade });
}

/**
 * Parts that moved glide from where they were (FLIP): first = Map(element → its top before the change).
 * Only the parts that moved more than a pixel; the others hold still.
 */
export function calmGlide(els, first, o = {}) {
  let n = 0;
  for (const el of els) {
    if (!first.has(el) || !motionCan(el) || el.hidden) continue;
    const dy = first.get(el) - el.getBoundingClientRect().top;
    if (Math.abs(dy) <= 1) continue;
    try { el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: o.ms || MOTION.ms, easing: MOTION.ease }); n += 1; } catch { /* it is in place already */ }
  }
  return n;
}

/** Where each keyed part under root is now (partKey → { top, left }), to glide them after a redraw. */
export function calmRects(root, sel) {
  const m = new Map();
  if (!root || !root.querySelectorAll) return m;
  for (const el of root.querySelectorAll(sel)) {
    const key = partKey(el);
    if (!key || m.has(key) || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (r.width || r.height) m.set(key, { top: r.top, left: r.left });
  }
  return m;
}

/**
 * Approved item 6: after a redraw that rearranged the cards (the chat asked), each card glides from where it
 * was to its new place (FLIP by key: up, down or across the grid), and a card that was not on screen before
 * rises in. 220 ms, ease-out, transform and opacity only; nothing with reduced motion. Returns how many moved.
 */
export function calmGlideKeys(root, sel, first, o = {}) {
  let n = 0;
  if (!root || !root.querySelectorAll || !first) return n;
  for (const el of root.querySelectorAll(sel)) {
    if (!motionCan(el) || el.hidden) continue;
    const key = partKey(el);
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    const was = key && first.get(key);
    if (!was) { if (calmRise(el, { y: 6, ms: o.ms || MOTION.ms })) n += 1; continue; }
    const dx = was.left - r.left;
    const dy = was.top - r.top;
    if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue;
    try { el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: o.ms || MOTION.ms, easing: MOTION.ease }); n += 1; } catch { /* it is in place already */ }
  }
  return n;
}

/**
 * The bottom of the strip pinned at the top of the window, once it is pinned (a sticky bar's own `top` plus
 * its height), so a part scrolled to lands just under it, never behind it.
 */
export function pinnedBottom(els) {
  let b = 0;
  for (const el of els || []) {
    if (!el || el.hidden) continue;
    let cs = null;
    try { cs = getComputedStyle(el); } catch { cs = null; }
    const pos = cs && cs.position;
    if (pos !== 'sticky' && pos !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (!r.height) continue;
    const top = parseFloat(cs.top);
    b = Math.max(b, (Number.isFinite(top) ? top : 0) + r.height);
  }
  return Math.round(b);
}

// ---- Scrolling ----------------------------------------------------------------------------------

let CALM_RUN = null; // the calm scroll running now: one at a time; a new one or the traveler's own scroll stops it

/** Stop the calm scroll that is running (the page stays where it is). */
export function calmStop() {
  if (!CALM_RUN) return;
  const r = CALM_RUN;
  CALM_RUN = null;
  r.end();
}

/** True where the page has real layout (a browser); a page without it (the tests' DOM) scrolls at once. */
const motionLaidOut = () => {
  try { const d = document.documentElement; return typeof d.getClientRects === 'function' && d.getClientRects().length > 0; } catch { return false; }
};
const motionNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const motionDocMax = () => {
  const d = typeof document !== 'undefined' && document.documentElement;
  const h = d ? Math.max(d.scrollHeight || 0, (document.body && document.body.scrollHeight) || 0) : 0;
  return Math.max(0, h - (window.innerHeight || 0));
};

/**
 * Scroll the window to `top`, calmly: a short ease-out glide (calmScrollMs), a long way landing most of it at
 * once (calmGlideFrom). Reduced motion or o.instant: at once. The traveler's own wheel, touch or key stops it
 * where it is. Resolves when it ends; o.onPlan({ from, to, ms }) is told the glide before it starts.
 */
export function calmScrollTo(top, o = {}) {
  calmStop();
  if (typeof window === 'undefined') return Promise.resolve();
  const y0 = window.scrollY || 0;
  const max = motionDocMax();
  const y1 = Math.round(Math.max(0, max ? Math.min(top, max) : top));
  if (Math.abs(y1 - y0) < 1) return Promise.resolve();
  const raf = window.requestAnimationFrame || ((fn) => setTimeout(() => fn(motionNow()), 16));
  if (o.instant || motionReduced() || !motionLaidOut()) {
    window.scrollTo({ top: y1, left: 0, behavior: 'auto' });
    return Promise.resolve();
  }
  const from = calmGlideFrom(y0, y1, window.innerHeight);
  if (from !== y0) window.scrollTo({ top: from, left: 0, behavior: 'auto' });
  const ms = calmScrollMs(y1 - from);
  if (o.onPlan) o.onPlan({ from, to: y1, ms });
  return new Promise((done) => {
    const t0 = motionNow();
    const stopOn = ['wheel', 'touchstart', 'pointerdown'];
    const onKey = (e) => { if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key) && !(e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'))) calmStop(); };
    const me = {
      end: () => {
        for (const t of stopOn) window.removeEventListener(t, calmStop, true);
        window.removeEventListener('keydown', onKey, true);
        done();
      },
    };
    CALM_RUN = me;
    for (const t of stopOn) window.addEventListener(t, calmStop, { capture: true, passive: true });
    window.addEventListener('keydown', onKey, true);
    const step = () => {
      if (CALM_RUN !== me) return;
      const k = calmEase((motionNow() - t0) / ms);
      window.scrollTo({ top: Math.round(from + (y1 - from) * k), left: 0, behavior: 'auto' });
      if (k >= 1) { CALM_RUN = null; me.end(); return; }
      raf(step);
    };
    raf(step);
  });
}

// ---- Holding the reader's place ------------------------------------------------------------------

/** A stable name for a part, to find it again after a redraw (the same option, step, row or section). */
export function partKey(el) {
  if (!el || !el.getAttribute) return '';
  for (const a of ['data-ref', 'data-opfold', 'data-sec', 'data-motion', 'id']) {
    const v = el.getAttribute(a);
    if (v) return `${a}=${v}`;
  }
  return '';
}

/**
 * What the traveler is looking at, under `root`: the first few parts matching `sel` that are on screen below
 * the pinned strip (`top` px), each with its key and where it is. After a redraw, calmHold() keeps the first
 * one that is still there in the same place.
 */
export function calmAnchor(root, sel, top = 0) {
  if (!root || !root.querySelectorAll) return null;
  const vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
  const out = [];
  for (const el of root.querySelectorAll(sel)) {
    const key = partKey(el);
    if (!key) continue;
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) continue;
    if (r.bottom <= top || (vh && r.top >= vh)) continue;
    out.push({ key, top: r.top });
    if (out.length >= 6) break;
  }
  return out.length ? { root, sel, parts: out } : null;
}

/** Find a part again by its key, under root. */
export function partByKey(root, key) {
  if (!root || !key) return null;
  const i = key.indexOf('=');
  const a = key.slice(0, i);
  const v = key.slice(i + 1);
  if (a === 'id') return (typeof document !== 'undefined' && document.getElementById(v)) || null;
  for (const el of root.querySelectorAll(`[${a}]`)) if (el.getAttribute(a) === v) return el;
  return null;
}

/**
 * After a redraw: the first anchored part still on the page stays where it was on screen (the window scrolls
 * by its drift, in the same frame, so nothing the traveler reads moves). Returns the drift it took up (px).
 */
export function calmHold(a) {
  if (!a || typeof window === 'undefined') return 0;
  for (const p of a.parts) {
    const el = partByKey(a.root, p.key);
    if (!el || el.isConnected === false) continue;
    const d = el.getBoundingClientRect().top - p.top;
    if (Math.abs(d) >= 1) window.scrollBy(0, d);
    return Math.abs(d) >= 1 ? d : 0;
  }
  return 0;
}
