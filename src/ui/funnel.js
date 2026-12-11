// Roadmap 12 (lib/funnel.ts): the one funnel step only the page can see, a booking link opened from the Book step.
// It sends { step: 'book' } and nothing else: no ID, no trip, no link, no cookie of its own (the request carries the
// sign-in cookie every API call carries). At most once per trip on screen per page load. Never on /sample (no API).

/** True for a click that opens a booking link: the Book step's hand-off button, or a flight link through /api/go/. */
export function isBookClick(target) {
  const a = target && target.closest ? target.closest('a[href]') : null;
  if (!a) return false;
  return a.classList.contains('hobtn') || /^\/api\/go\//.test(a.getAttribute('href') || '');
}

/** Wire the counter on the document. send(body) is the backend's funnel (src/ui/backend-remote.js); none, nothing is sent. */
export function watchBookClicks(doc, { send, where } = {}) {
  if (typeof send !== 'function') return;
  const seen = new Set();
  const post = send;
  const place = where || (() => String(location.hash || '').replace(/\/plan\/.*$|\?.*$/, ''));
  doc.addEventListener('click', (e) => {
    if (!isBookClick(e.target)) return;
    const k = place();
    if (seen.has(k)) return;
    seen.add(k);
    post(JSON.stringify({ step: 'book' }));
  }, true);
}
