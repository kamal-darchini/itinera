// A small stand-in for the browser, so a test can load the page code and draw a screen
// (live outage revs 00087–00089: Home looked up an element that was gone, and no test ran the page).
// It parses the markup the page writes into a tree, answers getElementById / querySelector(All)
// with real selector matching (tags, #id, .class, [attr], [attr="v"], :not(), descendant and >),
// and records listeners. A lookup of a missing element returns null, as a browser does, so code
// that uses it without a check throws here too. No layout: sizes are 0, scrolling does nothing.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const encode = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

class Text {
  constructor(text) { this.nodeType = 3; this.data = text; this.parentNode = null; }
  get textContent() { return this.data; }
}

class Element {
  constructor(tag, doc) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.localName = tag.toLowerCase();
    this.ownerDocument = doc;
    this.attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = {};
    this.style = { setProperty() {}, removeProperty() {} };
    this.scrollTop = 0;
    this.scrollLeft = 0;
    const self = this;
    this.dataset = new Proxy({}, {
      get: (_, k) => (typeof k === 'string' ? self.attrs.get(`data-${kebab(k)}`) : undefined),
      set: (_, k, v) => { self.attrs.set(`data-${kebab(k)}`, String(v)); return true; },
      deleteProperty: (_, k) => { self.attrs.delete(`data-${kebab(k)}`); return true; },
      has: (_, k) => self.attrs.has(`data-${kebab(k)}`),
      ownKeys: () => [...self.attrs.keys()].filter((a) => a.startsWith('data-')).map((a) => camel(a.slice(5))),
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
    this.classList = {
      contains: (c) => self.classes().includes(c),
      add: (...cs) => { const l = self.classes(); for (const c of cs) if (!l.includes(c)) l.push(c); self.attrs.set('class', l.join(' ')); },
      remove: (...cs) => { self.attrs.set('class', self.classes().filter((c) => !cs.includes(c)).join(' ')); },
      toggle: (c, force) => { const on = force === undefined ? !self.classList.contains(c) : Boolean(force); if (on) self.classList.add(c); else self.classList.remove(c); return on; },
    };
  }

  classes() { return (this.attrs.get('class') || '').split(/\s+/).filter(Boolean); }
  get id() { return this.attrs.get('id') || ''; }
  set id(v) { this.attrs.set('id', String(v)); }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', String(v)); }
  getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
  setAttribute(n, v) { this.attrs.set(n, String(v)); }
  removeAttribute(n) { this.attrs.delete(n); }
  hasAttribute(n) { return this.attrs.has(n); }
  toggleAttribute(n, force) { const on = force === undefined ? !this.attrs.has(n) : Boolean(force); if (on) this.attrs.set(n, ''); else this.attrs.delete(n); return on; }

  boolProp(n) { return this.attrs.has(n); }
  get disabled() { return this.attrs.has('disabled'); }
  set disabled(v) { this.toggleAttribute('disabled', Boolean(v)); }
  get hidden() { return this.attrs.has('hidden'); }
  set hidden(v) { this.toggleAttribute('hidden', Boolean(v)); }
  get inert() { return this.attrs.has('inert'); }
  set inert(v) { this.toggleAttribute('inert', Boolean(v)); }
  get checked() { return this._checked !== undefined ? this._checked : this.attrs.has('checked'); }
  set checked(v) { this._checked = Boolean(v); }
  get open() { return this.attrs.has('open'); }
  set open(v) { this.toggleAttribute('open', Boolean(v)); }
  get value() { return this._value !== undefined ? this._value : this.localName === 'textarea' ? this.textContent : (this.attrs.get('value') || ''); }
  set value(v) { this._value = String(v); }
  get placeholder() { return this.attrs.get('placeholder') || ''; }
  set placeholder(v) { this.attrs.set('placeholder', String(v)); }
  get tabIndex() { return Number(this.attrs.get('tabindex') || -1); }
  set tabIndex(v) { this.attrs.set('tabindex', String(v)); }
  get href() { return this.attrs.get('href') || ''; }
  get type() { return this.attrs.get('type') || ''; }
  get name() { return this.attrs.get('name') || ''; }

  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  sibling(step) {
    if (!this.parentNode) return null;
    const list = this.parentNode.children;
    return list[list.indexOf(this) + step] || null;
  }
  get nextElementSibling() { return this.sibling(1); }
  get previousElementSibling() { return this.sibling(-1); }

  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.setChildren([new Text(String(v))]); }
  get innerText() { return this.textContent; }
  set innerText(v) { this.textContent = v; }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(html) { this.setChildren(parse(String(html), this.ownerDocument)); }
  get outerHTML() { return serialize(this); }
  insertAdjacentHTML(where, html) {
    const nodes = parse(String(html), this.ownerDocument);
    if (where === 'beforeend') nodes.forEach((n) => this.appendChild(n));
    else if (where === 'afterbegin') nodes.reverse().forEach((n) => this.prepend(n));
    else if (where === 'beforebegin' && this.parentNode) nodes.forEach((n) => this.parentNode.insertBefore(n, this));
    else if (where === 'afterend' && this.parentNode) nodes.reverse().forEach((n) => this.parentNode.insertBefore(n, this.nextElementSibling));
  }

  setChildren(nodes) { this.childNodes.forEach((n) => { n.parentNode = null; }); this.childNodes = []; nodes.forEach((n) => this.appendChild(n)); }
  appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); return n; }
  append(...ns) { ns.forEach((n) => this.appendChild(typeof n === 'string' ? new Text(n) : n)); }
  prepend(n) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.unshift(n); }
  insertBefore(n, ref) { if (!ref) return this.appendChild(n); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, n); return n; }
  removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...ns) { this.setChildren(ns); }
  replaceWith(n) { if (this.parentNode) { this.parentNode.insertBefore(n, this); this.remove(); } }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  cloneNode() { const c = new Element(this.localName, this.ownerDocument); c.attrs = new Map(this.attrs); c.innerHTML = this.innerHTML; return c; }

  descendants() { const out = []; const walk = (e) => { for (const c of e.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const list = parseSelector(sel); return this.descendants().filter((e) => list.some((s) => matchComplex(e, s, this))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  getElementsByTagName(t) { return this.descendants().filter((e) => t === '*' || e.localName === t.toLowerCase()); }
  matches(sel) { return parseSelector(sel).some((s) => matchComplex(this, s, null)); }
  closest(sel) { for (let e = this; e && e.nodeType === 1; e = e.parentNode) if (e.matches(sel)) return e; return null; }

  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatchEvent(ev) {
    if (!ev.target) ev.target = this;
    ev.currentTarget = this;
    for (const fn of [...(this.listeners[ev.type] || [])]) (typeof fn === 'function' ? fn : fn.handleEvent).call(this, ev);
    if (ev.bubbles && !ev.stopped && this.parentNode && this.parentNode.dispatchEvent) this.parentNode.dispatchEvent(ev);
    return !ev.defaultPrevented;
  }
  click() { if (!this.disabled) this.dispatchEvent(new FakeEvent('click', { bubbles: true })); }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  select() {}
  scrollIntoView() {}
  scrollTo() {}
  scrollBy() {}
  showModal() { this.toggleAttribute('open', true); }
  close() { this.toggleAttribute('open', false); }
  animate() { return { finished: Promise.resolve(), cancel() {}, onfinish: null }; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 }; }
  getClientRects() { return []; }
  get offsetWidth() { return 0; }
  get offsetHeight() { return 0; }
  get offsetTop() { return 0; }
  get clientWidth() { return 0; }
  get clientHeight() { return 0; }
  get scrollWidth() { return 0; }
  get scrollHeight() { return 0; }
}

function serialize(n) {
  if (n.nodeType === 3) return encode(n.data).replace(/&quot;/g, '"');
  const attrs = [...n.attrs].map(([k, v]) => (v === '' && !/^(alt|value|data-|aria-)/.test(k) ? ` ${k}` : ` ${k}="${encode(v)}"`)).join('');
  if (VOID.has(n.localName)) return `<${n.localName}${attrs}>`;
  return `<${n.localName}${attrs}>${n.childNodes.map(serialize).join('')}</${n.localName}>`;
}

/** Markup → nodes. Tolerant like a browser: a stray end tag is skipped, open tags close at the end. */
function parse(html, doc) {
  const root = new Element('#root', doc);
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let last = 0;
  let m;
  const text = (t) => { if (t) stack[stack.length - 1].appendChild(new Text(decode(t))); };
  while ((m = re.exec(html))) {
    text(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      const at = stack.map((e) => e.localName).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const el = new Element(m[2], doc);
    const ar = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a;
    while ((a = ar.exec(m[3] || ''))) el.attrs.set(a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? ''));
    stack[stack.length - 1].appendChild(el);
    if (VOID.has(el.localName) || m[4]) continue;
    if (el.localName === 'script' || el.localName === 'style' || el.localName === 'textarea') {
      const end = html.toLowerCase().indexOf(`</${el.localName}`, last);
      const body = html.slice(last, end < 0 ? html.length : end);
      if (body) el.appendChild(new Text(decode(body)));
      re.lastIndex = last = end < 0 ? html.length : html.indexOf('>', end) + 1;
      continue;
    }
    stack.push(el);
  }
  text(html.slice(last));
  const nodes = [...root.childNodes];
  nodes.forEach((n) => { n.parentNode = null; });
  return nodes;
}

// ---- Selectors ---------------------------------------------------------------------------

function splitTop(s, sep) {
  const out = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const ch of s) {
    if (quote) { if (ch === quote) quote = ''; cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (depth === 0 && sep(ch)) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** "a b > c, d" → [[{comb:' ', compound}, …], …], each list right-most last. */
function parseSelector(sel) {
  return splitTop(sel, (c) => c === ',').map((part) => {
    const toks = [];
    let comb = ' ';
    const spaced = part.replace(/\s*>\s*/g, ' > ').trim();
    for (const t of splitTop(spaced, (c) => /\s/.test(c)).filter(Boolean)) {
      if (t === '>') { comb = '>'; continue; }
      toks.push({ comb, compound: parseCompound(t) });
      comb = ' ';
    }
    if (!toks.length) throw new SyntaxError(`fake-dom: empty selector "${sel}"`);
    return toks;
  });
}

function parseCompound(t) {
  const parts = [];
  const re = /^(\*|[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([~^$*|]?=)(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]|:([\w-]+)(?:\(((?:[^()]|\([^()]*\))*)\))?/g;
  let at = 0;
  let m;
  while ((m = re.exec(t)) && m.index === at) {
    at = re.lastIndex;
    if (m[1]) parts.push({ tag: m[1].toLowerCase() });
    else if (m[2]) parts.push({ id: m[2] });
    else if (m[3]) parts.push({ cls: m[3] });
    else if (m[4]) parts.push({ attr: m[4].toLowerCase(), op: m[5], val: m[6] ?? m[7] ?? m[8] });
    else parts.push({ pseudo: m[9], arg: m[10] });
    if (re.lastIndex === t.length) break;
  }
  if (at !== t.length) throw new SyntaxError(`fake-dom: unsupported selector part "${t.slice(at)}" in "${t}"`);
  return parts;
}

function matchCompound(e, parts) {
  return parts.every((p) => {
    if (p.tag) return p.tag === '*' || e.localName === p.tag;
    if (p.id) return e.id === p.id;
    if (p.cls) return e.classes().includes(p.cls);
    if (p.attr) {
      if (!e.attrs.has(p.attr)) return false;
      if (!p.op) return true;
      const v = e.attrs.get(p.attr);
      if (p.op === '=') return v === p.val;
      if (p.op === '^=') return v.startsWith(p.val);
      if (p.op === '$=') return v.endsWith(p.val);
      if (p.op === '*=') return v.includes(p.val);
      if (p.op === '~=') return v.split(/\s+/).includes(p.val);
      return v === p.val || v.startsWith(`${p.val}-`);
    }
    switch (p.pseudo) {
      case 'not': return !parseSelector(p.arg).some((s) => matchComplex(e, s, null));
      case 'checked': return e.checked;
      case 'disabled': return e.disabled;
      case 'focus': case 'focus-visible': return e.ownerDocument.activeElement === e;
      case 'first-child': return e.previousElementSibling === null;
      case 'last-child': return e.nextElementSibling === null;
      case 'scope': return false;
      default: throw new SyntaxError(`fake-dom: unsupported pseudo-class :${p.pseudo}`);
    }
  });
}

function matchComplex(e, toks, scope) {
  const step = (el, i) => {
    if (!matchCompound(el, toks[i].compound)) return false;
    if (i === 0) return true;
    if (toks[i].comb === '>') { const p = el.parentElement; return Boolean(p && p !== scope && step(p, i - 1)); }
    for (let p = el.parentElement; p && p !== scope; p = p.parentElement) if (step(p, i - 1)) return true;
    return false;
  };
  return step(e, toks.length - 1);
}

// ---- Document and window -----------------------------------------------------------------

class FakeEvent {
  constructor(type, o = {}) { this.type = type; this.bubbles = Boolean(o.bubbles); this.defaultPrevented = false; Object.assign(this, o); }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = true; }
}

function storage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}

/**
 * Install a fake document/window/location on globalThis, with `body` markup (default: the
 * page's two fixed elements, #app and #announce). Returns { document, window, restore }.
 */
export function installFakeDom(body = '<main id="app"></main><div id="announce" aria-live="polite"></div>') {
  const doc = {
    nodeType: 9,
    activeElement: null,
    listeners: {},
    title: '',
    cookie: '',
    visibilityState: 'visible',
    hidden: false,
  };
  const html = new Element('html', doc);
  const head = new Element('head', doc);
  const bodyEl = new Element('body', doc);
  html.appendChild(head);
  html.appendChild(bodyEl);
  bodyEl.innerHTML = body;
  Object.assign(doc, {
    documentElement: html, head, body: bodyEl, activeElement: bodyEl,
    getElementById: (id) => html.descendants().find((e) => e.id === id) || null,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    getElementsByTagName: (t) => html.getElementsByTagName(t),
    createElement: (t) => new Element(t, doc),
    createTextNode: (t) => new Text(t),
    addEventListener: Element.prototype.addEventListener,
    removeEventListener: Element.prototype.removeEventListener,
    dispatchEvent: Element.prototype.dispatchEvent,
    execCommand: () => false,
  });
  html.parentNode = doc;
  const listeners = {};
  const loc = {
    _hash: '', pathname: '/', search: '', origin: 'http://localhost', protocol: 'http:', host: 'localhost',
    get hash() { return this._hash; },
    set hash(v) { const h = String(v); this._hash = h && !h.startsWith('#') ? `#${h}` : h; },
    get href() { return `http://localhost/${this._hash}`; },
    assign() {}, replace() {}, reload() {},
  };
  const mq = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  const win = {
    document: doc, location: loc, listeners,
    innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0, pageYOffset: 0, devicePixelRatio: 1,
    matchMedia: mq,
    scrollTo() {}, scrollBy() {}, open() { return null; }, print() {},
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener: (t, fn) => { listeners[t] = (listeners[t] || []).filter((f) => f !== fn); },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(() => fn(0), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    localStorage: storage(), sessionStorage: storage(),
    history: { state: null, length: 1, back() {}, pushState() {}, replaceState() {} },
    navigator: { userAgent: 'fake-dom', clipboard: { writeText: async () => {} }, share: undefined, language: 'en-US' },
  };
  class Observer { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
  // The page's timers (Home's typing demo, fades) are tracked, unref'd and cleared on restore,
  // so a drawn screen never keeps the test process alive.
  const timers = new Set();
  const track = (make, clear) => [(fn, ms, ...a) => { const t = make(fn, ms, ...a); if (t && t.unref) t.unref(); timers.add([t, clear]); return t; }, (t) => clear(t)];
  const [setT, clearT] = track(setTimeout, clearTimeout);
  const [setI, clearI] = track(setInterval, clearInterval);
  win.setTimeout = setT; win.clearTimeout = clearT; win.setInterval = setI; win.clearInterval = clearI;
  win.requestAnimationFrame = (fn) => setT(() => fn(0), 0);
  const globals = {
    setTimeout: setT, clearTimeout: clearT, setInterval: setI, clearInterval: clearI,
    document: doc, window: win, location: loc, matchMedia: mq, localStorage: win.localStorage, sessionStorage: win.sessionStorage,
    history: win.history, requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame,
    getComputedStyle: win.getComputedStyle, scrollTo: win.scrollTo, innerWidth: 1280, innerHeight: 800,
    IntersectionObserver: Observer, ResizeObserver: Observer, MutationObserver: Observer,
    Event: FakeEvent, CustomEvent: FakeEvent, KeyboardEvent: FakeEvent, HTMLElement: Element, Element,
  };
  const saved = {};
  for (const [k, v] of Object.entries(globals)) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  // navigator is a getter on newer Node: shadow it the same way.
  saved.navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true, writable: true });
  const restore = () => {
    for (const [t, clear] of timers) clear(t);
    timers.clear();
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  };
  return { document: doc, window: win, restore };
}
