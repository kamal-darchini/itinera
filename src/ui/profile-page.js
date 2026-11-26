// PROFILE-1 (docs/specs/profile.md §2, §4): the markup of "What Itinera knows about you" and of the chat's profile
// widgets, kept pure so tests draw it without a page. app.js wires the taps (renderProfile, opProfileWidget).
//   profilePageHtml(profile, { home, places, editing })  the one calm page: 6 quiet sections, one line per field
//   profileEditorHtml(field, value, places)              the inline Change editor of one field
//   readEditor(field, box, places)                       the value a Change editor holds (the traveler's taps), or null
//   profileQuestionHtml(q, picked)                       one of the ≤ 3 questions after the first plans (each with Skip)
//   rememberHtml(proposal)                               "Remember that you prefer nonstop?" Remember · Not now · Don't ask
import { PROFILE_GROUPS, fieldText, sourceText, cleanFieldValue } from '../curation/profile.js';

const pfEsc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PROFILE_COPY = {
  title: 'What Itinera knows about you',
  lede: "Used only to plan your trips. A trip's own words always win.",
  notSet: 'Not set',
  privacy: "Kept for you alone: never on a shared link or in our logs. It goes to Claude only inside a planning request, and Anthropic's commercial API terms don't use API inputs for training.",
  download: 'Download (JSON)',
  forgetAll: 'Forget everything',
  forgetAllAsk: "Forget everything Itinera knows about you? This can't be undone.",
  forgetAllYes: 'Forget everything',
  keep: 'Keep',
  forgotten: 'Done. Itinera knows nothing about you now.',
  signedOut: 'Sign in to keep a profile.',
};

/** Field 1 shows the stored home when the profile has none yet (DEMO-1 kept it before the profile existed). */
const pfEntryOf = (profile, key, home) => {
  const e = profile && profile.f && profile.f[key];
  if (e) return e;
  if (key === 'home' && home && home.city) return { v: [{ city: home.city, name: home.name || home.city }], src: 'confirmed' };
  return null;
};

/** The page. editing: the field whose Change editor is open; asking: the Forget everything question is open. */
export function profilePageHtml(profile, { home = null, places = null, editing = '', asking = false, note = '' } = {}) {
  const groups = PROFILE_GROUPS.map((g) => {
    const rows = g.fields.map((f) => {
      const e = pfEntryOf(profile, f.key, home);
      const value = e ? `<span class="pfval">${pfEsc(fieldText(f.key, e.v, places))}</span><small class="pfsrc">${pfEsc(sourceText(e))}</small>` : `<span class="pfnone">${pfEsc(PROFILE_COPY.notSet)}</span>`;
      const open = editing === f.key;
      const acts = open ? '' : `<span class="pfacts"><button type="button" class="ul pfchg" data-pfchange="${pfEsc(f.key)}" aria-label="Change ${pfEsc(f.label.toLowerCase())}">Change</button>${e ? `<button type="button" class="ul pffgt" data-pfforget="${pfEsc(f.key)}" aria-label="Forget ${pfEsc(f.label.toLowerCase())}">Forget</button>` : ''}</span>`;
      return `<div class="pfrow${open ? ' pfopen' : ''}" data-pfrow="${pfEsc(f.key)}"><dt>${pfEsc(f.label)}</dt><dd>${value}${acts}${open ? profileEditorHtml(f, e ? e.v : null, places) : ''}</dd></div>`;
    }).join('');
    return `<section class="pfgrp" aria-labelledby="pfg-${pfEsc(g.key)}"><h4 id="pfg-${pfEsc(g.key)}">${pfEsc(g.title)}</h4><dl>${rows}</dl></section>`;
  }).join('');
  const forget = asking
    ? `<div class="pfask" role="group" aria-label="${pfEsc(PROFILE_COPY.forgetAll)}"><p>${pfEsc(PROFILE_COPY.forgetAllAsk)}</p><button type="button" class="btn sm" data-pfall="yes">${pfEsc(PROFILE_COPY.forgetAllYes)}</button><button type="button" class="btn sm ghost" data-pfall="keep">${pfEsc(PROFILE_COPY.keep)}</button></div>`
    : `<button type="button" class="ul" data-pfall="ask">${pfEsc(PROFILE_COPY.forgetAll)}</button>`;
  return `<div class="static profile">
    <h2 tabindex="-1">${pfEsc(PROFILE_COPY.title)}</h2>
    <p class="lede">${pfEsc(PROFILE_COPY.lede)}</p>
    ${note ? `<p class="pfnote" role="status">${pfEsc(note)}</p>` : ''}
    <div class="pfgrid">${groups}</div>
    <div class="pffoot"><a class="ul" href="/api/prefs?download=profile" download="itinera-profile.json">${pfEsc(PROFILE_COPY.download)}</a>${forget}</div>
    <p class="small pfpriv">${pfEsc(PROFILE_COPY.privacy)}</p>
  </div>`;
}

const pfChip = (name, type, value, label, on, extra = '') => `<label class="pfopt"><input type="${type}" name="${pfEsc(name)}" value="${pfEsc(value)}"${on ? ' checked' : ''}${extra}><span>${pfEsc(label)}</span></label>`;

/** The inline editor: taps for choices, a box for words; Save and Cancel. Nothing is kept until Save. */
export function profileEditorHtml(f, v, places) {
  const n = `pf_${f.key}`;
  let body = '';
  if (f.kind === 'one') body = f.options.map((o) => pfChip(n, 'radio', o.value, o.label, v === o.value)).join('');
  else if (f.kind === 'many') body = f.options.map((o) => pfChip(n, 'checkbox', o.value, o.label, Array.isArray(v) && v.includes(o.value))).join('');
  else if (f.kind === 'order') {
    // Tap in order: each tap adds the next number; a second tap takes it out (app.js keeps the order in data-order).
    const order = Array.isArray(v) ? v : [];
    body = `<div class="pforder" data-order="${pfEsc(order.join(','))}">${f.options.map((o) => { const i = order.indexOf(o.value); return `<button type="button" class="pfrank${i >= 0 ? ' on' : ''}" data-pfrank="${pfEsc(o.value)}" aria-pressed="${i >= 0}"><span class="pfnum" aria-hidden="true">${i >= 0 ? i + 1 : ''}</span>${pfEsc(o.label)}</button>`; }).join('')}</div>`;
  } else if (f.kind === 'words') body = `<input class="pfin" type="text" name="${pfEsc(n)}" maxlength="${f.max}" value="${pfEsc(v || '')}" aria-label="${pfEsc(f.label)}" placeholder="e.g. up to an hour is fine">`;
  else if (f.kind === 'notes') body = `<textarea class="pfin" name="${pfEsc(n)}" rows="3" aria-label="${pfEsc(f.label)}" placeholder="One per line, e.g. no hostels">${pfEsc((v || []).join('\n'))}</textarea>`;
  else if (f.kind === 'home') {
    const cities = Object.entries((places && places.cities) || {}).map(([k, c]) => [k, c.name || k, c.airport || '']).sort((a, b) => a[1].localeCompare(b[1]));
    const sel = (i) => `<select class="pfin" name="${pfEsc(n)}_${i}" aria-label="${i ? `Another airport ${i}` : 'Usual airport'}"><option value="">${i ? '—' : 'Choose'}</option>${cities.map(([k, name, a]) => `<option value="${pfEsc(k)}"${v && v[i] && v[i].city === k ? ' selected' : ''}>${pfEsc(a ? `${name}, ${a}` : name)}</option>`).join('')}</select>`;
    body = `${sel(0)}${sel(1)}${sel(2)}`;
  } else if (f.kind === 'party') {
    body = `<label class="pflbl">Adults <input class="pfin pfnum1" type="number" name="${pfEsc(n)}_adults" min="1" max="9" value="${pfEsc(v ? v.adults : 2)}"></label><label class="pflbl">Children's ages <input class="pfin" type="text" name="${pfEsc(n)}_ages" value="${pfEsc(v ? v.children.join(', ') : '')}" placeholder="e.g. 7, 10"></label>`;
  } else if (f.kind === 'airlines') {
    const box = (k, label) => `<label class="pflbl">${pfEsc(label)} <input class="pfin" type="text" name="${pfEsc(n)}_${k}" value="${pfEsc(v ? v[k].join(', ') : '')}"></label>`;
    body = `${box('prefer', 'Prefer')}${box('avoid', 'Avoid')}${box('programmes', 'Loyalty programmes (names only)')}`;
  } else if (f.kind === 'access') {
    body = `${f.options.map((o) => pfChip(n, 'checkbox', o.value, o.label, Boolean(v && v.needs.includes(o.value)))).join('')}<input class="pfin" type="text" name="${pfEsc(n)}_note" maxlength="80" value="${pfEsc(v && v.note ? v.note : '')}" aria-label="A note" placeholder="Anything else we should know">`;
  }
  return `<div class="pfedit" role="group" aria-label="Change ${pfEsc(f.label.toLowerCase())}">${body}<div class="pfbtns"><button type="button" class="btn sm" data-pfsave="${pfEsc(f.key)}">Save</button><button type="button" class="btn sm ghost" data-pfcancel="1">Cancel</button></div></div>`;
}

const pfVal = (box, sel) => { const el = box.querySelector(sel); return el ? String(el.value || '') : ''; };
const pfListOf = (s) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

/** What the editor holds now (the traveler's own taps and typing), cleaned; null when it holds nothing. */
export function readEditor(f, box, places) {
  const n = `pf_${f.key}`;
  if (f.kind === 'one') { const c = box.querySelector(`input[name="${n}"]:checked`); return c ? cleanFieldValue(f.key, c.value) : null; }
  if (f.kind === 'many') return cleanFieldValue(f.key, [...box.querySelectorAll(`input[name="${n}"]:checked`)].map((c) => c.value));
  if (f.kind === 'order') { const o = box.querySelector('.pforder'); return cleanFieldValue(f.key, o ? pfListOf(o.getAttribute('data-order') || '') : []); }
  if (f.kind === 'words') return cleanFieldValue(f.key, pfVal(box, `[name="${n}"]`));
  if (f.kind === 'notes') return cleanFieldValue(f.key, pfListOf(pfVal(box, `[name="${n}"]`).replace(/,/g, '\n')));
  if (f.kind === 'home') return cleanFieldValue(f.key, [0, 1, 2].map((i) => pfVal(box, `[name="${n}_${i}"]`)).filter(Boolean).map((k) => ({ city: k, name: (places && places.cities[k] && places.cities[k].name) || k })));
  if (f.kind === 'party') return cleanFieldValue(f.key, { adults: Number(pfVal(box, `[name="${n}_adults"]`)), children: pfListOf(pfVal(box, `[name="${n}_ages"]`)).map(Number) });
  if (f.kind === 'airlines') return cleanFieldValue(f.key, { prefer: pfListOf(pfVal(box, `[name="${n}_prefer"]`)), avoid: pfListOf(pfVal(box, `[name="${n}_avoid"]`)), programmes: pfListOf(pfVal(box, `[name="${n}_programmes"]`)) });
  if (f.kind === 'access') return cleanFieldValue(f.key, { needs: [...box.querySelectorAll(`input[name="${n}"]:checked`)].map((c) => c.value), note: pfVal(box, `[name="${n}_note"]`) });
  return null;
}

/** One question after the first plans (AC1). order: tap Price, Rating… in order, then Done; confirm: Yes or Skip. */
export function profileQuestionHtml(q, picked = []) {
  if (!q) return '';
  if (q.kind === 'order') {
    const chips = q.options.map((o) => { const i = picked.indexOf(o.value); return `<button type="button" class="btn sm ghost pfrank${i >= 0 ? ' on' : ''}" data-pqrank="${pfEsc(o.value)}" aria-pressed="${i >= 0}"><span class="pfnum" aria-hidden="true">${i >= 0 ? i + 1 : ''}</span>${pfEsc(o.label)}</button>`; }).join('');
    return `<div class="pfq" role="group" aria-label="What matters most, in order">${chips}<span class="pfqend"><button type="button" class="btn sm" data-pqdone="1"${picked.length ? '' : ' disabled'}>Done</button><button type="button" class="ul" data-pqskip="1">Skip</button></span></div>`;
  }
  return `<div class="pfq" role="group" aria-label="Your answer"><button type="button" class="btn sm" data-pqyes="1">${pfEsc(q.yes || 'Yes')}</button><button type="button" class="ul" data-pqskip="1">Skip</button></div>`;
}

/** The one "Remember …?" a trip may get (AC3): saved only on Remember (or their typed yes). */
export function rememberHtml() {
  return '<div class="pfq" role="group" aria-label="Remember this?"><button type="button" class="btn sm" data-pfrem="yes">Remember</button><button type="button" class="btn sm ghost" data-pfrem="later">Not now</button><button type="button" class="ul" data-pfrem="never">Don\'t ask</button></div>';
}
