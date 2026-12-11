// Visitor backend (roadmap 8, #127): the signed-out samples page (/sample). Same interface as backend-remote.js, but
// it never touches the network: the two stored samples (lib/visitor.ts) come with the page, and everything that would
// search, ask the AI, look up a hotel or a guide, or save anything answers here, at once, with nothing sent.
// The chat is off for a visitor: whatever is typed or tapped gets one fixed line that says how to get in.

export const VISITOR_COPY = {
  chat: 'The chat answers once you have an invite. This sample shows what Itinera made for one trip; request an invite on the front page to plan your own.',
  search: 'Planning your own trip needs an invite. Request one on the front page.',
  why: 'Needs an invite',
  cabin: 'Other cabins open with an invite.',
};

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

/** Stays per stay window came as data; swaps need them as a function (as backend-remote.js does). */
function withStaysFor(result) {
  if (result && result.stays_by_window) result.staysFor = (f) => result.stays_by_window[f.stay_window.key] || [];
  return result;
}

/** samples = lib/visitor.ts VisitorSamples. */
export function visitorBackend(samples) {
  const S = samples || {};
  let stars = clone(S.stars || []);
  const no = { ok: false, status: 403 };
  const refused = (message) => ({ ok: false, reason: 'visitor', message });
  return {
    sample: false,
    visitor: true,

    async read() { throw new Error(VISITOR_COPY.search); },
    canSearch() { return { ok: false, why: VISITOR_COPY.why, note: VISITOR_COPY.search }; },
    async search() { return { blocked: true, reason: 'visitor', message: VISITOR_COPY.search }; },
    async resume() { throw new Error(VISITOR_COPY.search); },

    async loadRun(id) {
      const body = S.runs && S.runs[id];
      if (!body || !body.result) return { ok: false, reason: 'missing' };
      const run = clone(body);
      return { ok: true, run: { ...run, result: withStaysFor(run.result) } };
    },
    async loadChat() { return { ok: true, turns: [], at: 0 }; },
    async saveChat() { return { ok: true, status: 200 }; },
    async loadVersions(trip) {
      const v = S.versions;
      return v && v.trip === trip ? { ok: true, versions: clone(v.versions), chosen: v.chosen || null, at: Number(v.at) || 0 } : { ok: false, status: 404 };
    },
    async loadPicks(run) { return { ok: true, picks: clone((S.picks || {})[run] || null), at: 0 }; },
    async savePicks() { return { ok: true, status: 200 }; },
    async saveVersions() { return { ok: true, status: 200 }; },
    async layoutLater() { return { ok: false }; },

    async homePicks() { return []; },
    async prefs() { return null; },
    async stars() { return clone(stars); },
    async saveStar(change) {
      // Kept in this page only.
      if (change && change.star && change.star.hotel_id) stars = [...stars.filter((s) => !(s.city === change.star.city && s.hotel_id === change.star.hotel_id)), clone(change.star)];
      else if (change && change.unstar) stars = stars.filter((s) => !(s.city === change.unstar.city && s.hotel_id === change.unstar.hotel_id));
      return clone(stars);
    },
    async saveProfile() { return null; },
    async savePrefs() { /* the tab keeps it */ },

    async searchCabin(runId, cabin, leg) {
      const r = (S.cabins || {})[`${runId}:${cabin}:${leg || ''}`];
      if (!r || !Array.isArray(r.flights)) return refused(VISITOR_COPY.cabin);
      return { ok: true, flights: clone(r.flights), closest: Boolean(r.closest), checked_at: r.checked_at || null, looked: Number.isFinite(r.looked) ? r.looked : null };
    },
    async shiftSplit() { return refused(VISITOR_COPY.search); },
    async clientError() { /* nothing is sent */ },
    async hotelDetails() { return { ok: false }; },
    async cityGuide() { return { ok: false }; },
    async entrySource() { return { ok: false }; },
    async rate() { return no; },

    async ask() { return { ok: true, body: { parts: [{ text: VISITOR_COPY.chat }], actions: [] } }; },
  };
}
