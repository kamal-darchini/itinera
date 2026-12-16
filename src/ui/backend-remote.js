// Remote backend (Phase 1): the server reads the brief (intake agent or
// keywords) and runs the search; progress streams back as newline-delimited
// JSON events. Same interface as backend-local.js.

import { sampleRouteFor, isMultiCity } from '../intake/parse.js';

/**
 * Decision #90: every API needs a session. When one ends (30 days, signed out, or the
 * person was removed), the next call gets 401 and the page goes to sign in, coming back
 * to the same screen (#/… included) afterwards.
 */
export function signInUrl(loc, { ended = false } = {}) {
  const here = `${loc.pathname || '/'}${loc.search || ''}${loc.hash || ''}`;
  // Roadmap #6: a session that ended mid-use says so on the sign-in page ("Your sign-in has ended.").
  const q = [here === '/' ? '' : `next=${encodeURIComponent(here)}`, ended ? 'ended=1' : ''].filter(Boolean).join('&');
  return q ? `/login?${q}` : '/login';
}
const fetch = async (url, init) => {
  const res = await globalThis.fetch(url, init);
  if (res && res.status === 401 && res.headers?.get?.('x-itinera-auth') === 'sign-in' && typeof location !== 'undefined' && location.assign) location.assign(signInUrl(location, { ended: true }));
  return res;
};

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.message || `The server answered ${res.status}.`);
  }
  return res;
}

/** Stays per stay window came as data; swaps need them as a function again. */
function withStaysFor(result) {
  if (result.stays_by_window) result.staysFor = (f) => result.stays_by_window[f.stay_window.key] || [];
  return result;
}

/**
 * Polish 3: after the plans, the stream may carry one {type:"layout"} event, and
 * (roadmap #3) one {type:"nearby"} event with cheaper dates. Never throws.
 */
export async function readLayout(reader, decoder, buf, onLayout, onNearby) {
  try {
    for (;;) {
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === 'layout' && ev.result && onLayout) onLayout({ layout: ev.layout, result: withStaysFor(ev.result) });
        else if (ev.type === 'nearby' && ev.nearby && onNearby) onNearby(ev.nearby);
      }
      const { value, done } = await reader.read();
      if (value) buf += decoder.decode(value, { stream: true });
      if (done) return;
    }
  } catch { /* the plans already stand */ }
}

/**
 * North-star #6: how long the page waits on a quiet stream and on a run it resumes.
 * The server pings every 10 s, so 30 s of silence means the stream is gone. A resumed
 * run is read from the store every 2 s for up to 300 s (round 5: the run stops at 240 s, the layout
 * follows, Cloud Run cuts a request at 300 s). Reads only (Firestore, ≤ 150 per resume): a resume never
 * searches again and never calls a paid provider.
 */
export const STREAM_TIMING = { stallMs: 30_000, pollMs: 2_000, resumeMs: 300_000 };

/** HF-403: how long the chat waits for one answer before it says so (the server bounds a message at 25 s). Tests shorten it. */
export const ASK_CLIENT = { ms: 45_000 };

class StreamLost extends Error {}

/** One read of the stream, or StreamLost after stallMs with no bytes (0 = no limit). */
async function readWithin(reader, ms) {
  if (!ms) return reader.read();
  let t;
  const stalled = new Promise((_, reject) => { t = setTimeout(() => reject(new StreamLost('stalled')), ms); });
  try { return await Promise.race([reader.read(), stalled]); } finally { clearTimeout(t); }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * North-star #6: the stream dropped after the server named the run. Read the run until it
 * is no longer running (GET /api/runs/<id>), then load its saved result
 * (GET /api/runs/<id>/trip): the same answer the stream would have carried, layout included.
 */
async function resumeRun(runId, t) {
  const until = Date.now() + t.resumeMs;
  for (;;) {
    let run = null;
    try {
      const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`, { cache: 'no-store' });
      if (res.status === 404) throw new Error('The search was lost. Please search again.');
      if (res.ok) run = await res.json().catch(() => null);
    } catch (e) {
      if (!(e instanceof TypeError)) throw e; // offline for a moment: keep trying
    }
    if (run && run.status === 'failed') throw new Error(run.error || 'The search failed.');
    if (run && run.status && run.status !== 'running') {
      const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/trip`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.result) throw new Error('The search finished, but its result could not be loaded. Open it from Your trips.');
      return { result: withStaysFor(body.result), sample: body.sample === true, now: Date.parse(body.checked_at) || Date.now(), runId, cached: null, priceChange: body.price_change || null, ratingOpen: body.rating_open === true, resumed: true };
    }
    if (Date.now() + t.pollMs > until) throw new Error('Lost touch with the search. It may still finish: open it from Your trips in a minute.');
    await wait(t.pollMs);
  }
}

/**
 * Any city (Kamal, 2026-11-21): a city Claude just looked up (by the reading, or the chat: UX-3 H12) joins this page's
 * lists, so its chips, areas and plans read like a hand-entered one. Ours always win.
 */
export function takeLearned(data, learned) {
  if (!learned || !data || !data.places) return;
  // A learned place the server looked up again (NOAIR-4: its airports) replaces the page's older copy.
  for (const [k, c] of Object.entries(learned.cities || {})) if (!data.places.cities[k] || data.places.cities[k].learned) data.places.cities[k] = c;
  for (const [code, a] of Object.entries(learned.airports || {})) if (data.airports && !data.airports[code]) data.airports[code] = a;
  // North-star #9: the official entry page for a new country, looked up with the city.
  for (const [cc, e] of Object.entries(learned.entry || {})) { const kept = (data.places.entry_sources ||= {}); if (!kept[cc]) kept[cc] = e; }
}

/** timing (tests only): overrides STREAM_TIMING. */
/**
 * CHAT-SPEED (roadmap 9): reads /api/ask's NDJSON lines: each {progress} goes to onProgress as it comes, the last
 * {status, body} is returned (null when the stream ended without one).
 */
export async function askStream(res, onProgress) {
  let last = null;
  const take = (ln) => {
    if (!ln.trim()) return;
    let o;
    try { o = JSON.parse(ln); } catch { return; }
    if (o && typeof o.progress === 'string') { try { onProgress(o.progress); } catch { /* the page's own */ } } else if (o && Number.isInteger(o.status)) last = o;
  };
  if (!res.body || typeof res.body.getReader !== 'function') { String(await res.text()).split('\n').forEach(take); return last; }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    lines.forEach(take);
  }
  take(buf + dec.decode());
  return last;
}

export function remoteBackend({ sample, data, timing = null }) {
  const t = { ...STREAM_TIMING, ...(timing || {}) };
  return {
    sample,

    /** Roadmap 12 (src/ui/funnel.js): one anonymous funnel step, { step } only, as a beacon. Never throws. */
    funnel(body) {
      try {
        if (navigator.sendBeacon && navigator.sendBeacon('/api/funnel', new Blob([body], { type: 'application/json' }))) return;
        fetch('/api/funnel', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true }).catch(() => {});
      } catch { /* uncounted */ }
    },

    async read(text, today) {
      const res = await postJson('/api/trips', { text, today });
      const body = await res.json(); // { brief, source, note, learned? }
      takeLearned(data, body && body.learned);
      return body;
    },

    canSearch(brief) {
      // Loop 8: the server reads two cities only with ITINERA_MULTI_CITY on, and /api/search
      // refuses a 2-city brief while it is off (R49), so the page lets a 2-city brief search.
      if (isMultiCity(brief)) return brief.origin.value ? { ok: true } : { ok: false, why: 'Pick where from' };
      if (!brief.origin.value || !brief.destination.value) return { ok: false, why: 'Pick where from and where to' };
      if (sample && !sampleRouteFor(brief, data.places)) {
        return { ok: false, why: 'No sample data for this route', note: 'Live search is off, so only the sample routes work: Seattle → Lisbon, Denver → Mexico City and Boston → Osaka.' };
      }
      return { ok: true };
    },

    async search(brief, opts, onProgress) {
      // Decision #59: `?layout=ai` on the page asks for the AI layout even with the switch off (the PL's live checks).
      const ai = typeof location !== 'undefined' && new URLSearchParams(location.search).get('layout') === 'ai';
      // Roadmap #1: fresh skips the saved result of the same search ("Check prices again").
      // Roadmap #23: with it, the run on screen and the kept pair, for the price compare (0 calls).
      // Compare plans (#97): a version of the trip (its limits are checked on the server; its AI layout waits for its first opening).
      const res = await postJson('/api/search', { brief, relaxations: opts.relaxations || [], ...(ai ? { layout: 'ai' } : {}), ...(opts.fresh ? { fresh: true, ...(opts.compareTo ? { compare_to: opts.compareTo, pick: opts.pick || null } : {}) } : {}), ...(opts.version ? { version: { trip: opts.version.trip, id: opts.version.id } } : {}) });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let runId = null; // North-star #6: named by the server once the run is stored
      for (;;) {
        let chunk;
        try {
          chunk = await readWithin(reader, t.stallMs);
        } catch (e) {
          // The stream dropped or went quiet. With the run's id, pick it up from the store.
          if (!runId) throw e instanceof StreamLost ? new Error('The search stopped answering. Please try again.') : e;
          if (reader.cancel) reader.cancel().catch(() => {});
          return resumeRun(runId, t);
        }
        const { value, done } = chunk;
        if (value) buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.type === 'step') onProgress(ev);
          else if (ev.type === 'run') {
            runId = ev.run_id || runId;
            // The page keeps the id with its draft, so a reload picks this run up instead of searching again.
            if (runId && opts.onRun) { try { opts.onRun(runId); } catch { /* the search goes on */ } }
          }
          // North-star #6, part 2: the first results (the flights that fit, before the hotels).
          else if (ev.type === 'flights') { if (opts.onFlights) { try { opts.onFlights(ev); } catch { /* the search goes on */ } } }
          else if (ev.type === 'blocked') return { blocked: true, reason: ev.reason, cap: ev.cap || '', message: ev.message };
          else if (ev.type === 'error') throw new Error(ev.message);
          else if (ev.type === 'result') {
            // Polish 3: show the plans now; keep reading for the AI layout, which may follow.
            if (opts.onLayout || opts.onNearby) readLayout(reader, decoder, buf, opts.onLayout, opts.onNearby);
            return { result: withStaysFor(ev.result), sample: ev.sample, now: ev.now, runId: ev.run_id || null, cached: ev.cached || null, pricesAt: ev.prices_at || null, priceChange: ev.price_change || null, ratingOpen: ev.rating_open === true };
          }
          // {type:"ping"} (north-star #6) only keeps the line busy.
        }
        if (done) {
          if (runId) return resumeRun(runId, t);
          throw new Error('The search ended without a result.');
        }
      }
    },

    /**
     * A reload during a search: pick the run up by its id (GET /api/runs/<id> until it is no longer running,
     * then GET /api/runs/<id>/trip), as a dropped stream does. Reads only: never a second search.
     * Resolves like search(); throws with a plain message when the run failed or was lost.
     */
    async resume(runId) {
      return resumeRun(runId, t);
    },

    /**
     * Share link: reopen a finished search from the store (GET /api/runs/:id/trip).
     * A read only, no search and no paid call. → { ok:true, run } | { ok:false, reason }.
     */
    async loadRun(id) {
      let res;
      try { res = await fetch(`/api/runs/${encodeURIComponent(id)}/trip`, { cache: 'no-store' }); } catch { return { ok: false, reason: 'offline' }; }
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.result) return { ok: false, reason: body.reason || (res.status >= 500 ? 'offline' : 'missing') };
      return { ok: true, run: { ...body, result: withStaysFor(body.result) } };
    },

    /**
     * North-star #7: this traveler's own conversation about a trip (GET /api/runs/:id/chat), to draw it
     * again when the trip reopens. A read only. → { ok: true, turns, at } | { ok: false, status }. Never throws.
     */
    async loadChat(runId) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/chat`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        return res.ok && Array.isArray(body.turns) ? { ok: true, turns: body.turns, at: Number(body.at) || 0 } : { ok: false, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    },
    /**
     * North-star #7: keep the conversation with its trip (POST /api/runs/:id/chat { turns, at }); keepalive
     * when the page is closing. → { ok, status }. Never throws.
     */
    async saveChat(runId, thread, o = {}) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(thread), ...(o.keepalive ? { keepalive: true } : {}) });
        return { ok: res.ok, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    },

    /**
     * Compare plans (#97): the trip's versions (GET /api/runs/<trip>/versions, the owner's only). A read only.
     * → { ok: true, versions, chosen, at } | { ok: false, status }. Never throws.
     */
    async loadVersions(trip) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(trip)}/versions`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        return res.ok && Array.isArray(body.versions) ? { ok: true, versions: body.versions, chosen: body.chosen || null, at: Number(body.at) || 0 } : { ok: false, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    },
    /** UX-4: this traveler's picks on a run (GET /api/runs/<run>/picks). → { ok, picks, at } | { ok: false }. Never throws. */
    async loadPicks(run) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(run)}/picks`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        return res.ok ? { ok: true, picks: body.picks || null, at: Number(body.at) || 0 } : { ok: false, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    },
    /** UX-4: keep this traveler's picks on a run (POST /api/runs/<run>/picks { picks, at }). Never throws. */
    async savePicks(run, picks) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(run)}/picks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ picks, at: Date.now() }) });
        return { ok: res.ok, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    },
    /** Compare plans (#97): keep the trip's versions (POST /api/runs/<trip>/versions { versions, chosen, at }). Never throws. */
    async saveVersions(trip, body) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(trip)}/versions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        return { ok: res.ok, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    },
    /**
     * Compare plans (#97, AC-V12): a version's AI layout and arrangement, when it is first opened (POST /api/runs/<run>/layout).
     * Once per run (≈ $0.002 of Anthropic). → { ok: true, layout, result } | { ok: false }. Never throws.
     */
    async layoutLater(runId) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/layout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        const body = await res.json().catch(() => ({}));
        return res.ok ? { ok: true, layout: body.layout || null, result: body.result ? withStaysFor(body.result) : null } : { ok: false };
      } catch {
        return { ok: false };
      }
    },

    /**
     * Roadmap Now #2: a few places good to visit this month, for Home's "where to" chips (GET /api/home-picks).
     * One Haiku call per month for everyone on the server, none per page load. → [{ name, country }] ([] when none). Never throws.
     */
    async homePicks() {
      try {
        const res = await fetch('/api/home-picks', { cache: 'no-store' });
        const b = res.ok ? await res.json() : null;
        return b && Array.isArray(b.places) ? b.places.filter((p) => p && typeof p.name === 'string' && p.name).map((p) => ({ name: p.name, country: typeof p.country === 'string' ? p.country : '' })) : [];
      } catch { return []; }
    },
    /** The signed-in traveler's settings (GET /api/prefs): { theme } or null. Never throws. */
    async prefs() {
      try { const res = await fetch('/api/prefs', { cache: 'no-store' }); return res.ok ? await res.json() : null; } catch { return null; }
    },
    /** STAR-1: the signed-in traveler's starred hotels (GET /api/stars) → [Star] or null. Never throws. */
    async stars() {
      try { const res = await fetch('/api/stars', { cache: 'no-store' }); const b = res.ok ? await res.json() : null; return b && Array.isArray(b.stars) ? b.stars : null; } catch { return null; }
    },
    /** STAR-1: star or unstar ({ star } | { unstar: { city, hotel_id } }) → the stars now, or null. Never throws. */
    async saveStar(change) {
      try { const res = await fetch('/api/stars', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) }); const b = res.ok ? await res.json() : null; return b && Array.isArray(b.stars) ? b.stars : null; } catch { return null; }
    },
    /**
     * PROFILE-1: one profile change from a tap (POST /api/prefs { profile: op }) → the profile now, or null. Never throws.
     * op: { set, src } | { forget } | { skip } | { asked } | { later } | { no_ask } | { pick } | { offered } | { forget_all } | { offer }.
     */
    async saveProfile(op) {
      try { const res = await fetch('/api/prefs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile: op }) }); return res.ok ? await res.json() : null; } catch { return null; }
    },
    /** Keep the traveler's settings (POST /api/prefs). Never throws. */
    async savePrefs(p) {
      try { await fetch('/api/prefs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }); } catch { /* the tab keeps it */ }
    },

    /**
     * Decision #73: the run's flights in another cabin (POST /api/cabin), asked for only
     * when the traveler taps that cabin. At most 1 Ignav call, none on a 3 h cache hit.
     * CABIN-2: a 2-city trip names the leg ('out' | 'between' | 'home'): 1 call for that leg only.
     * → { ok: true, flights, closest, checked_at } | { ok: false, message }. Never throws.
     */
    async searchCabin(runId, cabin, leg, o = {}) {
      try {
        // o.cachedOnly: the server's 3 h copy or nothing (a cabin version reopened), never a call.
        const res = await fetch('/api/cabin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ run_id: runId, cabin, ...(leg ? { leg } : {}), ...(o && o.cachedOnly ? { cached_only: true } : {}) }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(body.flights)) return { ok: false, reason: body.reason || 'error', message: body.message || '' };
        return { ok: true, flights: body.flights, closest: Boolean(body.closest), checked_at: body.checked_at || null, looked: Number.isFinite(body.looked) ? body.looked : null };
      } catch {
        return { ok: false, reason: 'offline', message: '' };
      }
    },

    /**
     * Roadmap #27: move a night between the two cities (POST /api/split), only on the traveler's
     * "Update" press. At most 1 Ignav call (the hop flight; none for train/bus or on my own) plus
     * the two cities' stay windows; 0 on a 3 h cache hit. keep = { f: [flight ids on screen] }.
     * → { ok: true, run } (run as loadRun gives it) | { ok: false, reason, message }. Never throws.
     */
    async shiftSplit(runId, nights, keep) {
      try {
        const res = await fetch('/api/split', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ run_id: runId, nights, keep: keep || null }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.result || !body.run_id) return { ok: false, reason: body.reason || 'error', message: body.message || '' };
        return { ok: true, run: { id: body.run_id, of_run: body.of_run, status: 'done', checked_at: body.checked_at, sample: body.sample === true, relaxations: [], brief: body.brief, result: withStaysFor(body.result), calls: body.calls || {}, cached: body.cached || null, same: body.same === true } };
      } catch {
        return { ok: false, reason: 'offline', message: '' };
      }
    },

    /**
     * Decision #78: one hotel's check-in/check-out times and bed types (GET /api/hotel/<run>/<hotel>),
     * asked for only when "Photos and details" or the Plan page opens. At most 1 LiteAPI call, none
     * on a 7-day cache hit. → { ok: true, details } | { ok: false }. Never throws.
     */
    /**
     * PLAN-1: a part of the page that threw, for the server log (POST /api/client-error): where, the error's own
     * message and its top frames. No trip, traveler or price. Fire and forget; never throws.
     */
    async clientError(report) {
      try {
        await fetch('/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report), keepalive: true });
      } catch { /* the log is a nicety */ }
    },

    async hotelDetails(runId, hotelId) {
      try {
        const res = await fetch(`/api/hotel/${encodeURIComponent(runId)}/${encodeURIComponent(hotelId)}`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body || body.hotel_id !== hotelId) return { ok: false };
        return { ok: true, details: body };
      } catch {
        return { ok: false };
      }
    },

    /**
     * Roadmap #25: a short AI "About <city>" guide (GET /api/guide/<run>/<city>), asked for only
     * when the traveler opens the card. At most 1 Haiku call per city per run, none on a 30-day
     * cache hit. → { ok: true, guide } | { ok: false }. Never throws.
     */
    async cityGuide(runId, city) {
      try {
        const res = await fetch(`/api/guide/${encodeURIComponent(runId)}/${encodeURIComponent(city)}`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body || body.city !== city) return { ok: false };
        return { ok: true, guide: body };
      } catch {
        return { ok: false };
      }
    },

    /**
     * North-star #9: the official entry-rules page for a destination country with none yet
     * (GET /api/entry/<CC>). -> { ok: true, source } | { ok: false }. Never throws.
     */
    async entrySource(cc) {
      try {
        const res = await fetch(`/api/entry/${encodeURIComponent(cc)}`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body || body.country !== cc || !body.source) return { ok: false };
        return { ok: true, source: body.source };
      } catch {
        return { ok: false };
      }
    },

    /**
     * Roadmap #7: one answer from the rating card ({ rating } or { chosen_plan }).
     * Same-origin POST; the server allows it only while ITINERA_RATING_OPEN is on.
     * -> { ok: true, rating, chosen_plan } | { ok: false, status }. Never throws.
     */
    async rate(runId, answer) {
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/rating`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(answer) });
        const body = await res.json().catch(() => ({}));
        return res.ok ? { ok: true, ...body } : { ok: false, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    },

    /**
     * Ask Itinera (docs/specs/ask-itinera.md): one message (POST /api/ask). The server runs one
     * short Haiku tool-use loop under the $ caps and 40 messages a day; nothing searches from it.
     * -> { ok: true, body } | { ok: false, status, body: { reason } }. Throws only when offline.
     * HF-403: an answer that never comes ends at ASK_CLIENT.ms (the server's own bound is 25 s) as a failed
     * answer (status 0, reason timeout), so the chat says so and offers Try again; no spinner is left hanging.
     */
    async ask(body, onProgress) {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), ASK_CLIENT.ms) : null;
      try {
        // CHAT-SPEED (roadmap 9): with onProgress the server streams the first reaction (what the chosen tool is
        // doing), then the answer as its last line; without it, the plain JSON as before.
        const headers = { 'content-type': 'application/json', ...(onProgress ? { accept: 'application/x-ndjson, application/json' } : {}) };
        const res = await fetch('/api/ask', { method: 'POST', headers, body: JSON.stringify(body), ...(ctrl ? { signal: ctrl.signal } : {}) });
        const streamed = onProgress && String((res.headers && res.headers.get && res.headers.get('content-type')) || '').includes('ndjson');
        const last = streamed ? await askStream(res, onProgress) : null;
        const status = last ? last.status : res.status;
        const out = last ? last.body || {} : streamed ? { reason: 'llm' } : await res.json().catch(() => ({}));
        const ok = status >= 200 && status < 300 && (!streamed || Boolean(last));
        if (ok) takeLearned(data, out && out.learned); // UX-3 (H12): a city the chat looked up joins the page's lists
        return ok ? { ok: true, body: out } : { ok: false, status: streamed && !last ? 502 : status, body: out };
      } catch (e) {
        if (ctrl && ctrl.signal.aborted) return { ok: false, status: 0, body: { reason: 'timeout' } };
        throw e;
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}
