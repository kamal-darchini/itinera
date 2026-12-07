// ASK-1 (Kamal, 2026-12-06: "a window should pop up. Traveler will miss the AI chat asking silently ... Then the pop-up
// window will be dynamic, we don't have to manage one by one"). One generic, calm dialog for any question the AI marks
// ask_as: popup: a title, one short line, the options as buttons (each with its detail line, best first, as the AI
// ranked them), an optional free-text answer, Close (and Esc). The question also stays in the chat; the page's
// controller (src/ui/app.js, opAskPopup) sends a tap down the same path as the chat's buttons, typed words as typed.
// Styles: the PROFILE-2 dialog's (.pdlg .pfdlg .pfdin …) plus .aq* in styles.css.

const aqEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ASK_POPUP_COPY = {
  title: 'Before we go on',
  close: 'Close',
  freeLabel: 'Or answer in your words',
  freePlaceholder: 'Type your answer…',
  send: 'Send',
  foot: 'This question also stays in the chat.',
};

/**
 * spec: { title, lead, options: [{ label, detail }], free } → the dialog's inner HTML.
 * Ids: aqTitle (aria-labelledby), aqLead (aria-describedby). Buttons: data-aqopt="i", data-aq="close|send", input data-aqfree.
 */
export function askPopupHtml(spec) {
  const s = spec || {};
  const opts = Array.isArray(s.options) ? s.options.filter((o) => o && o.label) : [];
  const list = opts.length
    ? `<div class="aqopts" role="group" aria-labelledby="aqTitle">${opts.map((o, i) => `<button type="button" class="aqopt${i === 0 ? ' aqfirst' : ''}" data-aqopt="${i}"><span class="aqlabel">${aqEsc(o.label)}</span>${o.detail ? `<span class="aqdetail">${aqEsc(o.detail)}</span>` : ''}</button>`).join('')}</div>`
    : '';
  const free = s.free !== false
    ? `<form class="aqfree" data-aqform="1"><label class="aqfreel" for="aqFree">${aqEsc(ASK_POPUP_COPY.freeLabel)}</label><div class="aqfreerow"><input id="aqFree" class="askin aqin" data-aqfree="1" autocomplete="off" placeholder="${aqEsc(ASK_POPUP_COPY.freePlaceholder)}"><button type="submit" class="btn sm" data-aq="send">${aqEsc(ASK_POPUP_COPY.send)}</button></div></form>`
    : '';
  return `<div class="pfdin aqin-wrap">
    <div class="pfdhead"><h2 class="pfdtitle" id="aqTitle">${aqEsc(s.title || ASK_POPUP_COPY.title)}</h2><button type="button" class="ul pfdclose" data-aq="close">${aqEsc(ASK_POPUP_COPY.close)}</button></div>
    ${s.lead ? `<p class="pfdlede aqlead" id="aqLead">${aqEsc(s.lead)}</p>` : ''}
    ${list}${free}
    <p class="small pfdfoot">${aqEsc(ASK_POPUP_COPY.foot)}</p>
  </div>`;
}
