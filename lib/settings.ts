// Settings: every switch and limit the server reads, in one place.
//
// Secrets (API keys) come from environment variables. On Cloud Run they are
// mounted from Secret Manager with `--set-secrets` (see deploy/deploy.sh), so
// the code never sees Secret Manager directly and never logs a key.
//
// Cost rule (decision #35): paid calls are OFF unless ITINERA_SEARCH_ENABLED
// is exactly "true". With it off, or with a key missing, the app still works
// on sample data and says so.

export type Settings = {
  /** Kill switch: false = no paid call of any kind (LLM or travel provider). */
  searchEnabled: boolean;
  keys: {
    anthropic: string | null;
    travelpayouts: string | null;
    ignav: string | null;
    liteapi: string | null;
  };
  limits: {
    /** Searches per UTC day, all users together. */
    searchesPerDay: number;
    /** Anthropic spend caps in USD, enforced in code from response token usage. */
    llmUsdPerDay: number;
    llmUsdPerMonth: number;
    /** Provider calls per UTC day. */
    callsPerDay: { travelpayouts: number; ignav: number; liteapi: number };
    /** Distinct stay windows (landing dates) searched per run; each costs LiteAPI calls. */
    stayWindowsPerSearch: number;
    /** Hotels sent in one LiteAPI rates call. */
    hotelsPerRatesCall: number;
    /**
     * Kamal #72: hotels near the anchor asked for per stay window (one content call),
     * priced in batches of hotelsPerRatesCall (200 / 50 = 4 rates calls).
     */
    hotelsPerSearch: number;
    /** Live rev 00083: a 2-city trip searches up to 4 windows one at a time; 100 hotels each keeps it inside the time limit. */
    hotelsPerSearchMulti: number;
    /** Roadmap #1: minutes a finished live search is reused for the same brief (0 = off). */
    resultCacheMin: number;
    /** Roadmap #14 (lib/part-cache.ts): how long one flight or hotel call's answer is reused by an edited trip; 0 turns it off. */
    partCacheMin: number;
    /**
     * SPEED-1: hotel searches (stay windows) a 2-city run keeps in flight at once (1 = one at a time, as
     * before). 2 = what a 1-city search has always done (its windows side by side); three at once made the
     * LiteAPI sandbox fail (live, 2026-11-20). Each window's own calls stay one after another.
     */
    staysConcurrency: number;
    /**
     * Compare plans (decision #97): version searches per UTC day, all users together (ITINERA_VERSIONS_PER_DAY).
     * Inside searchesPerDay, so versions can never use up the first searches. ≤ 4 versions a trip, ≤ 2 at once (lib/versions.ts).
     */
    versionsPerDay: number;
    /** B5 fare truth: Ignav booking-links checks of the top flights' fares per search (0 = off). */
    fareChecks: number;
    /**
     * B2 (public release, #127): each signed-in person's own daily caps (UTC day), on top of every global cap above.
     * Owners (lib/user-caps.ts) have none; guests have their own, smaller set (GUEST_LIMITS). Env: ITINERA_USER_*_PER_DAY.
     */
    perUser: { ask: number; searches: number; versions: number; discover: number; cabin: number };
  };
  timeouts: { providerMs: number; flightMs: number; llmMs: number; runMs: number };
  llm: { model: string; usdPerMTokIn: number; usdPerMTokOut: number; maxTokens: number };
  store: 'memory' | 'firestore';
  gcpProject: string | null;
  flightSearchSource: 'travelpayouts' | 'ignav';
  /**
   * TEST ONLY: keep LiteAPI stays that have no booking link (no white-label
   * site yet). Their rows say "No booking link (test mode)". Off unless exactly "true".
   */
  allowUnlinkedStays: boolean;
  /** Decision #59: one Haiku call per search composes the page (docs/specs/ai-pages.md). Off unless exactly "true". */
  aiLayout: boolean;
  multiCity: boolean; // Loop 7 (R49): 2-city trips; off until the Loop 8 UI ships
  /**
   * SPEED-1: a 2-city search runs its independent parts side by side (the flight legs at once, each city's
   * hotels as soon as its dates are known). On unless exactly "false" (then one part at a time, as before).
   * Same calls either way; only the order changes.
   */
  parallelSearch: boolean;
  /**
   * Trip model P1 (decision 122, docs/specs/trip-model.md): the server also works out the trip as segments
   * (src/trip/model.js) and logs its shape, and a reopened trip carries it. Nothing searched or shown reads it.
   * Off unless exactly "true".
   */
  /**
   * L7-T2: the token for POST /api/runs/:id/rating (a secret, like the keys).
   * Unset → rating is off. Never printed or logged.
   */
  adminToken: string | null;
  /**
   * Roadmap #7 (PL decision): the page may rate a run without the admin token.
   * Only while the service is private behind Cloud Run sign-in; must be off
   * before gate #2. Off unless exactly "true".
   */
  ratingOpen: boolean;
};

type Env = Record<string, string | undefined>;

function num(env: Env, name: string, fallback: number): number {
  const v = env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  // A bad value must not lift a limit: fall back to the safe default.
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function key(env: Env, name: string): string | null {
  const v = (env[name] || '').trim();
  return v && !v.startsWith('PLACEHOLDER') ? v : null;
}

export function readSettings(env: Env = process.env): Settings {
  const onCloudRun = Boolean(env.K_SERVICE);
  return {
    searchEnabled: env.ITINERA_SEARCH_ENABLED === 'true',
    keys: {
      anthropic: key(env, 'ANTHROPIC_API_KEY'),
      travelpayouts: key(env, 'TRAVELPAYOUTS_TOKEN'),
      ignav: key(env, 'IGNAV_API_KEY'),
      liteapi: key(env, 'LITEAPI_KEY'),
    },
    limits: {
      searchesPerDay: num(env, 'ITINERA_SEARCHES_PER_DAY', 100),
      llmUsdPerDay: num(env, 'ITINERA_LLM_USD_PER_DAY', 2),
      llmUsdPerMonth: num(env, 'ITINERA_LLM_USD_PER_MONTH', 50),
      callsPerDay: {
        travelpayouts: num(env, 'ITINERA_TRAVELPAYOUTS_CALLS_PER_DAY', 300),
        ignav: num(env, 'ITINERA_IGNAV_CALLS_PER_DAY', 200),
        liteapi: num(env, 'ITINERA_LITEAPI_CALLS_PER_DAY', 1200), // Kamal 2026-11-21 (#76): 1,200 (~100 searches with the 200-hotel pool); LiteAPI has no per-call fee
      },
      stayWindowsPerSearch: num(env, 'ITINERA_STAY_WINDOWS_PER_SEARCH', 2),
      hotelsPerRatesCall: num(env, 'ITINERA_HOTELS_PER_RATES_CALL', 50),
      hotelsPerSearch: num(env, 'ITINERA_HOTELS_PER_SEARCH', 200),
      hotelsPerSearchMulti: num(env, 'ITINERA_HOTELS_PER_SEARCH_MULTI', 100),
      resultCacheMin: num(env, 'ITINERA_RESULT_CACHE_MIN', 180),
      partCacheMin: num(env, 'ITINERA_PART_CACHE_MIN', num(env, 'ITINERA_RESULT_CACHE_MIN', 180)), // the same window as a repeated search
      staysConcurrency: Math.max(1, Math.floor(num(env, 'ITINERA_STAYS_CONCURRENCY', 2))),
      versionsPerDay: num(env, 'ITINERA_VERSIONS_PER_DAY', 30),
      // B5 fare truth (#127, about $0.01 a search): Ignav booking-links checks of the fares the page leads with, per search.
      fareChecks: Math.max(0, Math.floor(num(env, 'ITINERA_FARE_CHECKS', 3))),
      perUser: {
        ask: num(env, 'ITINERA_USER_ASK_PER_DAY', 40),
        searches: num(env, 'ITINERA_USER_SEARCHES_PER_DAY', 3),
        versions: num(env, 'ITINERA_USER_VERSIONS_PER_DAY', 1),
        discover: num(env, 'ITINERA_USER_DISCOVER_PER_DAY', 5),
        cabin: num(env, 'ITINERA_USER_CABIN_PER_DAY', 2),
      },
    },
    timeouts: {
      providerMs: num(env, 'ITINERA_PROVIDER_TIMEOUT_MS', 15000),
      // FLIGHT-RELY (logs 2026-12-05..08): a fresh Ignav search answers in just over 15 s (the retry right after a
      // 15 s timeout came back in ~1 s, often with fewer fares), a repeat in under 1 s. Ignav's search calls get 25 s;
      // the one retry after a timeout gets up to 15 s more (lib/providers/ignav.ts). An explicit
      // ITINERA_PROVIDER_TIMEOUT_MS still sets both, so one knob shortens every provider call.
      flightMs: num(env, 'ITINERA_FLIGHT_TIMEOUT_MS', env.ITINERA_PROVIDER_TIMEOUT_MS ? num(env, 'ITINERA_PROVIDER_TIMEOUT_MS', 15000) : 25000),
      llmMs: num(env, 'ITINERA_LLM_TIMEOUT_MS', 20000),
      // Kamal, round 5: 90 s cut off slow 2-city runs (LiteAPI rates timing out, then retried). 4 minutes; the
      // limit only lets calls already made finish: no provider is polled, so a longer run adds no paid call.
      runMs: num(env, 'ITINERA_RUN_TIMEOUT_MS', 240000),
    },
    llm: {
      // Claude Haiku 5.5: $0.10 in / $0.50 out per million tokens (prompts ≤ 100K tokens).
      model: env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
      usdPerMTokIn: num(env, 'ANTHROPIC_USD_PER_MTOK_IN', 0.10),
      usdPerMTokOut: num(env, 'ANTHROPIC_USD_PER_MTOK_OUT', 0.50),
      maxTokens: num(env, 'ANTHROPIC_MAX_TOKENS', 4000), // live: 2000 cut off a 2-city reading after phase 2 grew the template
    },
    store: env.ITINERA_STORE === 'firestore' || env.FIRESTORE_EMULATOR_HOST || onCloudRun ? 'firestore' : 'memory',
    gcpProject: env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || null,
    flightSearchSource: env.ITINERA_FLIGHT_SOURCE === 'ignav' ? 'ignav' : 'travelpayouts',
    allowUnlinkedStays: env.ITINERA_ALLOW_UNLINKED_STAYS === 'true',
    aiLayout: env.ITINERA_AI_LAYOUT === 'true',
    multiCity: env.ITINERA_MULTI_CITY === 'true',
    parallelSearch: env.ITINERA_PARALLEL_SEARCH !== 'false',
    adminToken: key(env, 'ITINERA_ADMIN_TOKEN'),
    ratingOpen: env.ITINERA_RATING_OPEN === 'true',
  };
}

/** What /api/health may show: which parts are live, never the keys themselves. */
export function publicStatus(s: Settings) {
  const live = (k: string | null) => Boolean(s.searchEnabled && k);
  return {
    paid_calls_enabled: s.searchEnabled,
    intake: live(s.keys.anthropic) ? `Claude (${s.llm.model})` : 'keyword parser',
    flights: s.flightSearchSource === 'ignav'
      ? (live(s.keys.ignav) ? 'Ignav (live)' : 'sample data')
      : (live(s.keys.travelpayouts) ? 'Travelpayouts (cached)' : 'sample data'),
    live_check: live(s.keys.ignav) && s.flightSearchSource === 'travelpayouts' ? 'Ignav' : 'off',
    stays: live(s.keys.liteapi) ? 'LiteAPI' : 'sample data',
    store: s.store,
    unlinked_stays_test_mode: s.allowUnlinkedStays,
    rating_open: s.ratingOpen, // roadmap #7: turn off before gate #2
    limits: s.limits,
  };
}
