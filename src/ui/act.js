// The chat can do anything the page shows (Kamal, 2026-11-22: "can you make the AI do literally anything
// … or anything in the page"). One generic ability, `act`, next to the meaningful tools (go_to, choose_option,
// show, propose_brief_change …): every visible interactive element of the page gets a stable ref, a short
// label, its kind and its state, and the chat's `act` performs on it exactly what a click, a tick, a pick
// or typing would, through the page's own handlers. Nothing here knows any particular button: a control
// added later is reachable by the chat the day it ships (tests/act-coverage.test.js walks every state).
//
// Marks the page puts on a control (code checks, never the model's word):
//   data-paid="<why>"     it costs money (a search, a fare check): only after a typed yes (the proposal path)
//   data-confirm="<what>" it removes something or signs out: only after a yes in the chat to that question
//   data-noact            not offered to the chat (decoration that happens to be focusable); use sparingly
// A link that leaves Itinera opens in a new tab, only when the traveler asked for it.
// Pure DOM code, no imports: the page, the tests (tests/fake-dom.js) and the prototype share it.

/** Everything a traveler can click, tick, pick or type into. */
export const ACT_SELECTOR = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="menuitemradio"], [role="option"], [tabindex="0"], [data-hmrow]';
/** The kinds the chat sees (and the ops each takes). */
export const ACT_KINDS = { button: ['click'], link: ['open', 'click'], checkbox: ['toggle', 'click'], radio: ['click', 'toggle'], select: ['select'], input: ['type'], tab: ['click'], disclosure: ['toggle', 'click'], row: ['click'] };
export const ACT_OPS = ['click', 'toggle', 'select', 'type', 'open'];
/** Where the chat itself lives: never offered (the chat doesn't press its own Send). */
const ACT_OUTSIDE = '#askPanel, .opcompose, #askOpen, #askHandle, .askp';

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const attr = (el, n) => (el.getAttribute ? el.getAttribute(n) : null);

/** The kind of a control, or null when it is not one the chat can act on. */
export function actKind(el) {
  if (!el || el.nodeType !== 1) return null;
  const tag = el.localName;
  const role = attr(el, 'role') || '';
  const type = String(attr(el, 'type') || '').toLowerCase();
  if (tag === 'input') {
    if (type === 'hidden') return null;
    if (type === 'checkbox' || role === 'switch') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
    return 'input';
  }
  if (tag === 'select') return 'select';
  if (tag === 'textarea') return 'input';
  if (tag === 'summary') return 'disclosure';
  if (role === 'tab') return 'tab';
  if (role === 'checkbox' || role === 'switch' || role === 'menuitemcheckbox') return 'checkbox';
  if (role === 'radio' || role === 'menuitemradio' || role === 'option') return 'radio';
  if (tag === 'a' && attr(el, 'href') !== null) return 'link';
  if (role === 'link') return 'link';
  if (tag === 'button' || role === 'button' || role === 'menuitem') return 'button';
  if (el.hasAttribute && el.hasAttribute('data-hmrow')) return 'row';
  if (attr(el, 'tabindex') === '0') return 'button';
  return null;
}

/**
 * Drawn and reachable now: not hidden, not inside something hidden, inert or aria-hidden, not inside a
 * closed <details> (its summary excepted), and, in a browser with layout, taking up space.
 */
export function actVisible(el, layout = false) {
  for (let x = el; x && x.nodeType === 1; x = x.parentNode) {
    if (x.hidden || x.inert || attr(x, 'aria-hidden') === 'true' || x.hasAttribute('data-noact')) return false;
    if (x !== el && x.localName === 'details' && !x.hasAttribute('open')) {
      const s = x.querySelector('summary');
      if (!(s && (s === el || s.contains(el)))) return false;
    }
    if (x.localName === 'dialog' && !x.hasAttribute('open')) return false;
  }
  if (layout && el.getClientRects && el.getClientRects().length === 0) return false;
  return true;
}

/** What the traveler would read for it: its accessible name, else its text, title or placeholder. */
export function actLabel(el) {
  const by = attr(el, 'aria-labelledby');
  const doc = el.ownerDocument;
  const named = by && doc && doc.getElementById ? by.split(/\s+/).map((id) => { const t = doc.getElementById(id); return t ? norm(t.textContent) : ''; }).join(' ') : '';
  let label = norm(attr(el, 'aria-label')) || norm(named);
  if (!label && (el.localName === 'input' || el.localName === 'select' || el.localName === 'textarea')) {
    const id = el.id;
    const lab = (id && doc && doc.querySelector ? doc.querySelector(`label[for="${id}"]`) : null) || (el.closest ? el.closest('label') : null);
    if (lab) label = norm(lab.textContent);
    if (!label) label = norm(attr(el, 'placeholder')) || norm(attr(el, 'title')) || norm(attr(el, 'name'));
  }
  if (!label) label = norm(el.textContent) || norm(attr(el, 'title')) || norm(attr(el, 'value'));
  if (!label && el.querySelector) { const img = el.querySelector('img[alt]'); label = img ? norm(attr(img, 'alt')) : ''; }
  // What it is about, when the page says so (a "Compare" tick beside a trip's name): "Compare (Seattle → Lisbon …)".
  const about = attr(el, 'aria-describedby');
  const desc = about && doc && doc.getElementById ? about.split(/\s+/).map((id) => { const t = doc.getElementById(id); return t ? norm(t.textContent) : ''; }).filter(Boolean).join(' ') : '';
  if (desc && !label.includes(desc)) label = `${label} (${desc})`;
  return label.slice(0, 80);
}

/** Its state now, in words the model reads (only what is true). */
export function actState(el) {
  const out = [];
  const kind = actKind(el);
  if ((kind === 'checkbox' || kind === 'radio') && (el.localName === 'input' ? el.checked : attr(el, 'aria-checked') === 'true')) out.push(kind === 'radio' ? 'selected' : 'checked');
  if (attr(el, 'aria-selected') === 'true' || attr(el, 'aria-current') && attr(el, 'aria-current') !== 'false') out.push('selected');
  if (attr(el, 'aria-pressed') === 'true') out.push('on');
  if (attr(el, 'aria-expanded') === 'true') out.push('expanded');
  if (attr(el, 'aria-expanded') === 'false') out.push('collapsed');
  if (kind === 'disclosure') { const d = el.parentNode; out.push(d && d.hasAttribute && d.hasAttribute('open') ? 'open' : 'closed'); }
  if (el.disabled || attr(el, 'aria-disabled') === 'true') out.push('disabled');
  if (kind === 'select') out.push(`value: ${norm(el.value)}`.slice(0, 40));
  if (kind === 'input' && el.value) out.push(`value: ${norm(el.value)}`.slice(0, 40));
  return [...new Set(out)];
}

/** Is this link outside Itinera (another site)? */
export function actExternal(el, origin = '') {
  if (actKind(el) !== 'link') return false;
  const href = String(attr(el, 'href') || '');
  if (!/^https?:\/\//i.test(href)) return false;
  try { return new URL(href).origin !== (origin || (typeof location !== 'undefined' ? location.origin : '')); } catch { return true; }
}

/** The effect code marks (paid, confirm, external), or ''. */
export function actEffect(el, origin = '') {
  if (el.closest && el.closest('[data-paid]')) return 'paid';
  if (el.closest && el.closest('[data-confirm]')) return 'confirm';
  if (actExternal(el, origin)) return 'external';
  return '';
}

/** A short, stable hash (FNV-1a, base 36). */
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36).padStart(7, '0').slice(-6);
}

/** The data-* attributes that name what a control is (never its state). */
const STATE_ATTRS = new Set(['data-state', 'data-on', 'data-open', 'data-busy', 'data-shown', 'data-paid', 'data-confirm', 'data-noact']);
function identity(el) {
  const own = [...(el.attrs ? el.attrs.keys() : (el.getAttributeNames ? el.getAttributeNames() : []))].filter((n) => n.startsWith('data-') && !STATE_ATTRS.has(n)).sort().map((n) => `${n}=${attr(el, n)}`);
  const id = el.id ? `#${el.id}` : '';
  const name = el.localName === 'input' ? `${attr(el, 'name') || ''}=${attr(el, 'value') || ''}` : '';
  const href = el.localName === 'a' ? String(attr(el, 'href') || '') : '';
  return [id, ...own, name, href].filter(Boolean).join('|');
}
/** The nearest named place around it (a card's ref, a section, an id), so equal buttons in two cards differ. */
function placeOf(el) {
  for (let x = el.parentNode; x && x.nodeType === 1; x = x.parentNode) {
    const r = attr(x, 'data-ref') || attr(x, 'data-sec') || (x.id && x.id !== 'app' ? `#${x.id}` : '');
    if (r) return r;
  }
  return '';
}

/**
 * Its ref: the same element gets the same ref in every snapshot while it means the same thing (built
 * from what names it: id, data-* attributes, name and value, href, the card or section it sits in; its
 * text only when nothing else names it). k = the kind's first letter, for reading the list.
 */
export function actRef(el) {
  const kind = actKind(el) || 'x';
  const who = identity(el);
  const sig = `${el.localName}|${kind}|${who}|${placeOf(el)}|${who ? '' : actLabel(el)}`;
  return `${kind[0]}${fnv(sig)}`;
}

/** The section a control sits in, as the traveler would name it (a heading or a labelled region). */
function whereOf(el, root) {
  for (let x = el.parentNode; x && x.nodeType === 1 && x !== root; x = x.parentNode) {
    const lab = attr(x, 'aria-label');
    if (lab && /^(section|nav|aside|form|dialog|ul|ol|div)$/.test(x.localName) && attr(x, 'role') !== 'group') return norm(lab).slice(0, 40);
    const h = x.querySelector && [...x.children].find((c) => /^h[1-4]$/.test(c.localName));
    if (h && /^(section|article|dialog|div)$/.test(x.localName)) return norm(h.textContent).slice(0, 40);
  }
  return '';
}

/**
 * Every visible control under `root` (default: the whole document), in page order:
 * [{ ref, kind, label, where, state, effect, in_view }] and a map ref → element.
 */
export function pageControls(root, o = {}) {
  const doc = root && root.ownerDocument ? root.ownerDocument : root;
  const top = root && root.querySelectorAll ? root : doc && doc.documentElement;
  if (!top) return { list: [], byRef: new Map() };
  const layout = Boolean(o.layout);
  const vh = o.vh || 800;
  const list = [];
  const byRef = new Map();
  for (const el of top.querySelectorAll(ACT_SELECTOR)) {
    // UX-2: the chat's own components are out of reach, except one marked data-actok (the dates proposal's calendar).
    if (el.closest && el.closest(ACT_OUTSIDE) && !el.closest('[data-actok]')) continue;
    const kind = actKind(el);
    if (!kind || !actVisible(el, layout)) continue;
    // Two controls that name themselves alike (the same words in two unnamed places) both stay reachable.
    let ref = actRef(el);
    for (let n = 2; byRef.has(ref); n++) ref = `${actRef(el)}~${n}`;
    byRef.set(ref, el);
    const r = layout && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    const item = { ref, kind, label: actLabel(el), where: whereOf(el, top), state: actState(el), effect: actEffect(el, o.origin), in_view: Boolean(r && r.bottom > 0 && r.top < vh) };
    if (kind === 'select') item.options = [...el.querySelectorAll('option')].slice(0, 12).map((x) => norm(x.textContent).slice(0, 30));
    list.push(item);
  }
  return { list, byRef };
}

/** The control a ref names right now, or null (gone, hidden, or never there). */
export function findControl(root, ref, o = {}) {
  return pageControls(root, o).byRef.get(String(ref || '')) || null;
}

/**
 * Do it, as the traveler would: through the element itself, so the page's own handlers run.
 * In a browser a dispatched click runs the element's activation (a link follows, a box ticks, a form
 * submits); the test DOM has no activation, so it is done by hand there. `confirmed`: the chat's yes
 * counts as the confirming tap of a control that asks for one ("Clear all? Tap again").
 * → { ok, error? }
 */
export function actPerform(el, op, value = '', o = {}) {
  const kind = actKind(el);
  if (!kind) return { ok: false, error: 'not a control' };
  if (el.disabled || attr(el, 'aria-disabled') === 'true') return { ok: false, error: 'disabled' };
  const win = typeof window !== 'undefined' ? window : null;
  const native = typeof MouseEvent === 'function';
  const fire = (type, extra = {}) => {
    const ev = native && type === 'click' ? new MouseEvent('click', { bubbles: true, cancelable: true, view: win }) : new Event(type, { bubbles: true, cancelable: true });
    Object.assign(ev, extra);
    return el.dispatchEvent(ev);
  };
  const click = () => {
    const extra = o.confirmed ? { itineraConfirmed: true } : {};
    if (!native && (kind === 'checkbox' || kind === 'radio') && el.localName === 'input') {
      // The test DOM, as a browser does it: the box ticks before the click handlers run, and unticks if one cancels.
      const was = el.checked;
      el.checked = kind === 'radio' ? true : !was;
      if (!fire('click', extra)) { el.checked = was; return; }
      if (el.checked !== was) { fire('input'); fire('change'); }
      return;
    }
    const go = fire('click', extra);
    if (native || !go) return;
    // The test DOM: the activation a browser would run.
    if (kind === 'disclosure') { const d = el.parentNode; if (d) { d.open = !d.open; d.dispatchEvent(new Event('toggle')); } }
    else if (attr(el, 'type') === 'submit' || (el.localName === 'button' && !attr(el, 'type') && el.closest && el.closest('form'))) { const f = el.closest('form'); if (f) f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }
  };
  if (op === 'open' || (kind === 'link' && op === 'click')) {
    const href = String(attr(el, 'href') || '');
    if (o.external) {
      // Another site: a new tab, never this one, and never with a way back into Itinera (noopener).
      const w = win && win.open ? win.open(href, '_blank', 'noopener,noreferrer') : null;
      return { ok: true, opened: Boolean(w), href };
    }
    if (href.startsWith('#') && o.route) { o.route(href); return { ok: true }; }
    click();
    return { ok: true };
  }
  if (op === 'select') {
    if (kind !== 'select') return { ok: false, error: 'not a list to pick from' };
    const opts = [...el.querySelectorAll('option')];
    const want = norm(value).toLowerCase();
    const hit = opts.find((x) => norm(x.textContent).toLowerCase() === want || String(attr(x, 'value') || '').toLowerCase() === want);
    if (!hit) return { ok: false, error: `no option "${value}"` };
    el.value = attr(hit, 'value') !== null ? attr(hit, 'value') : norm(hit.textContent);
    fire('input'); fire('change');
    return { ok: true };
  }
  if (op === 'type') {
    if (kind !== 'input') return { ok: false, error: 'not a box to type into' };
    el.value = String(value || '').slice(0, 200);
    fire('input'); fire('change');
    return { ok: true };
  }
  if (op === 'toggle' && kind === 'disclosure') { click(); return { ok: true }; }
  click();
  return { ok: true };
}
