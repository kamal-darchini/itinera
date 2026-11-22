# Itinera workplan

_Owner: PL. Last updated 2026-11-22 (approved backlog 3, calm motion and no jumps, on `next`; main is rev 00171; the AI one-page version is main, #92)._

## Assumptions to confirm with Kamal
- **Backlog 3, the AI layout's own plans (2026-11-22):** on the one page the late AI layout no longer swaps in its own choice of the 2 alternative plans (it lands ~13 s in, when the traveler is already picking from the plans on screen; taking it would change cards and labels under them). Its words, order and emphasis still apply where a part is drawn next, and the server keeps the plans that were shown, so a reopened trip matches. Item 6 (the AI owns the page) is the place to let the AI choose before the plans are drawn.
- **Backlog 3, timing:** 220 ms for a part rising, folding or gliding (the brief's 150–250 ms), rows settle in 180 ms, the next step waits 60 ms; a calm scroll is 220–340 ms and a long way lands all but half a window at once (no long flight over content). The chat docking as a search starts is one 220 ms fade of the page rather than a sideways glide, because a glide would still count as a jump (layout shift) when no tap started it.
- **Round 6 "search rounds" (2026-11-22):** read as the round marks of the search progress (the spinning ring, the checks, the empty rings); nothing in the UI is literally called "rounds". All three states take the theme; the chat's emoji avatars were already themed.
- **Round 6 pictures:** original inline-SVG illustrations (no photos or stock: licences and the no-downloads rule). In light mode the part text can cross must stay high-key pastel (luminance ≥ .785, or ash text drops under 4.5:1), so the strong colours live only in the start page's side margins; once the chat docks the page column is full of text and only the pastel base stays (at 60% behind the plans).
- **Round 6 cabin:** Ignav search results name one cabin per itinerary (the one asked) and no fare brand, so live cards say "Economy" (or the asked cabin). A fare brand shows only when the source names it: today only a re-checked flight (Ignav booking-links: "Basic Economy" when the links at that exact price agree).
- **Round 6 look switch:** emoji + name as the PL suggested (the audit's no-emoji-as-icon rule is relaxed here on purpose: the emoji is the theme's mark beside its name); start page only; the first-visit picker in the chat stays and gets its answer if the switch is used.
- **Live observation (not round 6):** SEA→LIS Feb 20–27, 2 adults, $4k, walkable found no plan: 25 of 29 Ignav itineraries had mixed carriers (F3). The one page says "The table shows what would find plans" but draws no table (polish finding #12): worth a look.
- **NS-9 entry rules (2026-11-21):** for a country outside the 5 hand-checked ones, the link is the page Claude names, kept only if code finds it on that country's government domain (or `europa.eu` for EU/Schengen, or a 34-host allowlist such as auswaertiges-amt.de, canada.ca, esteri.it). A refused or unknown page is kept as a neutral line ("Check your country's travel advice for X"), so it is never asked again; to retry a country, remove its key from `entry_sources` in run_results/places_learned.
- **NS-9 lookup time:** a city in a new country now costs one more Haiku call (≈ $0.0005, once per country, ever) inside the reading, so that first reading takes a second or two longer.
- **NS-9 older cities:** Istanbul and other cities learned before #9 get their page on demand (GET /api/entry/<CC>, once) the first time a Plan page shows them; until it returns, the line is neutral.
- **NS-6 stream drop (2026-11-21):** the ~50 s drop couldn't be reproduced without a paid search. The most likely cause is the local `gcloud run services proxy` cutting a stream that was idle for a long stretch: a 2-city run can go 30 s or more between two events. Since #90 the URL is public and the proxy isn't needed, so the drop may not come back. Keep-alive plus resume covers both cases.
- **NS-6 CPU after a drop:** Cloud Run bills by request, so if the connection really closes at Cloud Run, the instance's CPU may be throttled until the next request and the run can finish late. The page waits up to 300 s (round 5; was 150 s), then says "open it from Your trips in a minute". Always-on CPU (`--no-cpu-throttling`) would remove this, but it adds cost: Kamal's call, not done.
- **NS-6 timings (round 5):** ping 10 s, the page treats 30 s of silence as a drop, polls every 2 s, gives up after 300 s (the run stops at 240 s, the route at 270 s, Cloud Run at 300 s). Polling reads Firestore only (at most 150 reads per resume, free tier).
- **NS-6 while resuming:** the progress line keeps its last state (no new "reconnecting" copy). Calm progress in the chat is the other half of north-star #6, still to do.
- **Round 5 scenes (2026-11-22):** "roughly double" can't be literal in light mode: the accent at 14% puts ash text at 4.3–4.4:1 where it crosses the scene. The scene and the page wash are pastels of the theme's hue picked so every text stays ≥ 4.5:1 (tested); they read about 2× as strong in light (OKLab distance from the plain paper), 2.5–2.8× in dark. Classic keeps its paper; only its dot grid got larger.
- **Round 5 "Choose bar":** read as the full-width "Choose …" button at the bottom of each hotel card (that is where a long name spilled out, both sides) and, to be safe, the pinned pick bar too. Both now end the name in "…" with the full name as tooltip and label.
- **Round 5 "stopped twice":** the logs show one 90 s stop in Kamal's rev-00156 test (run 494639af, 23:14 UTC, 90.3 s; LiteAPI rates timed out and were retried) and the same 90.2 s stop twice earlier the same day (07:03 and 07:05 UTC, revs 00082/00083, "LiteAPI timed out twice (rates)"); his later 2-city runs took 77–83 s. Neither the 120 s request timeout nor the page's 150 s give-up was reached.

## Status (pick up here)

- **2026-11-22: rev 00173 is on the MAIN URL (100%)**: calm motion, no jumps (approved item 3; CLS 0 on a reopened trip, ≤ 0.02 everywhere), the chat usable as soon as plans land, a late AI layout never moves the page; includes item 4. Rollback: `--to-revisions itinera-00171-yiw=100`. Seen in 3 live checks: the AI layout call times out at 15 s (default layout shows), to look into before item 6.
- **2026-11-22: calm motion, no jumps (approved backlog 3), on `next` rev 00173 (itinera-00173-wox) (image `fbb294c`), no traffic; main traffic unchanged (00171); `classic` untouched. Branch `calm-motion` (origin/main with item 4 merged in), fast-forwarded into main.**
  - One motion module (`src/ui/motion.js`): 220 ms, ease-out, transform + opacity only, our own calm scroll (a long way lands all but half a window at once; the traveler's wheel stops it), the reader's place held by key; reduced motion = same end state at once. A finished step settles into its row and the next rises in; a row unfolds in place; one calm scroll under the strip; in-place redraws replay nothing (the step used to flash on every pick); the plans land holding the card being read; plan, Back, Home and chat moves (go_to, act, show) move the same way; the chat docking re-forms the page in one fade; a hashchange for an address just drawn isn't drawn twice.
  - No jumps (CLS, polish-shots): a saved trip opening 0.077 → 0 (1280), 0.025 → 0 (1520) (the footer now waits below the fold past the start page; a trip link and a first visit reserve it before the script); the first search with no question 0.15 → 0; the first dates question 0.037 → 0.010; first-visit picker 0.028 → 0.005; phones' dates question 0.32 → 0.019. Audit 1280/1520 × light/dark × 5 themes: 200 shots, contrast 0, sideways scroll 0, all within the new budget (0.02 per state).
  - Fix a: the run is done and its result kept as soon as the plans are sent (lib/orchestrator.ts); the AI layout keeps it again when it lands. Live: a chat move 10 s after the plans worked, before the layout finished (it was refused for ~13 s). Fix b: on the one page a late AI layout never redraws or moves anything (step, picks, scroll, open lists, address); its words are kept for the next draw. Tests for both (page and server).
  - Tests 1134/1134 (+ image-style copy), tsc, next build. New: `tests/calm-motion.test.js` (17), `tests/phase1/calm-run.test.ts` (2). Shots (1280): `docs/design/shots/backlog3/` 01 a fold mid-journey, 02 plans landed, 03 a reopened trip.
  - Live (local, real keys, memory store): see loop-log CALM-3. **Spend ≈ $0.01** (Anthropic $0.0101: 3 readings, 5 chat messages, 1 layout call that timed out; 1 search: Ignav 1, LiteAPI 13, no fee).
  - `next` checked without a session: /api/health 200, /login 200, / 307; /api/trips (GET and POST), /api/ask, /api/search, /api/prefs, /api/runs/<id>/trip and /chat 401; the revision has ITINERA_ONE_PAGE=true (and the switches kept: search on, AI layout on, multi-city on). Traffic: 100% on 00171, `classic` on 00102.
  - The first Cloud Build failed: the new motion tests waited on the fake DOM's unref'd timers and Node 22 ended them early (as in the Ask UI fix before); the frames now run on a ref'd timer (`fbb294c`), and the image build passed.
  - Not verified live: a late AI layout actually landing (it timed out at 15 s in the live check, as in CHAT-7; covered by tests). Promote (PL): `gcloud run services update-traffic itinera --region us-west1 --to-tags next=100`.

- **2026-11-22: rev 00171 is on the MAIN URL (100%)**: the chat remembered per trip (#95, approved item 4) on top of 00169. Kamal or the PL should reopen a trip there once with a signed-in session (not verified live). Rollback: `--to-revisions itinera-00169-pos=100`. Building: item 3 (calm motion, no jumps) and item 5 (trade-off line).
- **2026-11-22: the chat remembered per trip (approved backlog 4, north-star #7, decision #95), on `next` rev 00171 (itinera-00171-yiw, image `7290c54`), no traffic; main traffic unchanged (00169); `classic` untouched. Branch `chat-memory`, fast-forwarded into main.**
  - Reopening a trip (a reload, its link on another device, Your trips, Back, "go back to my results") draws its own conversation as it was, scrolled to the end, no model call; the newer of the tab's and the store's copy wins. Saved a moment after each turn settles (one write per turn; retry once, then logged, the chat carries on). Stored per (trip, signed-in traveler) in `run_results/chat_<run>_<owner>` via GET/POST `/api/runs/:id/chat` (`lib/chat-thread.ts`): only what was shown, last 100 turns, 1,000 characters a text; 401 without a session, 403 for another's record. A shared link shows the plan only (the other person sees their own, empty, conversation). The model's next turn: last 6 turns + one code-made `earlier` line (≤ 900 chars, `earlier_in_chat`, dropped first at the cap).
  - Fixed on the way: a reload of a trip drew the stale pre-trip thread (later turns vanished); opening a saved trip from Your trips carried the current thread into it; the column scrolls to the end when it docks after a narrow start.
  - Tests 1115/1115 (+ image-style copy), tsc, next build. New: `tests/chat-memory.test.js` (reload / other device / Your trips, start over, shared view, failed save, slow read, dock, Home mid-search, sign-out, pure caps), `tests/phase1/chat-thread.test.ts` (store round-trip on memory + Firestore fake, owner check, caps, failure, snapshot summary).
  - Live (local, real keys, memory store): see loop-log CHAT-7. **Spend ≈ $0.007 Anthropic + 1 search (Ignav 2 calls, LiteAPI 10, no fee).**
  - `next` checked without a session: /api/health 200, /login 200, / 307; /api/trips, /api/ask, /api/prefs, /api/search, /api/runs/<id>/trip, /api/runs/<id>/chat (GET and POST) 401; ITINERA_ONE_PAGE=true.
  - Not done: removing a trip from Your trips doesn't delete its stored thread (the list is per browser); a same-brief cache hit within 3 h shows the earlier run, so a new conversation then replaces that run's thread for this traveler (edge). Not verified on the deployed URL with a signed-in session (no password typed by the engineer).
  - Promote (PL): `gcloud run services update-traffic itinera --region us-west1 --to-tags next=100`. Rollback: `--to-revisions itinera-00169-pos=100`.

- **2026-11-22: rev 00169 is on the MAIN URL (100%)**: the chat can press anything visible on the page (`act`, #94; all 50 page actions reachable; paid presses need a typed yes, removals and sign-out a confirming yes), on top of 00167. Rollback: `--to-revisions itinera-00167-kot=100`. Known: chat moves are refused for ~13 s after a search until the AI layout lands; once the page went back to Flights with no action (likely the late AI layout redraw). Both go into approved item 3 (calm motion, no jumps).
- **2026-11-22: the chat can do anything on the page (#94), on `next` rev 00169 (itinera-00169-pos), no traffic; main traffic unchanged; `classic` untouched. Branch `chat-act` (origin/main merged in), fast-forwarded into main.**
  - One generic `act` on any visible control (ref, kind, label, state, effect; `src/ui/act.js`), next to the meaningful tools (15 on the one page). Code checks: the ref is on the page now and enabled; `data-paid` → a typed yes (run_search); `data-confirm` (Remove, Clear all, Sign out; go_to sign_out too) → a yes to the question (confirm_id, once, 30 min); another site → only when their words asked (new tab, noopener; the link in the chat if blocked); free presses undoable; a gate stops paid calls while the chat presses a free control.
  - Navigation: `go_to back n` (a trail of places), `go_to trip_<id>` + its step in one reply, `go_to … then` (the page asks again with the new page's controls: "remove this trip" from the trip). Audit in `docs/specs/ask-itinera.md`: all 50 page actions reachable (rows 47–49 now by act).
  - Guard: `tests/act-coverage.test.js` walks 22 page states (every visible control has a stable ref) and presses every free control (none starts a paid call unmarked). Tests 1097/1097, tsc, next build. Live (local, real keys): see loop-log ACT-94. **Spend ≈ $0.03.**
  - Watch: Haiku still answers first and calls the tool after the honest-reply nudge on most moves (3 rounds). Right after a search the run is "not done" until the AI layout lands (≈ 13 s), so chat moves then are refused (honestly); once the page went back to Flights with no chat action at that moment, most likely the late AI layout redrawing the steps (not checked further).
  - Promote (PL): `gcloud run services update-traffic itinera --region us-west1 --to-tags next=100`.
- **2026-11-22: rev 00165 is on the MAIN URL (100%)**: search progress in the chat + first flights as they land (approved backlog 1), Home in every state + the Itinera mark fixed (one path, opStartOver), and the nights-change hotfix (rev 00164). Checked: /login 200, /api/trips and /api/ask 401, /api/health 200. Rollback: `--to-revisions itinera-00162-vay=100`. The reload re-search is fixed in rev 00167 (now on the MAIN URL, 100%: a reload picks the run up by id; before the run is named, nothing searches until the traveler asks). Rollback: `--to-revisions itinera-00165-pec=100`. Still building: the do-anything build (generic `act`).
- **2026-11-22: approved backlog 1 (search progress in the chat) + Kamal's Home, on `next` rev 00165 (itinera-00165-pec) (no traffic; main traffic still rev 00162; `classic` untouched). Branch `search-progress` (with the rev-00164 hotfix merged in), fast-forwarded into main.**
  - The chat: one progress turn per search in the theme's voice, ≤ 1 line per stage (flights, hotels), from the same progress rows the steps draw, with the events' own counts, updated in place; the working lines go and the finished ones stay above the outcome; nothing after the run; a question mid-search is answered below. Slow: the chat's line becomes the status line's slow sentence (one voice). 2-city steps: one part works at a time, the one the chat names.
  - First results: the orchestrator sends `{type:"flights", part, looked, passed, picks}` once the flights are in (1 city) or per leg (2 cities), judged by `previewFlights` / `previewLeg` + `firstFlights` (the same checks and picks as the Flights step; no call). The page shows them read-only ("Flights found so far · Still checking hotels …"); the Flights step replaces them when the plans land. Limit: they can't be chosen before the plans (no hotel prices yet, and the searching state keeps its 3 controls); a repeat search's "same picks" (sticky) and the better-cabin flights apply only when the plans land.
  - Home (Kamal): ⌂ Home (ash, theme ink on hover/focus, 44 px, `data-ref="go:start"`) at the left of the pinned strip in every state after the start page (trip check, reading, searching, each step, the plan, a reopened trip). Home, the Itinera mark and the chat's go_to start are one path (`opStartOver`). Bug fixed: the mark did nothing on the trip check and while searching (the address was already `#/`). Back / "go back to my results" restore the trip; a reload after Home stays on the start page. A search running at Home goes on and joins Your trips ("The search for your … keeps going; it will be in Your trips when it's done."). Controls diet (AC-N3): every state after the start page has one more control, Home, by Kamal's ask; the first results add none (read-only). The strip's step picks shorten with an ellipsis at 1280 so the strip stays one line.
  - Tests 1016/1016 (Node 22 copy without .git/docs/agents/dist, and Node 26), tsc, next build. Live (local, real keys, memory store): see loop-log BL-1. **Spend ≈ $0.008** (Anthropic ≈ $0.0075: 1 reading, 3 chat messages, 1 layout; Ignav 3 calls; LiteAPI 16 calls, no fee).
  - Tool-first: a prompt line ("call that tool first, with no reply before it") measured live on plan_trip and go_to: still 3 rounds (`unbacked=1`), so reverted; the guard is unchanged. Forcing a tool on round 1 would cost questions a round; reusing the pre-tool reply would weaken the guard. Left as is.
  - Found, not fixed: a reload while a search runs restores the trip-check draft and searches again (a second paid search). A fix: keep the run id with the draft and resume by id (GET /api/runs/<id>) instead.
  - Shots (1280): `docs/design/shots/backlog1/` 01 chat lines mid-search, 01b a question mid-search, 02 first results landing, 03 finished, 04 Home mid-journey (Porto hotel step).
  - `next` checked without a session: /api/health 200, /login 200, / → 307 to /login, /api/trips (GET and POST), /api/ask, /api/search, /api/prefs 401; the revision has ITINERA_ONE_PAGE=true; traffic still 100% on 00162, `classic` on 00102. It includes the rev-00164 hotfix (nights change from the chat).
  - Promote (PL): `gcloud run services update-traffic itinera --region us-west1 --to-tags next=100`. Rollback: `--to-revisions itinera-00162-vay=100`.
- **2026-11-22: Hotfix on `next`, rev 00164 (itinera-00164-mey, no traffic; main still 00162).** Kamal's live bug: a nights change from the chat ("move my stay in Lisbon one day longer") was offered, the yes searched and `/api/search` refused it (400), then a second change searched with no yes. Fixed: dates and nights per city change together; the server's own check runs before a search is offered or started; after a failed search the next waits for the go-ahead; the real reason is said ("The search didn't run. …"); the 400 reason is logged; trip lines carry no "From the offers". Commit "Hotfix: …" on main. Promote (PL): `gcloud run services update-traffic itinera --region us-west1 --to-tags next=100`. Loop log HF-N1.
- **2026-11-22: the actionable chat (#93) is on the MAIN URL** (rev itinera-00162-vay, 100%; includes round 6). Checked: /login 200, /api/trips and /api/ask 401, /api/health 200. Rollback to round 6: `--to-revisions itinera-00160-zor=100`; to the old flow: `--to-tags classic=100`. Next: approved backlog item 1 (search progress in the chat).
- **2026-11-22: the chat is actionable and always ready to chat (#93), on `next` rev 00162 (itinera-00162-vay) (no traffic; main traffic on rev 00160, round 6; `classic` untouched). Branch `ask-actionable` (round 6 merged in), fast-forwarded into main.**
  - By chat now: start over / the first search page / new trip (results gone, the first box centred and focused, a fresh conversation) and back to my results / undo / Back (the trip as it was, nothing searched); a city's hotel map or category; an option's photos; 2-city swaps on any leg or city; seats; the price breakdown; Book open/close; calendar and print; check prices again (a proposal; the typed yes runs the page's own re-check); Stop; Your trips, a saved trip, How we pick, About, the theme, sign out. Tools: `go_to` (replaces go_to_step + pick_theme) and `plan_trip` (new); 14 in all. Audit in `docs/specs/ask-itinera.md`: 50 actions, 24 were missing, 2 left (compare or remove saved trips on Your trips).
  - Kamal's "always ready to chat": every message goes to the model first (`heard`: question / trip / change / other); questions are answered (no trip check, no search); planning only with `plan_trip`; the first search only when they asked (else offered once). Every message carries `now.where` and `now.you_can`.
  - Tests 985/985 after merging round 6 (Node 22 copy without .git/docs/agents/dist, and Node 26), tsc, next build. Live (local, real keys, memory store): see loop-log ACT-93. **Spend ≈ $0.03** (16 chat messages ≈ $0.019, 2 readings, 1 search: Ignav 3 calls).
  - Watch: Haiku usually answers first and calls the tool only after the honest-reply nudge (3 rounds, ≈ $0.002 and 4–5 s per action message). A later tweak could save a round. The AI layout timed out once (15 s) during the live search; the default layout showed.
  - `next` checked without a session: /api/health 200, /login 200, / → /login, /api/trips, /api/ask (GET and POST), /api/search, /api/prefs 401; the revision has ITINERA_ONE_PAGE=true.
  - For the AI-owned page (roadmap, after 1–5): every flight and hotel card, list row and map row now carries `data-ref` (`flight:<id>`, `hotel:<id>`) and go_to addresses options by ref. What still blocks card-level layout: the cards' order and grouping come from code (flightPicks / hotelPicks / categories in `mixHtml`) with no item-level arrangement to apply (sections have one: `OP.arr` / `showApply`); one step is drawn at a time; and the plan's parts are moved in from `renderPlan`'s DOM (only `#pFlight`, `#pStay`, `pLeg-<n>` have ids). An item-level arrangement (order and hidden per section, checked against real refs, undoable, Book and the total exempt) would be the next piece.
  - Promote (PL): `gcloud run services update-traffic itinera --region us-west1 --to-tags next=100`.
- **2026-11-22: round 6 is on the MAIN URL** (rev itinera-00160-zor, 100%; was 00157). Checked: /login 200, /api/trips 401, /api/health 200, ITINERA_ONE_PAGE=true, timeout 300. Live click-through only on sample data: the one real search (SEA→LIS Feb 20–27) came back "No plan passes every check" (25 of 29 flights failed the mixed-airlines check F3), so that check needs a look. Rollback to round 5: `--to-revisions itinera-00157-bob=100`; to the old flow: `--to-tags classic=100`.
- **2026-11-22: Kamal's round 6 on `next`, rev 00160 (itinera-00160-zor; commits `af31e3c` + `68174f2`, on `northstar-one-page` and fast-forwarded into main). Main traffic still rev 00157 (100%), `classic` (00102) untouched; the PL moves traffic after checking it.**
  - (1) Search rounds in the theme: the working step's round is a small scene of the theme (Classic a plane on the logo's dotted ring, Coastal waves in a porthole, Alpine a sun rising behind a ridge, Desert a turning sun, City lights windows coming on), 2.4–9 s loops, still with reduced motion; finished steps fill with the theme's ink, waiting steps a ring in its colour.
  - (2) The cabin on every flight option: "Air Canada · 1 stop · Economy" on the cards, under the price in the full list, in the folded Flights row and on Your plan's flight lines (1 and 2 cities); from the data only: the fare brand when the source names it, else each flight's cabin when listed, else Ignav's `cabin_class`, else the searched cabin; "Mixed cabins" when they differ. The Book drawer and compare say the same.
  - (3) Your plan's prices: total 34 px (was 20 on desktop), the flight's fare and each hotel's price 24 px, other plans' parts 20 px, the per-person line and the breakdown 16 px; the pinned bar keeps 72 px (no shift).
  - (4) A picture per theme (`src/ui/art.js`, inline SVG, 4–7 KB each, static; scenes in `docs/design/themes.md`): a base in text-safe tokens (luminance ≥ .785 light, ≤ .0295 dark) everywhere, at 60% behind the plans; richer accents (lighthouse, sailboat, pines and a lit cabin, saguaros and camels, lit towers and a moon, compass rose and stamp) only in the start page's side margins at ≥ 1100 px, above the footer, fading out when the chat docks. The round 4/5 masked scenes are gone; Classic keeps its dot grid.
  - (5) A quiet look switch on the start page (PL's add): the theme's emoji and name at the right of the header, ash; a list of the five looks with swatches; a pick applies at once and is saved (tab + /api/prefs); keyboard: arrows preview, Enter/Esc close; 44 px target, no header height of its own; hidden past the start page.
  - Tests 929/929 (Node 22 copy without .git/docs/agents/dist, and Node 26), tsc, next build. New `scripts/pixel-contrast.mjs` (text measured on the real pixels, so the picture counts): 1280/1520 × light/dark × 5 themes, 230 views, 13,180 text lines, 0 under 4.5:1 (lowest 4.59, ash on the base). polish-shots 1280/1520 × light/dark × 5 themes: contrast 0, sideways 0, edge Δx 0, CLS ≤ 0.05 except reopen@1280 0.055–0.077 (as round 5); the audit now skips the backdrop picture as an icon and treats loops as by design.
  - `next` canary without a session: /api/health 200, /login 200, / → 307, /api/trips, /api/prefs, /api/ask, POST /api/search 401; the revision has ITINERA_ONE_PAGE=true, timeout 300.
  - Live (local, real keys, memory store): 1-city Lisbon Feb 20–27 2027, $4k, walkable → intake claude, 1 reading, 1 search (39 s, the themed round live) → "No plan passes every check" (25 of 29 Ignav flights miss F3, mixed airlines), so the click-through to the plan was done on sample data only (#64: no second search). All 29 real Ignav flights carry `cabin_class: economy` → "Economy". **Spend ≈ $0.003** (Haiku $0.0011, Ignav 1 call, LiteAPI 12 calls no fee; Cloud Build in free tier).
  - Screenshots: `docs/design/shots/round6/` (5 themes' start page light, 2 dark, searching ×2 and the five search rounds zoomed, flights with the cabin, Your plan's prices, the look switch light and dark, a before shot, the live search).

- **2026-11-22: the AI one-page version is MAIN (#92).** The main URL https://itinera-1040045265193.us-west1.run.app serves rev itinera-00157-bob (100%, round 5). Checked: /login 200, / → /login, /api/trips and /api/ask 401 without a session, /api/health 200; the revision has ITINERA_ONE_PAGE=true. `northstar-one-page` is merged into main; every deploy now sets the flag on (`CLASSIC=1` for the old flow, `NEXT=1` for a no-traffic preview on `next`). **Rollback:** `gcloud run services update-traffic itinera --region us-west1 --to-tags classic=100` (rev 00102, git tag `classic-final` = 876c2f6). Round 6 (themed search animation, cabin on flights, bigger plan prices, theme art) is building; promote it to 100% after its checks. Then the approved backlog 1–5 (roadmap top).
- **2026-11-22: Kamal's round 5 on `next`, rev 00157 (commit `09717bc`, branch `northstar-one-page`). 100% traffic still rev 00100; `classic` (00102) untouched. Stopped for Kamal's review.**
  - (1) Each theme paints the page in its own soft colour (`--bg` per theme) and draws its scene at full strength in a contrast-safe pastel of its hue, 44vh tall; Classic's dot grid is larger. Ink, ash and the theme ink ≥ 4.5:1 on page, scene and its layers, light and dark (tested); cards, bars and the chat stay solid.
  - (2) While a search runs: only the progress and Stop; no "The plans" heading, outline or steps bar until the plans land (also on a search restarted from the chat). A saved trip opening keeps a blank outline (no heading).
  - (3) Kamal's stop was the 90 s run limit (LiteAPI rates slow, retried). Now run 240 s, route maxDuration 270 s, Cloud Run request timeout 300 s (rev 00157 shows 300), page give-up on a resumed run 300 s. The status line says "Usually under a minute" (1 city) / "Usually a minute or two" (2 cities), then "Taking longer than usual … up to 4 minutes"; the timeout message says "after 4 minutes". A longer run adds no paid call (calls are bounded by count, never polled; tested with a slow fake provider: same calls, same plans).
  - (4) Long names: the "Choose …" button keeps its verb and ends the name in "…" (full name in title and aria-label); the pick bar's hotel name too, the total and button fixed. Measured with a 90-character name and the longest fixture name (54): nothing spills at 1280/1440/1520 or 375, no sideways scroll.
  - Tests 921/921 (Node 22 copy without .git/docs/agents/dist, and Node 26), tsc, next build. polish-shots 1280/1520 × light/dark × 5 themes (200 shots): 0 contrast issues, 0 sideways scroll; CLS ≤ 0.05 except reopen@1280 (0.03–0.08, the footer during boot; varies run to run, same source as round 4).
  - Live (local, real keys, memory store): Kamal-style 2-city Lisbon+Porto text → intake claude, 1 reading, 1 search (83 s, near the old limit), no "The plans" while searching, click-through to the plan with Book. Canary on `next`: /login 200, /api/health 200, /api/trips, /api/prefs, /api/search 401 without a session. **Spend ≈ $0.01** (1 Haiku reading + layout, Ignav 3 calls, LiteAPI no fee; Cloud Build in free tier).
  - Screenshots: `docs/design/shots/round5/` (empty light and dark, searching, 90-character name; before shots beside them).

- **2026-11-22: Kamal's round 4 (themes through the journey) on `next`, rev 00156. 100% traffic still rev 00100; `classic` (00102) untouched. Stopped for Kamal's live review.**
  - Each theme: a faint scene (Coastal waves, Alpine ridgelines, Desert dunes, City skyline, Classic paper grid) as an SVG mask over the theme colour at 7%, fixed at the bottom; its ink (≥ 4.5:1 everywhere, light and dark) on the steps bar, folded step rows, Choose buttons, the chosen card's ring, the total bar and Book, the send button, links and focus rings; the emoji beside the theme's name; a themed searching line (replaced by the outcome); a small flourish above the final plan. Ideas, built and rejected: `docs/design/themes.md`.
  - Assumption (PL): "by each nte use an emoji" read as "by each theme"; emoji kept to the picker, the confirmation, the AI avatar and the plan flourish (not on every row: clutter).
  - polish-shots 1280/1520 × light/dark × 5 themes: 0 contrast issues, 0 sideways scroll, logo/column Δx 0, pinned ≤ 15%, CLS ≤ 0.05 except a saved-trip link at 1280 (0.055).
  - Tests 915/915 (Node 22 copy, Node 26), tsc, next build. Live (local, real keys): 1 reading, 1 search, 1 chat message ("change theme" → picker) ≈ $0.01.

- **2026-11-22: one page desktop polish (polish-findings #2, #3, #5–#10, #12, #14, #16) + Kamal's round 3 (4 items) on `next`, rev 00155. 100% traffic still rev 00100; `classic` (00102) untouched. Kamal: stop here for his live demo.**
  - Before → after (scripts/polish-shots.mjs, 1280/1440/1520, light/dark, all 5 themes): pinned chrome 33% → 15% (1280) / 28% → 13% (1520); total + Book pinned (bar top y 3,358 → 728 of 800); summary one calm line (no defaults, no raw ids, labels never break); one left edge: logo vs column |Δx| 60/180 px → 0 at 1280/1440/1520; right margin to the docked chat 108/228 → 48 px (same as the left); avatar once per run; "Searching now" replaced by its outcome; straight step underline; theme picker with Skip (Classic); CLS asking-dates 0.15 → 0.05, theme picker 0.07 → 0.03, saved-trip link 0.52–0.57 → 0.03–0.07 (1440 still 0.069 over the 0.05 target).
  - Round 3: clicks on the hotel step never move the page (height held, clicked control anchored; tested); finished steps fold to one row each (aria-expanded, reopen on click, only the current step open); a full-width "Choose …" button on every flight and hotel card (picks and moves on); the column widens beside the docked chat (hotels 3–4 a row).
  - Tests 912/912 (Node 22 copy without .git/docs/agents/dist, and Node 26), tsc, next build. Live check (local, real keys): 1 reading, 1 search, 1 chat message (show reorder) ≈ $0.01.
  - Not done (phone-only, per Kamal): findings #1, #4, #17; #11 partly; #13, #15, #18 open.

- **2026-11-21 (night 5): one page round 2 (Kamal's "go" feedback) is on `next`, rev 00154 (branch `northstar-one-page`, `ITINERA_ONE_PAGE=true` on that revision only). 100% traffic still rev 00100; `classic` (00102) untouched. Try: https://next---itinera-1040045265193.us-west1.run.app**
  - **Chat in the middle until the search starts**, then docked (side on desktop, bottom on phones). The trip-check questions are today's components inside the chat: dates = the 2 suggested ranges + the calendar, nights split, between the cities (+ "Let's discuss it in chat"), travelers; words work too.
  - **Answers stick (the "dates asked 3 times" bug):** every typed or picked answer sets the brief at once and is kept (an answered list + the draft in the tab; the run keeps it after the search); questions read from it; the model gets `trip_check` (open questions with their options, answered fields) and is told never to re-ask; a reply that only talks is read with the trip so the answer still lands. Regression tests: words, range, calendar, later turns, reload.
  - **Themes:** first visit asks (Classic, Coastal, Alpine, Desert, City lights: avatar, faint chat tint, accent, loading line); "change theme" in the chat brings the picker back; kept per user in Firestore (`/api/prefs`, the session's username), the tab as fallback. Contrast holds in light and dark (tested).
  - **Picks step by step:** Flights → <City> hotel (one per city) → Your plan, today's cards and hotel categories; a sticky steps bar on top (finished steps show the pick, tap to go back); the chat can go back (`go_to_step`, free, picks kept if they still fit). **Your plan is the whole classic Plan page** (a test compares headings, fields, parts and links with the classic page).
  - **(A) The chat is live during the search:** questions answered; a trip change is a proposal; the typed yes restarts the search (the running one dropped). **(B)** The steps bar stays pinned at the top of the page column at 375–1520 px, under the summary on wide screens.
  - Tests 904/904 (Node 22 copy without .git/docs/agents/dist, and Node 26), tsc, next build.
  - Live check (local, real keys): Kamal's Lisbon+Porto text; 1 reading + 1 re-read (the model didn't understand "the first one" because the question had no options in its history: fixed after), 1 search; chat on real Haiku: dates in words, "actually show me other flights" from the Porto step → Flights, "change theme" → picker, "hide the before you go checklist" → hidden. **Spend ≈ $0.015** (Anthropic ≈ $0.008, Ignav 1 search).
  - Promote: `--to-tags next=100`; roll back: `--to-revisions itinera-00100-lhg=100` (or the `classic` revision). Never move `classic`.
- **2026-11-21 (night 6): north-star #9 part 1, entry rules for any country, on main, NOT deployed** (also merged to `northstar-one-page`; `classic` untouched). Before you go keeps the 5 hand-checked pages; for any other country Claude names the official visa/entry page once, code checks it (https, the country's government domain or allowlist), and it is kept with the learned cities. Labelled "found by AI, checked to be a government site"; no rule in our words. New: `lib/entry-sources.ts`, GET /api/entry/<CC>. Tests 840/840 (Node 22 copy + 26), tsc, next build. Spend $0 (stubbed replies).
- **Kamal's personal version: `classic`** = rev itinera-00102-4rk (current flow + Ask Itinera with the fixes), https://classic---itinera-1040045265193.us-west1.run.app (sign in with his password). Kamal uses it for real searches while the one-page version matures on `next`. **Never move or remove the `classic` tag**; a fix to it = a new --no-traffic revision, then move only `classic`. The main URL still serves rev 00100 (100%).
- **2026-11-21 (night 5): north-star #6 reliability (stream keep-alive + resume) is on main, NOT deployed.** It ships with the next deploy (main or `next`); `classic` untouched.
  - The search stream now sends `{"type":"ping"}` every 10 s and `{"type":"run","run_id"}` as soon as the run is stored. If the stream drops, or sends nothing for 30 s, the page reads GET /api/runs/<id> every 2 s (up to 150 s) and then loads /api/runs/<id>/trip: the same plans, layout and price compare, with no second search. A browser that goes away no longer turns the run into "failed" (sends after a drop used to throw into the run).
  - Cloud Run request timeout: **120 s** (`deploy.sh --timeout 120`); the route's maxDuration is 100 s, and the run stops at 90 s (ITINERA_RUN_TIMEOUT_MS). None of these is at 50 s. Next's gzip does not touch `application/x-ndjson`, so nothing was buffered.
  - Tests: 834/834 (Node 22 in a copy without .git/docs/agents/dist, and Node 26), tsc, next build. New: tests/phase1/search-stream.test.ts (fake timers), tests/stream-resume.test.js (fake streams). Spend: $0.
- **2026-11-21 (night 4): north-star 1–4 (one page, one conversation) is on the `next` tag, rev 00151 (branch `northstar-one-page`, `ITINERA_ONE_PAGE=true` on that revision only). 100% traffic is still rev 00100; `canary` (00102) untouched; there is no `stable` tag yet.**
  - **Try it:** https://next---itinera-1040045265193.us-west1.run.app (same sign-in; checked: /login 200, /api/trips and /api/ask 401 without a session, /api/health OK). Compare with the live URL.
  - **What changed (flag on only):** one page that builds in place (summary line → status → three plans → the chosen plan below, table folded to one line, total bar + Book). The trip check's questions are chat turns; the first search starts by itself once nothing is left to settle; later searches only after a typed yes. The chat is a fixed 400 px column on desktop (the composer is the hero before the first Send) and a pinned composer with a 2-line last-reply strip on phones. The AI arranges the page with `show()` (focus, expand, hide, reorder, compare, reset; view only; undo and "reset the page" work). Header = the mark only; Your trips / How we pick / About in the footer. Flag off = today's app (all old tests unchanged).
  - **The 4 open design choices, decided by the PL for Kamal:** (1) header links move to the footer; (2) the first search starts on its own once nothing is left to ask; (3) share by asking the chat ("share this"), no Share button; (4) plan choice stays one tap (a radio group on the plans) as well as words.
  - **Promote (Kamal's word only):** `gcloud run services update-traffic itinera --region us-west1 --to-tags next=100`. **Roll back:** `--to-tags stable=100` once `stable` exists; until then `--to-revisions itinera-00100-lhg=100`.
  - **Careful:** the service template now carries `ITINERA_ONE_PAGE=true` (from the `next` deploy). `deploy.sh` forces it to `false` on every deploy unless `NEXT=1` (on main, `ef7bb55`). Any hand-made `gcloud run services update ...` that creates a revision should add `ITINERA_ONE_PAGE=false` too.
  - Tests: 874/874 (Node 22 in a copy without .git/docs/agents/dist, and Node 26), tsc, next build. New: tests/one-page.test.js (AC-N1–N19 on the page) and tests/phase1/one-page-ask.test.ts (show checks, 24 stubbed evals, one per removed control).
  - Live check (local, real keys): Kamal's Lisbon+Porto text → 2-city brief, 1 question in the chat, 1 search, results → plan, 375 px with no sideways scroll. Found and fixed: 12 strict tools overflowed the API's grammar (HTTP 400) → `show`/`share_link` not strict (checked in code); the model put the fixed lines in a reorder → now ignored. Chat on real Haiku: a question, show (Porto stay first), undo, a free filter, "4 nights in Porto" → proposal, "no" → no search. **Spend ≈ $0.02:** 2 readings (one extra from the 400 fallback), 1 search (Ignav + LiteAPI), 8 chat messages ≈ $0.009; deploy build only.
  - Known gaps: the hotel map, the nights-split stepper and "check prices again" have no chat path on the one page yet; chat swaps of a flight/hotel on 2-city plans don't apply (plan choice does); the guide opens only when asked.
- **2026-11-21 (night 3): live is still rev 00100. Ask Itinera canary = rev 00102 (main `876c2f6`), ready; traffic NOT switched.**
  - Fixed in code: undo works from the tab's change stack, as data, so it also works after a reload. A reply may say a change only when a tool made it (G2b: one nudge round, then an honest line). "Only nonstop" filters every leg and city on 2-city trips. A swap on Plans now redraws in place (before, the page kept the old hotel).
  - 822/822 tests (Node 22 + 26), tsc, next build.
  - Local live check: localhost, real keys, memory store (Firestore is denied to the local user's ADC). Kamal's Lisbon+Porto text → 2-city brief, no "Come"; 1 search. Swap to Timbre Virtudes then "Undo that" → Carris back (undo_last_change ran). "Only nonstop" → per-leg check, none nonstop, page unchanged. "4 nights in Porto" → proposal; "No" → no search. No console errors; the chat stays in view at 1280 and 375. The Plans-page redraw fix was checked on a sample run with stubbed chat replies.
  - Canary 00102 without sign-in: /login 200, /api/ask and /api/trips 401, /api/health 200.
  - **Waiting (the agent's traffic switch was refused by the permission check; needs Kamal or the PL):** `gcloud run services update-traffic itinera --region us-west1 --to-revisions itinera-00102-4rk=100 --remove-tags canary`, then `gcloud run services update-traffic itinera --region us-west1 --update-tags stable=itinera-00102-4rk`, then `git tag stable-2026-11-21 876c2f6 && git push origin stable-2026-11-21`. Rollback after that: `gcloud run services update-traffic itinera --region us-west1 --to-tags stable=100`.
- **2026-11-21 (night 2) — live = rev 00100 still. Ask Itinera (#29) canary = rev 00101 (`4852a65`), NOT promoted.**
  - Merged the chat onto sign-in + the come-back hotfix; 816/816 tests (Node 22 and 26), tsc and next build clean. The image build first failed: Ask UI tests awaited fake-dom's unref'd timer, which ends the event loop on Node 22; fixed in the test.
  - Canary without sign-in: /login renders, /api/ask and /api/trips → 401, /api/health OK.
  - Local live check (localhost, real keys, memory store): Kamal's Lisbon+Porto text → 2-city brief (Lisbon 3 + Porto 3, no "Come"); 1 search → Plans → Plan; the chat stays in view while scrolling at 1280 and 375 px; no app console errors. A page question was answered well; "use Timbre Virtudes for Porto" swapped the hotel.
  - **Blocker:** "Undo that" was answered "Undoing the last change…" twice with no `undo_last_change` call, so nothing was undone. A prompt rule ("never say a change is made without calling its tool") is on branch `ask-undo-prompt` (`e7935f1`, tests pass). It didn't help on the retry, which had the bad reply in its history. Not verified, not deployed.
  - Also: "only nonstop" on the 2-city Plans → "can't filter from chat for 2-city trips yet" (honest, but a gap). "Make it 4 nights in Porto" couldn't be checked: the local server had restarted and lost the run (memory store). The reply to "No" was right, and no search ran.
  - **Next:** fix undo (tool call guaranteed: code, not the prompt), re-check on a fresh canary, then promote: `--to-revisions <new>=100`, remove the canary tag, `--set-tags stable=<new>`, git tag `stable-2026-11-21`. Rollback afterwards: `gcloud run services update-traffic itinera --region us-west1 --to-tags stable=100`.
- **2026-11-21 (late) — live = rev 00100: password sign-in (#90), the URL is public behind it.** main `1be4ec7`+.
  - https://itinera-1040045265193.us-west1.run.app → /login; every page and API needs a session (APIs 401 without one); /api/health stays open. Fails closed without the two secrets.
  - Kamal's login is in `itinera-logins` v1. **Kamal to check:** sign in on a phone → Home → a saved trip.
  - Add, change or remove a person: decision #90 (new secret version, then a new revision, since the secret is read at instance start).
  - IAP: not used; its agent's invoker binding removed. Lock again = remove the allUsers binding.
  - **Next (#89):** #29 → trains → rating card. Still open for #30: the test switches `ITINERA_ALLOW_UNLINKED_STAYS` and `ITINERA_RATING_OPEN` are on.
- **2026-11-21 (night) — live = rev 00099: #23 follow-ups.** main `e001a8d`+ pushed.
  - Price-change lines: 2-city parts named, "suggested" vs "you chose", next step when a pick is gone, the line on the Plan page, one Your trips row per re-check. Seen live on the Lisbon re-check ("that flight is no longer offered · hotel unchanged / Choose another flight below.").
  - Watch: on that re-check the browser stream dropped at ~50 s through the local proxy; the server saved the run (opening it worked). The search route didn't change; check on the next live search.
  - **#30 family access: stopped, needs Kamal.** The project has no Google Cloud organization and both accounts are personal Gmail. Google's docs say the built-in (Google-managed) OAuth client only serves users inside an organization; outside one, IAP needs a **custom OAuth client with an External consent screen** (made once in the Console: APIs & Services → OAuth consent screen, External, Testing mode with the 2 emails as test users, then a Web client), applied with `gcloud iap settings set`. That was a stop condition, so nothing was changed: the IAP API is not enabled, IAP is off and IAM is unchanged. No load balancer is needed and IAP itself has no charge. Kamal's decision: create the consent screen and OAuth client (in Testing mode, only listed test users can sign in), then the deployer runs steps 1–5.
  - Also still open for #30 (roadmap): test switches `ITINERA_ALLOW_UNLINKED_STAYS` and `ITINERA_RATING_OPEN` are on.
  - **Next (#89):** #30 once Kamal decides on the OAuth client → #29 → trains → rating card.
- **2026-11-21 (evening) — live = rev 00098: horizontal trip timeline.**
  - The Plan page has a trip bar under the title (home → flight → stays sized by nights → flight home, dates under each point; vertical on phones). Tapping a flight or stay lands on its card.
  - The canary caught a scroll bug (the browser's smooth scroll stalled or landed late); 00096 and 00097 never got traffic. Fixed with our own ease-out plus a 700 ms jump.
  - Deploy tip: deploy from a clean worktree (main's root holds an untracked `.claude/` with agent worktrees that gcloud would upload; there is no `.gcloudignore`).
  - **Next (#89):** #23 follow-ups (engineer in its own worktree) → #30 (stop for the emails) → #29 → trains → rating card.
- **2026-11-21 (afternoon) — live = rev 00095: any city (#88).**
  - Any city with an airport works: Claude looks up a city we lack once (IATA/metro code, time zone, center, areas), code checks it, it's kept in Firestore (`run_results/places_learned`). Verified live: Seattle → Istanbul, end to end.
  - Working mode #89: the PL hands builds and deploys to background agents; one deployer at a time; max 2 code-writing agents.
  - **Follow-ups (any city):**
    - a "type any city" field in the From/To chip menus (new cities arrive only through the words today);
    - entry-rule links for countries beyond the 5 in ENTRY_SOURCES;
    - Home box: text typed into a kept box is inserted where the cursor lands (my words got mixed into the old Lisbon text). Worth a look.
    - SEA→IST: 0 flights passed every check (18 h via ORD vs a 12 h nonstop back). Check the F2 journey rule on long-haul.
  - **Next (approved by Kamal, #89):** horizontal trip timeline → #23 follow-ups → #30 (stop for the emails) → #29 → trains → rating card.
- **2026-11-21 (morning) — HANDOVER. Live = rev 00093** (main pushed at 47e4e85+).
  - **New since rev 00080:**
    - #25 city guide
    - #27 split stepper (built; the UI was removed by #83, the endpoint is dormant)
    - stickiness: same picks on a repeat search
    - re-check a missing flight by its Ignav id, plus an airline link (#86)
    - seats asked on every trip, with Basic-fare wording (#84)
    - fixed hotel categories: Recommended / Best value / Top rated / Historic & unique (#87)
    - 2-city flight cards
    - Before you go at the bottom
    - Plans container widened to 1520 px
    - route-line flight cards with dates under the times
    - keyboard and contrast (#21, no VoiceOver, #81)
    - Back to plans fixed (no history)
    - 2-city searches use a 100-hotel pool
  - **Deploy rule (after the Home outage, revs 00087–00089):**
    1. Traffic stays pinned to the current revision.
    2. Deploy; the new revision gets 0%.
    3. `--set-tags canary=<new>`.
    4. Load Home, a saved trip's Plans (Continue to hotel, Compare) and its Plan page on http://localhost:8081, and check there are no console errors.
    5. `--to-revisions <new>=100` and `--remove-tags canary`.
  - Also run the tests in a copy without docs/agents/dist, as the image build does.
  - **Session handover:** the side discussion was about this session's context filling up. Kamal starts a fresh session ("hi PL") from this block.
  - **Pending live checks:**
    - "Historic & unique" on a fresh search (the story field from Claude);
    - the re-check on the second repeat of a brief (1 Ignav call).
  - **Backlog order (#82):**
    - **Next:** the horizontal trip timeline; #23 follow-ups.
    - **Later:**
      1. #30 family access: ask Kamal for the emails.
      2. #29 Ask Itinera chat.
      3. Trains.
      4. Rating card decision.
  - **Facts:**
    - Ignav costs $0.002 a call after the first 1,000 free (#85); our cap is 200 a day.
    - LiteAPI cap 1,200/day (#76).
    - The Travelpayouts token is set (#77).
    - Seat and fare-brand data isn't in Ignav; real seat prices would need Duffel or Amadeus (Kamal's call).
- **2026-11-21 outage and rule.** Revisions 00087–00089 crashed Home: a removed element was still looked up, and the tests didn't load the page. Fixed in 00090.
  - **Deploy rule from now on:**
    1. Deploy.
    2. Point a `canary` tag at the new revision while traffic stays pinned to the current one.
    3. Load Home and a saved trip (Plans and Plan) in the browser on the canary proxy (port 8081), and check there are no console errors.
    4. Only then switch traffic.
- **Backlog order (Kamal, 2026-11-21, #82):**
  - **Now:** #27 shift a night; #21 keyboard and contrast.
  - **Next:**
    - horizontal trip timeline (Plan hero);
    - #23 follow-ups.
  - **Later, in order:**
    1. #30 family access: ask Kamal for the emails.
    2. #29 Ask Itinera chat.
    3. Trains between cities.
    4. Rating card decision.
  - Dropped: stacking the suggested-plans table on phones.
- **2026-11-21 (night): live = rev 00075.**
  - **New since 00068:**
    - hotel category chips (#80);
    - nearby dates (#3, Travelpayouts token stored, #77);
    - hotel check-in/beds on tap (#78);
    - Your trips (#10);
    - Home first run (#22);
    - Designer audit fixes on Plans and Plan (Book buttons, Day by day fix, Share menu, one naming system, compare dialog, per-direction times, custom radios, one container);
    - +1 marks;
    - the logo;
    - LiteAPI cap 1,200 (#76);
    - headline on the scale (#79).
  - **Queue:** roadmap 21 (a11y), 23 (price changes), 26 (phone), 24, 27, 28, 25; the Designer's premium ideas (itinerary bar, map-first hotels, horizontal timeline); 29 (AI chat, later).
  - **Waiting on Kamal:** #30 family access. Ask him for the emails when we get there (gate #2).
- **2026-11-21 (later): live = rev 00068** (round 10: calendar, flight cards, no Leave home; #14, #20; hotel list dedupe). In build: #75 hotel shelves. The roadmap queue is empty after #75: ask the PM for a refill.
- **2026-11-21: live = rev 00065** (#17 compare two, #19 wording + docs/copy.md for Kamal). In build: #14 type scale and #20 hotel facts. Queue after that: PM refill.
- **2026-11-21 (earlier): live = rev 00064** (#13 calm loading, #18 keep my place). In build: #17 compare two picks and #19 wording. Then #14 type scale and #20 hotel facts.
- **2026-11-20 (late night): live = rev 00063** (Book hand-off #15 and day-by-day #16 added). Next: #13 calm loading, #18 keep my place, #19 wording.
- **2026-11-20 (night): live = grouped options (#74) on top of #73.**
  - **Built:** cabin buttons (price on tap), map snapshots, the AI area line, layover waits, 3-step Plans with picks and See all lists.
  - **Fixes:** results are stored gzipped (share links and the cache were broken since the 200-hotel pool), and a cabin tap waits for the run to finish.
  - **Engineers:** none running.
  - **Queue:** roadmap 13–20.
  - **Open for Kamal:** the LiteAPI cap (about 25 searches a day with 200 hotels), the Travelpayouts token (nearby dates), and the OSM tiles review before going public (gate #2).
- **2026-11-20 (evening): live = rev 00038.** It includes:
  - **#65 round 5:** always 3 options with caveats (single and 2-city), the Plan page stay fact sheet, horizontal flight lines, and short rows for the other plans;
  - phase 2: AI-picked questions and pref chips (rev 00037).
  - **Live check** (1 reading + 1 search, about $0.001 Claude, 3 Ignav, about 6 LiteAPI): Kamal's Lisbon→Porto text gives 3 plans: Lowest price $3,375 (4★/4★), More comfort $3,871 (5★/5★), Best located $3,605.
  - **Follow-ups:**
    - the reading set Lisbon 3 / Porto 2 nights for "3 full days … transition day … 2 full days" (arguably 4/2 or 3/3; worth a prompt hint);
    - 2-city trips get no AI layout (adding it means one more Haiku call per 2-city search);
    - better-cabin fares landing on unsearched stay dates are dropped.
- **2026-11-20 (later): live = rev 00036.** It includes:
  - the AI layout on for everyone (#62);
  - **multi-city on** (#63), live-checked: Claude read "4 nights in Lisbon then 3 in Porto, fly between them"; Ignav one-way returned 8, 43 and 8 itineraries per leg; the no-plan page names the leg that blocks;
  - a P0 fix: a budget of 0 from the model made every no-budget reading fail ("bad budget"); 0 now means "not said".
  - `deploy.sh` keeps both switches as set.
  - **In build:** AI-composed pages phase 2 (Claude picks the questions; pref chips), in an engineer worktree.
  - **Follow-ups:**
    - 2-city searches get no AI layout yet;
    - the 2-city check found no plan for Mar 3–10 because all 8 Porto→Seattle flights fail F3; check that the relaxation rows show for the blocking leg.
- **2026-11-20, live: rev 00026 (main @ this commit).** It includes:
  - everything built so far (loops 1–8, R53, R60–R62, L7-T2 run log, Loop 10 backend, the grammar fix);
  - the AI reader confirmed with real calls on a no-traffic canary, then traffic switched; 329/329 tests pass;
  - multi-city still off (`ITINERA_MULTI_CITY=false`).
  - **#59 phase 1 live (rev 00029, switch off; `?layout=ai` to try).** Live checks pass: T1 leads with stay/class/reviews and emphasises walk and class; the Osaka family trip leads with the flight timeline and emphasises the layover. Live tuning: timeout 4→10 s, max_tokens 600→1500. Each call is about 5.5 s and well under $0.01.
    - **Done (rev 00030):** the why lines now read "$11,509" and "3 h 12 m" (the model copies pre-formatted values), and rows the trip doesn't have are dropped when the page renders.
    - **Done (rev 00031):** T1's why lines show again (stars, review score and count, nights and budget are passed as text).
    - **Phase 1 follow-ups:** add the layout call to 2-city search; **on for everyone since 2026-11-20 (#62).**
  - **Next, in order:**
    1. **#59 phase 2:** the AI picks the questions on Check your trip; plus `cards` and `found_flights` sections.
    2. Loop 10 pref chips in `app.js` (the backend is live; the chips aren't drawn yet).
    3. R59: multi-city on, plus a live 2-city check (Claude fills the nights split and the hop; the Ignav one-way shape is marked VERIFY).
  - **Backlog notes:**
    - the dead-end headline should name the actual cause ("connections too short") instead of the generic F3 label;
    - B: send `intake_id` in `/api/search`;
    - the rating API needs Kamal's OK for the `ITINERA_ADMIN_TOKEN` secret.
  - Kamal's port-8080 proxy token had expired (401); restart it before trying.
  - **Process lessons:**
    - Live checks must confirm intake source=claude. That caught both reader outages.
    - In the shared tree, commit only named paths.
    - Merge worktree branches in the scratch integration worktree, never on main while an engineer is working there.

- **2026-11-19 (Claude Code on Kamal's Mac): first full live plan works.** Deployed `98a5356` (revision `itinera-00013-sbd`; tests passed in the image build). Seattle → Lisbon 2027-02-24→27, premium economy: flights 25 seen / 2 pass; stays 81 seen / 76 pass; 2 plans: Cheapest good $2,570.55 (Delta $2,440 + VIP Inn Berna $130.55), Best located $2,750.32 (Lisboa Pessoa). Cost: 1 search, 1 Ignav call, 3 LiteAPI calls, $0.0004 Anthropic. The stays P0 below is closed.
- **Next:** Kamal checks the plans in the UI; PM re-checks PM-5 and picks the next P1 (multi-city, show passing flights when no plan, PM-4, D-13). Node isn't installed on the Mac, so tests run only in the Cloud Build image for now.
- **Live on Cloud Run** (project `itinera-514907`, us-west1, private; open with `gcloud run services proxy itinera --region us-west1 --port 8080`). `/api/health` shows: paid calls ON, flights Ignav (live), stays LiteAPI sandbox, intake Claude Haiku, test mode for unlinked stays ON.
- **2026-11-19:** stays now come back (80), but all failed the bathroom rule because LiteAPI names type 204 "Hotels" (plural). Fixed in `cf32432` (type keys singular, id 204 known, lookup non-fatal). Needs push + deploy + rerun to confirm. Kamal is moving the PL to Claude Code on his Mac (see `CLAUDE.md`) so it can deploy and check logs directly.
- **Earlier bug (P0, superseded):** live search finds flights (87 seen, 11 pass) but **0 stays**. LiteAPI itself works: Kamal's direct curl returned hotels and rates for Lisbon 2027-02-24→27. So our adapter (`lib/providers/liteapi.ts`) mishandles the real response. Real responses saved in Kamal's repo: `tests/recorded/real-liteapi-hotels.json`, `tests/recorded/real-liteapi-rates.json` (sandbox data, not yet copied to the PL workspace or committed). Suspects: rate field names (`maxOccupancy`, `retailRate.total`), the new `/data/hotelTypes` lookup, or the stay-window dates.
- **Next:** bring the two real files into the workspace → Engineer fixes the adapter against them, adds per-step counts (hotels, rate entries, mapped stays) to the run trace and logs → commit to Kamal's repo → Kamal pushes and runs `I_HAVE_KAMALS_GO_AHEAD=yes bash deploy/deploy.sh` → rerun Seattle → Lisbon (write "premium economy flight", not "hotel").
- **Repo sync method:** commit in the PL workspace, `git bundle` → write the bundle into Kamal's repo folder → `git fetch <bundle> main && git merge --ff-only FETCH_HEAD`. Only Kamal pushes. Kamal's repo: `~/Desktop/Desktop/01_Next_role/99_agentic_project/itinera`, remote `kamal-darchini/itinera`. Last synced commit: `1b011ea`. Pending, not yet synced: one-line rule in `agents/software-engineer.md` ("run tests the way the image build does").
- **Token budget:** Kamal moved to the Max plan (2026-11-19). Use the full team (PM, Designer, Engineer) every iteration; the PL still does small fixes and syncing.

## Waiting on Kamal
- Email Ignav: where does the fare data come from (airlines, GDS, OTAs, scraping)?
- Email Nuitée (LiteAPI): who is merchant of record and takes payment; caching and display rules.
- LiteAPI white-label site (then set `ITINERA_LITEAPI_BOOKING_URL` and turn test mode off).
- Optional: Travelpayouts token (not needed while flights come from Ignav).

## Backlog highlights (PM owns `backlog.md`)
- P0: stays = 0 in live (above). PM-5 cursor fix shipped, needs Kamal re-check.
- P1: PM-4 lower-case place names; D-13 tap targets; multi-city trips (Kamal interested); show passing flights when no plan.
- Later: public access (D7), packages (D4), RL layer (#3), keyless Anthropic auth (workload identity) instead of an API key.

## Cost controls in place
100 searches/day; Anthropic $2/day and $50/month in code plus a $50 workspace limit in the Anthropic Console; Ignav ≤200 calls/day; Cloud Run max 1 instance, scales to 0; kill switch `ITINERA_SEARCH_ENABLED=false`; GCP budget alert at $25/month.
