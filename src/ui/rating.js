// Rating card (roadmap #7, RL): after Plans, one quiet card asks
//   "How good were these options?"  1–5, one tap saves it
//   "Which would you book?"         one of the plans, or "None of these"
// Each tap posts on its own (POST /api/runs/:id/rating), so the traveler can
// answer one, both or neither. "Not now" hides the card for this trip. It never
// blocks the page and never moves anything above it.
//
// Pure parts only (markup and the next state), so they can be tested in Node;
// src/ui/app.js holds the few lines that wire it to the page.

export const RATE_ENDS = ['Not useful', 'Very good'];
export const RATE_WORDS = { 1: 'not useful', 2: 'weak', 3: 'OK', 4: 'good', 5: 'very good' };

const rateEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A fresh card state for a run. */
export function rateStart(runId) {
  return { runId, value: null, chosen: null, dismissed: false, status: '', editing: false };
}

/** Whether the card shows: a run id, rating from the page allowed, a backend that can post, at least one plan, not dismissed. */
export function rateVisible(st, { runId, ratingOpen, canRate, plans }) {
  return Boolean(runId && ratingOpen && canRate && plans && plans.length && st && st.runId === runId && !st.dismissed);
}

/**
 * The state after a tap, and the one answer to post (null when nothing to send).
 * tap = { rate: 1–5 } | { choose: key | 'none' } | { close: true } | { edit: true }
 */
export function rateTap(st, tap) {
  if (tap.close) return { st: { ...st, dismissed: true }, send: null };
  if (tap.edit) return { st: { ...st, editing: true, status: '' }, send: null };
  if (tap.rate) {
    const v = Number(tap.rate);
    if (!Number.isInteger(v) || v < 1 || v > 5) return { st, send: null };
    return { st: { ...st, value: v, status: 'saving' }, send: { rating: v } };
  }
  if (tap.choose) return { st: { ...st, chosen: tap.choose, status: 'saving' }, send: { chosen_plan: tap.choose } };
  return { st, send: null };
}

/** After the post: saved, or put the tapped answer back and say so. */
export function rateSaved(st, ok, before) {
  if (ok) return { ...st, status: 'saved', editing: st.editing && !(st.value && st.chosen) };
  return { ...before, status: 'error' };
}

const STATUS = {
  saving: '',
  saved: 'Saved. Thank you.',
  error: "Couldn't save that. Tap again to try once more.",
};

/** The card's markup. plans = [{ key, label }]. */
export function rateCardHtml(st, plans) {
  const done = st.value && st.chosen && !st.editing;
  if (done) {
    return `<section class="ratecard done" id="rateCard" aria-label="Your rating">
      <p class="small ash"><span class="dotnote"></span>Thanks for rating these options. It helps Itinera learn what a good plan is for you. <button class="ul" type="button" data-rate-edit>Change</button></p>
    </section>`;
  }
  const pill = (v) => `<button type="button" role="radio" class="rpill${st.value === v ? ' on' : ''}" data-rate="${v}" aria-checked="${st.value === v}" aria-label="${v} of 5, ${RATE_WORDS[v]}">${v}</button>`;
  const chip = (key, label) => `<button type="button" role="radio" class="rchip${st.chosen === key ? ' on' : ''}" data-choose="${rateEsc(key)}" aria-checked="${st.chosen === key}">${rateEsc(label)}</button>`;
  return `<section class="ratecard" id="rateCard" aria-labelledby="rateH">
      <div class="rch"><h3 id="rateH">How good were these options?</h3><button class="ul ash rclose" type="button" data-rate-close>Not now</button></div>
      <div class="rscale" role="radiogroup" aria-labelledby="rateH">${[1, 2, 3, 4, 5].map(pill).join('')}</div>
      <p class="rends" aria-hidden="true"><span>${RATE_ENDS[0]}</span><span>${RATE_ENDS[1]}</span></p>
      <h4 id="bookH">Which would you book?</h4>
      <div class="rchoose" role="radiogroup" aria-labelledby="bookH">${plans.map((p) => chip(p.key, p.label)).join('')}${chip('none', 'None of these')}</div>
      <p class="rstatus${st.status === 'error' ? ' err' : ''}" role="status" aria-live="polite">${STATUS[st.status] || ''}</p>
    </section>`;
}
