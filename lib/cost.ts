// Cost guard: the one place that says yes or no to anything that costs money.
//
// Every paid call goes through here first:
//   - kill switch        ITINERA_SEARCH_ENABLED !== "true" → no paid call at all
//   - search cap         searches per UTC day (also protects Cloud Run time)
//   - provider caps      calls per provider per UTC day
//   - Anthropic caps     USD per day and per month, from real token usage
//
// Spend is kept in micro-dollars (integers) so counters never drift. For an
// LLM call we *reserve* its worst case (input estimate + max_tokens of
// output) before calling, then settle to the real cost from `usage`. Two
// calls at once therefore can't both squeeze under the cap.

import type { Settings } from './settings.ts';
import type { Store } from './store/types.ts';

export type Provider = 'travelpayouts' | 'ignav' | 'liteapi';
// run_stopped (SPEED-1): the run this call was for is already over (a part failed, or the time limit); never a cap.
export type Decision = { ok: boolean; reason?: 'kill_switch' | 'daily_search_cap' | 'provider_cap' | 'llm_day_cap' | 'llm_month_cap' | 'run_stopped' };

const MICRO = 1_000_000;

export function dayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}
export function monthKey(now: Date): string {
  return now.toISOString().slice(0, 7);
}

/** USD for one LLM call from its token usage (thinking tokens are billed as output). */
export function llmUsd(usage: { input_tokens: number; output_tokens: number }, s: Settings): number {
  return (usage.input_tokens * s.llm.usdPerMTokIn + usage.output_tokens * s.llm.usdPerMTokOut) / MICRO;
}

/** USD for one LLM call that uses the prompt cache: cache writes at 1.25×, cache reads at 0.1× the input price (5-minute cache). */
export function llmUsdCached(usage: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number }, s: Settings): number {
  const inTok = (usage.input_tokens || 0) + 1.25 * (usage.cache_creation_input_tokens || 0) + 0.1 * (usage.cache_read_input_tokens || 0);
  return llmUsd({ input_tokens: inTok, output_tokens: usage.output_tokens || 0 }, s);
}

/** The most one LLM call can cost: the estimated prompt plus the full max_tokens of output. */
export function llmWorstCaseUsd(estimatedInputTokens: number, s: Settings): number {
  return llmUsd({ input_tokens: estimatedInputTokens, output_tokens: s.llm.maxTokens }, s);
}

/**
 * B2 (#127): cost alarms. When spend crosses 50% and 80% of a global cap, one log line per threshold per period:
 *   [cost-alarm] anthropic_month 80% ($40.12 of $50) period=2026-12
 * Names: searches_day, anthropic_day, anthropic_month, <provider>_calls_day. "Once" holds across instances: the first
 * instance to see a threshold claims `alarm_<name>_<pct>_<period>` in the store (a hard 0→1 counter); each instance
 * also remembers what it has seen, so after that it costs no store call. A log-based alert can match `[cost-alarm]`.
 * An alarm never blocks or fails the call it watches.
 */
export const ALARM_AT = [50, 80] as const;
const alarmSeen = new Set<string>();
export function resetAlarmsForTests() { alarmSeen.clear(); }
const usdText = (x: number) => (Number.isInteger(x) ? `$${x}` : `$${x.toFixed(2)}`);

export class Budget {
  settings: Settings;
  store: Store;
  clock: () => Date;
  constructor(settings: Settings, store: Store, clock: () => Date = () => new Date()) {
    this.settings = settings;
    this.store = store;
    this.clock = clock;
  }

  /** Paid calls are possible at all (kill switch). */
  get paidEnabled(): boolean {
    return this.settings.searchEnabled;
  }

  /**
   * Count one search against the daily cap. Every search counts, even on
   * sample data, because each one also uses Cloud Run time.
   */
  async startSearch(): Promise<Decision> {
    const day = dayKey(this.clock());
    const r = await this.store.incrementIfBelow(`searches_${day}`, 1, this.settings.limits.searchesPerDay);
    if (r.ok) await this.alarm('searches_day', r.value, this.settings.limits.searchesPerDay, day, String);
    return r.ok ? { ok: true } : { ok: false, reason: 'daily_search_cap' };
  }

  /** May we make one call to this provider now? Counts the call if yes. */
  async allowCall(provider: Provider): Promise<Decision> {
    if (!this.paidEnabled) return { ok: false, reason: 'kill_switch' };
    const cap = this.settings.limits.callsPerDay[provider];
    const day = dayKey(this.clock());
    const r = await this.store.incrementIfBelow(`calls_${provider}_${day}`, 1, cap);
    if (r.ok) await this.alarm(`${provider}_calls_day`, r.value, cap, day, String);
    return r.ok ? { ok: true } : { ok: false, reason: 'provider_cap' };
  }

  /** B2: log `[cost-alarm]` once per threshold per period when `used` has reached it (see ALARM_AT). Never throws. */
  async alarm(name: string, used: number, cap: number, period: string, text: (n: number) => string): Promise<void> {
    if (!(cap > 0) || !Number.isFinite(used)) return;
    for (const pct of ALARM_AT) {
      if (used < (cap * pct) / 100) continue;
      const key = `alarm_${name}_${pct}_${period}`;
      if (alarmSeen.has(key)) continue;
      alarmSeen.add(key);
      try {
        const first = await this.store.incrementIfBelow(key, 1, 1);
        if (!first.ok) continue; // another instance said it already
      } catch { /* the store is down: say it anyway, a repeat beats a miss */ }
      console.warn(`[cost-alarm] ${name} ${pct}% (${text(used)} of ${text(cap)}) period=${period}`);
    }
  }

  /** Calls left today for a provider (read only; Loop 7 checks a 2-city search fits before its first call). */
  async callsLeft(provider: Provider): Promise<number> {
    if (!this.paidEnabled) return 0;
    const used = await this.store.getCounter(`calls_${provider}_${dayKey(this.clock())}`);
    return Math.max(0, this.settings.limits.callsPerDay[provider] - used);
  }

  /** Reserve the worst-case cost of one LLM call. Returns the reservation (micro-USD) or a refusal. */
  async reserveLlm(worstUsd: number): Promise<Decision & { reserved?: number }> {
    if (!this.paidEnabled) return { ok: false, reason: 'kill_switch' };
    const micro = Math.ceil(worstUsd * MICRO);
    const now = this.clock();
    const day = `llm_microusd_${dayKey(now)}`;
    const month = `llm_microusd_${monthKey(now)}`;
    const d = await this.store.incrementIfBelow(day, micro, Math.floor(this.settings.limits.llmUsdPerDay * MICRO));
    if (!d.ok) return { ok: false, reason: 'llm_day_cap' };
    const m = await this.store.incrementIfBelow(month, micro, Math.floor(this.settings.limits.llmUsdPerMonth * MICRO));
    if (!m.ok) {
      await this.store.increment(day, -micro); // give the day reservation back
      return { ok: false, reason: 'llm_month_cap' };
    }
    return { ok: true, reserved: micro };
  }

  /** After the call: replace the reservation with what it really cost (0 if it failed before billing). */
  async settleLlm(reservedMicro: number, actualUsd: number): Promise<void> {
    const delta = Math.ceil(actualUsd * MICRO) - reservedMicro;
    const now = this.clock();
    const day = `llm_microusd_${dayKey(now)}`;
    const month = `llm_microusd_${monthKey(now)}`;
    // B2: the alarms read spend after settling (a reservation is a worst case, not spend).
    const dayUsd = delta === 0 ? await this.store.getCounter(day) : await this.store.increment(day, delta);
    const monthUsd = delta === 0 ? await this.store.getCounter(month) : await this.store.increment(month, delta);
    const usd = (m: number) => usdText(m / MICRO);
    await this.alarm('anthropic_day', dayUsd, Math.floor(this.settings.limits.llmUsdPerDay * MICRO), dayKey(now), usd);
    await this.alarm('anthropic_month', monthUsd, Math.floor(this.settings.limits.llmUsdPerMonth * MICRO), monthKey(now), usd);
  }

  /** Spend so far, for /api/health and the build notes' runbook. */
  async usage() {
    const now = this.clock();
    const g = (k: string) => this.store.getCounter(k);
    return {
      searches_today: await g(`searches_${dayKey(now)}`),
      llm_usd_today: (await g(`llm_microusd_${dayKey(now)}`)) / MICRO,
      llm_usd_month: (await g(`llm_microusd_${monthKey(now)}`)) / MICRO,
      calls_today: {
        travelpayouts: await g(`calls_travelpayouts_${dayKey(now)}`),
        ignav: await g(`calls_ignav_${dayKey(now)}`),
        liteapi: await g(`calls_liteapi_${dayKey(now)}`),
      },
    };
  }
}
