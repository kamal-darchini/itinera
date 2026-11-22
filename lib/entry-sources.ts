// Entry rules for any country (north-star #9, after any city #88). "Before you go" links each
// destination country abroad to an official page on visa and entry rules. Five countries have
// a hand-checked page (ENTRY_SOURCES in src/curation/handoff.js). For any other country Claude
// Haiku names the government page once, and code checks it:
//
//   - template           a JSON schema with field descriptions (decision #58): the country's name,
//                        the page's address and who runs it. No rules: we never state visa facts.
//   - checked in code    https only, no port or login; the host is under that country's government
//                        domain (.gov.tr, .gov.uk, .gc.ca, .gouv.fr, .go.jp, .gob.mx, .gov for the
//                        U.S., .europa.eu for EU/Schengen) or on a short list of well-known official
//                        hosts, each tied to its country. Anything else → no link, a neutral line.
//   - cost guard         reserve the worst case, settle the real usage; the $ caps and the kill
//                        switch refuse with 0 calls (the same Budget as every Claude call).
//   - kept               with the learned cities (run_results/places_learned, lib/places-learned.ts),
//                        so each country costs one call, ever. A refused page is kept too.
//
// learned source = { name, url, by, ai: true } | { name, none: true }

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError, fetchJson } from './http.ts';
import { ANTHROPIC_URL, ANTHROPIC_VERSION } from './intake/haiku.ts';

export const ENTRY_MAX_TOKENS = 300;
export const ENTRY_TIMEOUT_MS = 12_000;

export type EntrySource = { name: string; url: string; by: string; ai: true } | { name: string; none: true };
export type EntryDeps = { settings: Settings; budget: Budget; fetch: FetchLike };

export function entrySchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['found', 'name', 'url', 'publisher'],
    properties: {
      found: { type: 'boolean', description: 'true only when you know the exact address of an official page, run by this country\'s own government, where visitors read the visa and entry rules (the foreign ministry\'s visa page, the immigration authority or the official e-visa portal). false if unsure.' },
      name: { type: 'string', description: 'The country\'s usual English name, e.g. "Türkiye", "the United Kingdom".' },
      url: { type: 'string', description: 'The full https address of that page, the English version when there is one. Never a travel agency, a visa service company, an embassy of another country, a news site or a wiki. "" when found is false.' },
      publisher: { type: 'string', description: 'Who runs the page, in a few words, e.g. "Türkiye’s Ministry of Foreign Affairs". "" when found is false.' },
    },
  };
}

export function entrySystemPrompt(): string {
  return [
    'You name the official government web page where visitors to one country read its visa and entry rules, for a trip planner\'s checklist.',
    '- Only that country\'s own government (or the EU for the Schengen area). The page is shown as a link; you never state or summarise any rule.',
    '- If you are not sure of the exact address, set found = false and leave url and publisher empty.',
  ].join('\n');
}

export function buildEntryRequest(cc: string, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: ENTRY_MAX_TOKENS,
    system: [{ type: 'text', text: entrySystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `Country: ${cc} (ISO 3166-1 alpha-2)` }],
    // READ-1: no thinking. With Haiku 5.5's default thinking the 300-token cap was used up before the reply
    // (7 of 8 countries came back cut off, so each kept a neutral line); without it ~75 tokens, 7 of 8 found.
    thinking: { type: 'disabled' },
    output_config: { format: { type: 'json_schema', schema: entrySchema() } },
  };
}

// ---- The code check on the page --------------------------------------------------------
/** Second-level labels that only a government can register under a country's domain. */
const GOV_LABELS = new Set(['gov', 'gouv', 'gob', 'go', 'govt', 'gub', 'gv', 'gc', 'admin', 'gouvernement']);
/** The EU and the Schengen area: europa.eu pages (e.g. ETIAS, the Schengen visa) count for them. */
const EU_SCHENGEN = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'CH']);
/** Well-known official hosts outside a government domain pattern, each tied to its country. */
export const OFFICIAL_HOSTS: Record<string, string> = {
  'auswaertiges-amt.de': 'DE', 'bundesregierung.de': 'DE', 'canada.ca': 'CA', 'esteri.it': 'IT', 'mfa.gr': 'GR',
  'um.dk': 'DK', 'nyidanmark.dk': 'DK', 'government.se': 'SE', 'migrationsverket.se': 'SE', 'swedenabroad.se': 'SE',
  'regjeringen.no': 'NO', 'udi.no': 'NO', 'um.fi': 'FI', 'migri.fi': 'FI', 'mzv.cz': 'CZ', 'mzv.sk': 'SK',
  'netherlandsworldwide.nl': 'NL', 'government.nl': 'NL', 'ind.nl': 'NL', 'belgium.be': 'BE', 'diplomatie.be': 'BE',
  'dfa.ie': 'IE', 'irishimmigration.ie': 'IE', 'mfa.is': 'IS', 'utl.is': 'IS', 'kormany.hu': 'HU', 'mae.ro': 'RO',
  'mfa.bg': 'BG', 'vm.ee': 'EE', 'urm.lt': 'LT', 'mvep.hr': 'HR', 'u.ae': 'AE', 'consulat.ma': 'MA', 'diplomatie.ma': 'MA',
};
/** The country-code top-level domain (the U.K. uses .uk). */
const ccTld = (cc: string) => (cc === 'GB' ? 'uk' : cc.toLowerCase());

/** Is this host run by the government of `cc`? Code only; never asks the model. */
export function officialHost(host: string, cc: string): boolean {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) || /^\d+(\.\d+)+$/.test(h)) return false;
  const labels = h.split('.');
  const last = labels[labels.length - 1];
  if (cc === 'US' && last === 'gov') return true;
  if (last === ccTld(cc) && GOV_LABELS.has(labels[labels.length - 2])) return true;
  if (EU_SCHENGEN.has(cc) && (h === 'europa.eu' || h.endsWith('.europa.eu'))) return true;
  return Object.entries(OFFICIAL_HOSTS).some(([suffix, owner]) => owner === cc && (h === suffix || h.endsWith(`.${suffix}`)));
}

/** A checked https URL on an official host of `cc`, or null. */
export function officialUrl(raw: unknown, cc: string): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  return officialHost(u.hostname, cc) ? u.toString() : null;
}

/** The country's English name from the browser/Node data (no call), or null. */
export function regionName(cc: string): string | null {
  try {
    const n = new Intl.DisplayNames(['en'], { type: 'region' }).of(cc);
    return n && n !== cc ? n : null;
  } catch { return null; }
}

const cleanName = (x: unknown) => (typeof x === 'string' && x.trim() && x.length <= 60 && !/[<>{}\d]/.test(x) ? x.trim() : null);

/**
 * The model's reply → a source to keep, or { error } when it can't be read at all.
 * A page that fails the checks becomes { name, none: true }: kept, so it isn't asked again.
 */
export function checkEntry(raw: any, cc: string): { source: EntrySource; reason?: string } | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'invalid_output' };
  const name = cleanName(raw.name) || regionName(cc) || cc;
  if (raw.found !== true) return { source: { name, none: true }, reason: 'not_found' };
  const url = officialUrl(raw.url, cc);
  if (!url) return { source: { name, none: true }, reason: 'not_government' };
  const by = typeof raw.publisher === 'string' && raw.publisher.trim() && raw.publisher.length <= 80 && !/[<>{}\d]/.test(raw.publisher)
    ? raw.publisher.trim() : `${name}’s government`;
  return { source: { name, url, by, ai: true } };
}

/**
 * One Claude call for one country. → { ok, source, usd } | { ok: false, reason, usd } (not kept:
 * caps, kill switch, network; the next request may try again). Never throws.
 */
export async function lookupEntry(cc: string, deps: EntryDeps): Promise<{ ok: true; source: EntrySource; usd: number; reason?: string } | { ok: false; reason: string; usd: number }> {
  const s = deps.settings;
  if (!/^[A-Z]{2}$/.test(cc)) return { ok: false, reason: 'bad_country', usd: 0 };
  if (!s.searchEnabled || !s.keys.anthropic) return { ok: false, reason: 'off', usd: 0 };
  const req = buildEntryRequest(cc, s);
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  const worst = llmUsd({ input_tokens: estIn, output_tokens: ENTRY_MAX_TOKENS }, s);
  const res = await deps.budget.reserveLlm(worst);
  if (!res.ok) return { ok: false, reason: res.reason || 'llm_cap', usd: 0 };
  const started = Date.now();
  let body: any;
  try {
    body = await fetchJson(deps.fetch, ANTHROPIC_URL, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, ENTRY_TIMEOUT_MS);
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0); // a failed request isn't billed
    if (e instanceof HttpError) console.warn(`[entry] Anthropic HTTP ${e.status}`);
    const reason = e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
    console.log(llmLogLine('entry', cc, Date.now() - started, undefined, 0, reason));
    return { ok: false, reason, usd: 0 };
  }
  const usd = body.usage ? llmUsdCached(body.usage, s) : worst;
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  let raw: any = null;
  if (body.stop_reason !== 'max_tokens' && text) { try { raw = JSON.parse(text.text); } catch { raw = null; } }
  const checked = checkEntry(raw, cc);
  // One timing line per lookup (READ-1): ms, tokens, usd, ok (a page found), neutral, or why not.
  console.log(llmLogLine('entry', cc, Date.now() - started, tokensOf(body.usage), usd, 'error' in checked ? checked.error : (checked.source as any).none ? 'neutral' : 'ok'));
  // An unreadable reply was paid for: keep a neutral line so the country isn't asked again.
  if ('error' in checked) return { ok: true, source: { name: regionName(cc) || cc, none: true }, usd, reason: checked.error };
  return { ok: true, ...checked, usd };
}
