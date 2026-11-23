# Itinera: what changed, iteration by iteration

_Owner: PL. One short entry per iteration, in plain words, newest first. The scored numbers are in `docs/loop-log.md`._

## The board knows your cabin, the chat changes places itself, no step is skipped (2026-11-23, `next` rev 00206 (itinera-00206-fub), no traffic; UX-3, the third UX review's fixes)
- **Your price everywhere (H11):** with premium economy on the flight out, the tile on screen and the side-by-side board say the bar's own total ($4,659 in the review, not $3,873). A cabin version says what flies in it: "Business on 2 of 3 flights", and which ones ("Economy: Lisbon → Porto"); it never says "Same flights" or "new dates". The board's Cabin row and flight rows name each flight's cabin.
- **The chat changes places itself (H12):** "could we look at Barcelona?" looks the city up (as the reading does, once) and asks "Compare Barcelona with your Lisbon trip, or replace it?" with two buttons. A reply that turns a place down without checking is caught and tried once more with the tool; then the page asks the question itself. Nothing says "Edit trip" any more: the chat is how the trip changes.
- **No step skipped on a later trip (H13):** the steps you've opened belong to that trip (and each version), so a second or third trip in the same tab starts on Flights, a cached answer too; the Porto hotel is never jumped over.
- **Honest "from" (M12):** a cabin's "from" is the cheapest flight on the page, "for 2".
- **"Maybe business" stays a maybe (M13):** economy is the trip's cabin and business is there to compare, on a tap; the summary says it once: "Economy, a better cabin to compare (you said …)".
- Also: the plan says what a cabin adds ("+$786 vs. Lowest price: premium economy on the flight out", M14); the star says what it does (M15); a hotel card shows Details, a corner star and Choose (Compare on hover, M16); the calendar's ranges sit in their own rows (M17); no "You weren't charged" (L14); the chat's limit line in Pacific time, no "Edit trip".
- Spend: $0 (stubs and sample data only).

## Versions that do what the chat says, nights that match, a calendar for new dates (2026-11-22, `next` rev 00197 (itinera-00197-goc), no traffic; UX-2, the second UX review's fixes, Kamal's calendar, decision #101)
- **Two versions asked for, two proposed (H6):** "3 days earlier", then "and the week after too" is one proposal naming both ("Add Sep 28 – Oct 5 and Oct 8 – 15 to compare? This runs 2 more searches."); the yes runs exactly those. The model decides whether a follow-up adds or replaces; code merges and checks (≤ 3 a yes, ≤ 4 a trip). A reply that says it started a version nobody started is caught and, if the model insists, replaced by code's own line.
- **The chat knows which trip it is on (H7):** a fresh start leaves the last trip's chat changes with that trip (going back brings them back), the chat hears the nights at the hotel the page shows ("Lisbon 3, asked 4"), and "the week after" is one message, one proposal.
- **The board's nights are the summary's (H8):** "6 nights in Lisbon · land Sat Oct 2"; 2 cities "Lisbon 3 nights · Porto 3 nights". The date question says "7 nights away".
- **The search starts when the question said it would (H9):** answering "Pick a week and we'll start the search" starts it, even when the chat read the first message as exploring. A complete trip while exploring gets a "Find plans →" button; never a phrase to type.
- **No step is skipped (H10, M2):** a tap on a flight chooses it and stays on Flights; the bar goes to each hotel step not seen yet. What we pick for you is the card marked Recommended. Your plan opened early from the steps bar says "Suggested for you: Pensão Rossio (Lisbon hotel), our Recommended pick. Change".
- **New dates on a calendar (Kamal):** when the chat proposes new dates (a version, or the trip's own dates), a small calendar under the reply shows them: your trip as a grey line, the new dates' hotel nights as an ink line, the days you fly circled (2 cities: solid Lisbon, dashed Porto). A tap moves the new dates (the length kept; a second tap changes the return), the proposal's line follows, nothing is searched; "Yes, add it →" is the one tapped yes. Keyboard and the chat's `act` reach it.
- **Another place: compare or replace, asked first (Kamal, decision #102):** "what about Barcelona too?" adds it beside the trip as a version; "instead of Lisbon, let's do Barcelona" replaces the trip as before; anything in between gets one question, "Compare Barcelona with your Lisbon trip, or replace it?", with Compare / Replace buttons. 2-city trips can now compare another city pair, one city, or another home city; the board names each city's hotel, nights and cancellation, and says "—" where a row doesn't apply.
- **Nights (decision #101):** hotel nights stay the default, but the chat judges: "make it 5 days" is days away, "5 nights in Lisbon" is nights at the hotel (code counts them from the day you land).
- Also: hotel prices above the bar however the hotel step is opened (M9); "Add … to compare? This runs one more search." with the count only when few are left (M10); Compare / Side by side / Compare trips, one name each (M11); the total says what it covers and against the budget ("Flights + 6 nights hotel, incl. taxes · $1,460 under your $4,000", from 1100 px; M4); Home says "Your Lisbon trip is saved in Your trips." once (M5); tiles in date order (L9); "Flights $1,872 · Hotel $774" on the board (L10, part); "Kept your …" said after a switch only (L11).

## The next step, the price and the nights are always clear (2026-11-22, `next` rev 00194 (itinera-00194-yay), no traffic; UX-1, the first UX review's fixes, decision #100)
- **The next step is the bar's button (H2):** on Flights it says "Continue to the Lisbon hotel →", then "Continue to the Porto hotel →", then "See your plan →"; it is never greyed out without a reason (when the plan can't be shown yet, "Choose a hotel priced for these dates." sits beside it). Later steps in the steps bar open on a tap as soon as the picks reach them, so Your plan is one tap from Flights.
- **Every card shows its price on the first screen (H3):** the price sits beside the flight's airline or the hotel's name, "for 2" or "6 nights, incl. taxes" small under it; the trade-off line and one card size stay. At 1280 × 800 every first-row price is above the pinned bar (Flights y≈550, each hotel step ≈680, the bar at 723).
- **The trip box is on the first screen (H1):** the look picker is one quiet row (five pills and Skip) under a one-line welcome; the box starts at y=620 of 800, 627 of 900, 588 of 768 (was 797, 804, 740).
- **One meaning of nights (H5, decision #100):** once the flights are on screen, every "nights" is nights at the hotel, which start the day you land, with the reason said once: "Oct 1 – 8 · 6 nights in Lisbon, you land Sat Oct 2"; 2 cities "Lisbon · 3 nights, Feb 21 – 24 · Porto · 3 nights, Feb 24 – 27". The summary, the steps bar, the hotel step and the plan say the same number. When the flight out leaves Lisbon one night short of the 4 asked, the Lisbon step says so and offers "Fly out Fri Feb 19 instead" for 4 and 3 (a new search, on the traveler's tap only).
- **1024 × 768 (H4):** the plan's total and Book stay on screen above the bottom chat, and the pick bar is one row: the bars and the chat take 163 px (was 245; Book was 2,700 px down). Left: at 1024 the hotel step's first prices are under the bar (the photo row).
- **Picks survive a new search (M1):** "make it 5 nights" → yes keeps the flight (the same flights on the new dates) and the hotel the traveler chose when they come back, and the chat says "I kept your picks: …" or which changed and why.
- Also: "nights to choose" instead of "?", no "the other part is unchanged", the steps bar puts the price first. Measured by a new browser check, `scripts/ux-check.mjs` (47 checks at 1280, 1440 and 1024: 13 of 32 passed on the reviewed code, 47 of 47 now).
- Works with compare plans (#97, merged before the deploy): on a chosen version the nights follow its dates and flight and the bar still names the next step. Also a failed version tile now says "You weren't charged" (PL).
- Spend: $0 (sample data on a local server; no search, no Anthropic call).

## Compare plans, phase 1: versions of a trip, side by side (2026-11-22, `next` rev 00192 (itinera-00192-rif), no traffic; COMPARE-1, decision #97)
- **What the traveler can do now:** say "what if we leave 3 days earlier?", "the same plan the week after" or "and Porto instead?" (1 city) and the chat names each version and asks first ("1 new search · 29 left today", code-made). A typed yes adds the versions as tiles above the steps (drawn at the yes, so nothing shifts later) and searches each one, at most 2 at once; the trip on screen stays usable while they search ("Checking hotels…" in the tile, one quiet chat line when each lands: "Sep 28 – Oct 5 (3 days earlier): $2,384 for two"). "Change it to …" still replaces the trip; the AI decides from the words and adds when unclear.
- **The one-trip steps stay the default view.** With 2+ versions the page gains exactly two controls: the tiles (one radio group: arrows move, Enter or a click chooses) and **Side by side / Close**. A trip with one version looks as before.
- **Side by side (Frame 1):** the tiles unfold into column heads (a short glide; none with reduced motion), the steps and the total bar step aside, Home stays. Aligned rows (total for the party and each, dates and nights, flights out and back with stops and times, the hotel with stars, rating and walk, flights · hotel, cancellation, prices checked), the same as on screen in grey, the change against it (+ terra, − ink), a quiet dot for the best in a row, identical rows folded into "Same in all". Code makes every figure; the AI orders the rows for this traveler and says the trade-off in the chat (checked like every AI line: a made-up figure is dropped). Close, Esc or Back fold it back.
- **Choosing** a column, a tile or "go with the earlier dates" switches the page to that version with 0 provider calls, keeps the picks that still fit (the same hotel; the same flight numbers on the new dates) and says so once ("Kept your hotel and flights: …"); the steps resume where a pick changed, else at Your plan. Back returns to the version before. "Drop the week after" removes one (undo brings it back; one always stays).
- **Saving:** the versions belong to the trip: one row in Your trips ("3 versions · Sep 28 – Oct 5 chosen · $2,384"), one chat thread per trip, reopened with its strip (or its board) in place. A shared link opens the version on screen only.
- **Limits (#97):** ≤ 4 versions a trip, ≤ 2 searching at once, `ITINERA_VERSIONS_PER_DAY` = 30 inside today's 100 searches; a refusal is said in words and spends nothing. A version's AI layout runs only when it is first opened (≈ $0.002 saved per version never opened).
- **Live (local, real keys):** Seattle → Lisbon Oct 2–9, 2 adults: 1 reading, 1 search ($2,855, Air France via Paris, Hotel Avenida Park), "what if we leave 3 days earlier?" → yes → 1 version search: LiteAPI timed out (15 s) on the new hotel window, so the tile said "Couldn't search · Nothing was charged" and the chat refused "go with the earlier dates" honestly; "drop the earlier dates" removed it; click-through to Book. Choosing a landed version was checked end to end with the live chat on sample flights and hotels (3 versions, board, choose, Back, reload, Your trips).
- Spend ≈ $0.036 Anthropic (live check $0.0083; the live chat on sample flights and hotels ≈ $0.028 over 5 runs) + 2 live searches (Ignav 2 calls, LiteAPI 17, no fee).

## Cards one size, a first search that holds still, the arranged page audited (2026-11-22, `next` rev 00190 (itinera-00190-xoh), no traffic; ARR-1, decision #99)
- **Kamal's report on the live page fixed (#99):** on a 2-city trip the outbound flights the AI had made "big" took the whole page, and a featured hotel did too. Card size is no longer something the AI or the chat can change: every flight and hotel card is the same standard card, in one grid that is a bit wider than before but never one card a row on a computer: 2 a row from 1024 to about 1366 px wide, 3 at 1440 and 1520 (cards 294–384 px; hotels were about 219–250). The AI still chooses the order, the groups, what folds and up to 2 featured cards, now marked quietly (its reason line and a thin ring in the theme's colour). Asked for "big" hotels, the chat orders and folds and says cards are one size.
- **A first search no longer jumps:** a live first search moved the page 0.25–0.49 (layout shift) on its way from the start page to the plans; now 0.001 (only the type arriving on the start page). Causes: the chat card jumping up when the reading started, the page sliding as the chat docked at 1520, the search's progress list being swapped for the steps, and the plans scrolling 317 px down to "hold" a first flight nobody was reading (the step's title was out of sight). Each now re-forms in one 220 ms fade, and the plans open at the top unless the traveler had scrolled to the first flights.
- **The pick bar never sits under the chat (PL, 1024 × 768):** below 1100 px wide "See your plan" was covered by the chat box; the bar now stands on it.
- **The arranged page, audited** (520 shots per run: every arranged state, 1280 and 1520, light and dark, 5 themes, the real 2-city run and two variants): a chat move of a plan part now scrolls to where the part went (it went to the bottom of the plan); "Moved up" sits on the line it names; folded rows sit together as a list; the plan's total bar no longer covers the footer (Your trips, Sign out); the plan's small links are 24 px targets; the dates question at 1024 no longer shifts (0.082 → 0.016). Audit: `docs/design/arranged-audit.md`; shots `docs/design/shots/arranged/`.
- Spend: $0 (sample data and saved runs; no search, no Anthropic call).

## Faster 2-city plans (2026-11-22, `next` rev 00188 (itinera-00188-caf), no traffic; SPEED-1)
- **What was slow:** a 2-city search did everything one after another: the flight legs, then each city's hotels one stay window at a time (4 windows, each a hotel list and 2 price calls, about 10–14 s each). Plans came at 38–68 s with a train between and 49–83 s flying between.
- **Now:** the flight legs are searched at once, and each city's hotels start as soon as its dates are known: Lisbon once the flight there has landed, Porto once the hop has (or right away after a train). At most 2 hotel searches run at once, as a 1-city search has always done. The calls are the same as before, request for request (tested).
- **Live (local, real keys):** Lisbon 4 + Porto 3, flying between: plans at 36 s, although the flight to Lisbon alone took 13 s at Ignav; the same calls one at a time would have taken about 60–65 s. On fake timings: 79 → 36 s flying between, 55 → 30 s with a train.
- **Progress stays honest:** each row says working only once its own search starts; the chat says "Looking at flights for all 3 legs…", then "Checking hotels in Lisbon and Porto…" while both run. The first flights still appear in trip order.
- **Safety:** a failed leg or city reads as before; once a run is over (a failure or the 4-minute limit) nothing more is sent and no new paid call starts. Off switch: `ITINERA_PARALLEL_SEARCH=false`.
- Spend ≈ $0.0051 Anthropic + 1 search (Ignav 3 calls, LiteAPI 13, no fee).

## The AI arranges the page (2026-11-22, `next` rev 00183 (itinera-00183-jig), no traffic; approved item 6, phase 1)
- **What the traveler sees:** each step's cards now come arranged for them. The AI groups them under short headings in their own terms ("Fewer stops, daytime departures", "Luxury and top rated", "Close and well rated"), makes the ones that matter most big or featured with a one-line reason ("5★, rated 9.8/10 and 6 min from Chiado, with free cancellation"), and folds what they need less under one calm row that says what is in it ("Other 4-star stays · 4 · Recommended, Best value · Show"). Your plan opens in the order that suits them (a stay-led trip shows the hotels first) with the parts they need least folded to one line.
- **The chat moves things too:** "put the nonstops first", "show me only the 5★ hotels big", "group the hotels by neighbourhood", "move the Porto hotel above the flights on my plan": the cards glide to their new places (220 ms; nothing moves with reduced motion), "undo" puts them back, and the traveler's arrangement wins over the AI's. On a trip with no nonstop it says so instead of pretending.
- **Code checks every draw:** only real cards; each group's rule checked on every card (a 1-stop flight never sits under "Nonstop"); no number or "cheapest / fastest / closest / top rated" claim the data doesn't back (live, it dropped "Fastest of the set" on a card that wasn't and "Nonstop-style" on a 1-stop flight); every labelled pick (Cheapest, Recommended, Best value …) stays on the page, at most folded with its count; a card the traveler chose or asked to see never folds; Book and the total stay pinned; anything off draws the usual page. A late arrangement never moves what the traveler is looking at.
- **How:** two short Haiku calls per search: the flights (and the plan's order) as soon as the flights are in, so the step is drawn arranged when the plans land; each city's hotels right after the plans. ≈ $0.0005–0.0012 a search, 1–4 s each, never in the traveler's way.
- **Live (local, real keys):** 2 saved trips replayed through the calls; the 2-city trip and an Istanbul trip opened like reopened trips with 5 chat arrangements per pass. One new Lisbon + Porto search found no plans: the reading made "nonstop wherever there is one" a hard rule (an old finding, PM-6), so the arranged steps were shown on saved results. Spend ≈ $0.06 Anthropic + 1 search (Ignav 1, LiteAPI 10, no fee).

## The trip reading and the chat answer in about 3 seconds (2026-11-22, `next` rev 00179 (itinera-00179-dab), no traffic; READ-1)
- **What was slow:** like the layout, every other Haiku call ran with the model's default thinking. The trip reading spent ~6 of its ~7.5 s thinking (live p50 8.0 s); the chat took 3 rounds for most actions (the model wrote "I've opened the Porto hotels" before calling the tool, the honest-reply guard sent it back, then it did it and wrote the reply again: 4–13 s); the country entry-rules lookup ran out of its 300-token cap while thinking, so 7 of 8 new countries would have kept only the neutral line.
- **The reading:** answers without thinking, its fixed instructions cached. Measured on the same 10 traveler texts twice: 7.6 s → 2.5 s (p95 9.0 → 3.5 s), $0.0014 → $0.00035 a reading. Without thinking it sometimes wrote this year for a month already past ("early October" → October 2026), so the instructions now carry the calendar ("the next time each month comes"), three lines are said more plainly (a per-person budget as said, carry-on only, a limit's value is never empty), exact dates for a past month move one year on instead of losing the whole reading, and a date phrase that came without dates uses our usual reading of it, with the note. Every other part read the same: "very walkable" ≈ 10 min, "late February or early March", 2 kids 5 and 8, Lisbon 4 + Porto 3, 4★ for luxury.
- **The chat:** the reply is now one of the model's tools, and every turn calls a tool: the one that does what was asked, or the reply. So the model chooses between doing and answering in one step, and an action is the tool, then the reply: 2 rounds, never 3. On 36 replays of the page's own messages and 7 live: 2 rounds each, no nudge; the honest-reply guard is unchanged. Live: go back two steps 2.9 s, start over 3.2 s, back to my results 3.1 s, swap the Porto hotel 3.1 s, check prices 3.7 s, "no" 1.6 s (before: 4–13 s). About $0.0012 an action message (was ~$0.002). It also picks better: "we'll fly between them" now settles the question instead of starting the search.
- **City lookup, entry page, city guide:** no thinking either. The entry lookup finds the official page again (7 of 8 countries, was 1), the city guide 5.3 → 3.0 s, the city lookup 2.5 → 2.2 s, same airports and centres.
- **Watching it:** one line per call in the Cloud Run logs, like the layout's: `[intake] reading 2996 ms in=… cache_read=… cache_write=… out=… usd=… ok`, `[places]`, `[entry]`, `[guide]`; the `[ask]` line now has each round's time and the tokens.
- Spend ≈ $0.26 Anthropic (measuring and replays ≈ $0.25: ~170 readings and lookups, ~140 chat replays, a local capture session; live: 1 reading, 8 chat messages, 1 layout, 1 guide ≈ $0.011) + 1 search (Ignav 3 calls, LiteAPI 16, no fee).

## The AI layout lands in about 3 seconds (2026-11-22, `next` rev 00177 (itinera-00177-faj), no traffic; groundwork for approved item 6)
- **What was wrong:** the AI layout (the one Haiku call that arranges the page after a search) had been timing out at 15 s, so travelers got the default layout; in the last 13 live calls 7 fell back. The model (Claude Haiku 5.5) thinks before it answers unless told not to, and on this call the thinking was about 85% of what it wrote: ~3,000 tokens and 10–12 s before the first word of the answer. It grew as the call learned more jobs (alternatives, caveats, area words, transfers, stories).
- **The fix:** the layout is a choice from a fixed menu plus a few short lines, so it now answers without thinking. The fixed part of the request (the instructions and the template) is cached, hotels are named by short ids in the reply (mapped back to names before every check), and the reply is capped at 2,000 tokens. Every code check is unchanged: only real ids, only numbers from the data, the default layout on any failure.
- **Before → after:** on 6 saved trips (1 and 2 cities) replayed through the real call: 11.5–13.8 s → p50 2.8 s, p95 6.2 s; 12 of 12 landed. Cost per layout ≈ $0.0024 → $0.0008. Live, on a Lisbon + Porto search, the layout landed 1.7 s after the plans and nothing on screen moved; its words showed on the hotel cards (area, transfer, "Historic & unique"). It chose the same alternatives as before and wrote notes for a few more hotels.
- **Watching it:** one line per layout call in the Cloud Run logs: time, tokens in and out (cached), cost, ok or the reason it fell back; the run log keeps the tokens too.
- Spend ≈ $0.031 Anthropic (measuring and 12 replays ≈ $0.025; live: 1 reading, 2 chat messages, 1 layout) + 1 search (Ignav 3 calls, LiteAPI 13, no fee).

## One-line trade-off on each option (2026-11-22, `next` rev 00175 (itinera-00175-yoj), no traffic; approved backlog 5)
- **Every option says what it costs and what you get for it, in one quiet line:** each flight card, hotel card and plan now carries one line against the cheapest option shown with it: "+$35 · 10 m more travel", "+$60 · rated 8.2, 5 min closer, free cancellation", "+$514 · Lisbon: 5★, rated 9.8 · Porto: 5★ · same flights" (live). The cheapest says nothing; its line stays there, empty, so the cards line up and nothing moves. The price difference comes first, in the theme's ink, then only what differs, at most 3 facts, the most useful first: cabin, stops, travel time, a night or early hour; class, rating, the walk, free cancellation. When nothing else differs, the departure says it ("Same price · departs 2:00 pm"). On a narrow card the last whole facts give way, never half a word.
- **Per leg and per city:** on a 2-city trip each leg's flights and each city's hotels are their own group; a plan names each part that changed, in turn, still at most 3 facts. On a price tie, the card labelled Cheapest or Best value is the silent one.
- **Built in code, never contradicted:** every number comes from the two options; no model call. An AI line beside it (a plan's why line, a hotel card's area note or story) stays only when it agrees: the price direction, the "same" parts, and each named fact (closer or farther, fewer or more stops, less or more travel, a higher or lower class or rating, free cancellation). Otherwise the AI line is dropped and the code line stays.
- **The chat reads it:** each card's line and each plan's trade-off go to the chat with the page. Live, "why is Hotel Borges Chiado more expensive than Be Poet?" was answered from it: $60 more, about 1 min on foot instead of 6, rated 8.2 instead of 9.4, with free cancellation.
- The line takes the place of the cards' old reason line ("$106 more than Cheapest · 4 h 15 m faster"); the three plans' line (roadmap #2) now reads the same way.
- Spend ≈ $0.006 Anthropic (1 reading with plan_trip, 1 layout, 1 chat question) + 1 search (Ignav 3 calls, LiteAPI 13, no fee).

## Calm motion, no jumps (2026-11-22, `next` rev 00173 (itinera-00173-wox), no traffic; approved backlog 3)
- **Every change moves the same calm way:** short (220 ms), soft (ease-out, no bounce), and only by fading and a small rise, so nothing reflows while it moves. A step you finish settles into its row ("Flights · Air Canada · … · Change") and the next step rises in just below it a beat later; the window glides up so that row sits under the strip. Tap a row and the step opens again in place. The plans land where you are: a flight you were reading among the first results stays where it is on screen. The plan, Home, Back and the chat's moves (go to a step, press a button, show a part) move exactly the same way. With reduced motion: the same places, instantly.
- **No more flashes or jumps:** a step no longer fades in again every time you tick a card, change a category or open "See all" (it replayed its entrance on every redraw). A saved trip now opens without the footer jumping (layout shift 0.077 → 0 at 1280, 0.025 → 0 at 1520); a first visit and the first question hold their room too. When the chat docks to its column as a search starts on its own, the page re-forms in one fade instead of shifting sideways (0.15 → 0). The audit now holds every state to a layout-shift budget of 0.02: all 200 desktop shots are within it.
- **Two fixes from the last build:** chat moves right after a search are no longer refused while the AI layout is on its way (the run is usable as soon as its plans exist; live: "show me the hotels" worked 10 s after the plans, before the layout finished). And a late AI layout never moves you: it can't send the page back to Flights, redraw the step, or change your picks, scroll or open lists; its words are kept for the next part you open, and on the one page its own choice of plans is not taken.
- Spend ≈ $0.01 (Anthropic $0.0101: 3 readings, 5 chat messages, 1 layout call that timed out; 1 search: Ignav 1 call, LiteAPI 13, no fee).

## The chat is remembered per trip (2026-11-22, `next` rev 00171 (itinera-00171-yiw), no traffic; approved backlog 4, decision #95)
- **Reopen a trip, get its conversation back:** a reload, the trip's link on another device after signing in, Your trips, Back or "go back to my results" now draw the trip's own conversation in the chat column exactly as it was (your words, the replies with their source lines, the search's finished lines), scrolled to the end. Nothing is asked of the model to draw it. No opener line over a thread that came back; a trip with no conversation still gets "Your Lisbon trip from … Prices checked …".
- **Kept as it goes, privately:** saved to the store a moment after each turn (one small write per turn), retried once if it fails, then the chat simply carries on. Only what was shown is kept, the last 100 turns. Each traveler only ever reads their own: a shared link shows the plan, never the owner's chat; signing out clears the tab's copies.
- **The model remembers too, cheaply:** the next message carries the last 6 turns plus one short line summing up the rest ("7 earlier messages. They said: … Done: …"), so after reopening it still knew "my wife sleeps lightly" and answered with quiet in mind. No extra call.
- **Fixed on the way:** a reload of a trip used to draw only the older pre-trip exchange (later turns vanished from view), and opening one saved trip from Your trips carried the other trip's conversation into it. Spend ≈ $0.007 Anthropic (1 reading, 4 chat messages; the AI layout timed out) + 1 search (Ignav 2 calls, LiteAPI 10, no fee).

## One page: search progress in the chat, first results as they land, and Home (2026-11-22, `next` rev 00165 (itinera-00165-pec), no traffic; approved backlog 1 + Kamal's Home)
- **The chat says how the search is going:** one calm turn in the theme's voice, at most one line per stage, updated in place: "Searching now, while the tide comes in." → "Looking at flights from Lisbon to Porto…" → "Found 127 flights across 3 legs; 19 fit your trip." → "Checking hotels in Porto, near Ribeira…". Real counts from the search's own events, no percentages. When the plans land the working lines go and the finished ones stay above the outcome ("Pick your flights first…"); nothing is said after the run ends. A question during the search is answered below it (live: "Is Porto easy to walk around for us?").
- **First results:** the flights that fit show on the page as soon as they are in (1 city: after the flights; 2 cities: each leg as it lands), as the Flights step's own cards, read-only, under "Still checking hotels in Lisbon and Porto. You can choose once they're in." The server judges them with the same code as the plans (no extra call); the live preview's Recommended, Cheapest and Best-times flights were the ones the Flights step then showed.
- **One voice when it runs long:** past the usual time the chat's searching line becomes the status line's own sentence ("Taking longer than usual … up to 4 minutes"). The 2-city steps now work one part at a time, the same part the chat names.
- **Home (Kamal):** a quiet "⌂ Home" at the left of the pinned strip in every state after the start page. Home and the Itinera mark are one fresh start everywhere (the mark did nothing on the trip check or while searching, because the address was already the start page): the blank first box, centred and focused, a fresh chat; Back or "go back to my results" bring the trip back; a reload stays on the start page. A search still running goes on and joins Your trips (one calm line says so); its paid calls were made anyway.
- **Tool first:** a prompt line asking Haiku to call the tool before replying was measured live on 2 action messages: still 3 rounds each, so it was taken out (the honest-reply guard is unchanged). Spend ≈ $0.008 (1 reading, 3 chat messages, 1 layout; Ignav 3 calls).

## The chat can do anything on the page (2026-11-22, `next` rev 00169 (itinera-00169-pos), no traffic, decision #94)
- **Anything visible, by one generic action:** every button, link, tick, list, tab, fold and map row on the page goes with each message with a stable ref, and the chat's new `act` presses it exactly as a click would, through the page's own code. So "compare my two trips", "remove this trip", "clear the list", "open Google Maps for the hotel", "sort by price", "tick these two" all work, and a button added later is reachable the day it ships (a test walks every page state and fails if any visible control has no ref).
- **Safe by code, not by trust:** anything that costs money (Check prices again, a cabin's fares, a new nights split) only after a typed yes; removing a trip, clearing the list and signing out only after a yes to the chat's question; another site only when asked for it, in a new tab; free presses can be undone; and while the chat presses a button, any search it would start without a yes is stopped (a new button nobody marked still can't spend money).
- **Moving around in steps:** "go back two steps", "go back to the flights", "start over" vs "start the search over" (the model asks if unclear), "open my Lisbon trip from last week and show the hotel" (one reply), and something on another page ("remove this trip" from the trip: Your trips opens, then it asks to confirm).
- **Also today: hotfix (rev 00164):** a nights change from the chat ("Lisbon one day longer") now searches a valid trip, only after the typed yes; a refused search says so with its real reason. Spend ≈ $0.035 (1 reading, 1 search on Ignav, ≈ 12 chat messages; the hotfix check on sample data).

## One page: the chat does everything the page does, and is always ready to chat (2026-11-22, `next` rev 00162 (itinera-00162-vay), no traffic, decision #93)
- **Actionable chat:** "take me to the first search page", "start over" or "new trip" clear the results and bring back the first box, centred and focused; "go back to my results", "undo" or Back bring the trip back exactly as it was (picks, step, plan), nothing searched. Also by chat now: a city's hotel map or a category, a hotel's photos, swaps on 2-city trips (any leg or city), seats, the price breakdown, closing Book, calendar and print, check prices again (asks first; "no" searches nothing), Stop, Your trips, a saved trip, How we pick, About, the theme, sign out. Audit: 50 page actions, 24 had no chat path, 2 still don't (comparing or removing saved trips).
- **The model decides, code checks:** one `go_to` tool moves the page (it replaced two), `plan_trip` starts a trip; every message tells the model where the traveler is and what can be done right now.
- **Always ready to chat (Kamal):** a question on the first page ("where should I visit in Portugal?") gets a real answer; planning starts only when asked, and the search only when they want it (a complete trip while exploring is offered, not run). Spend ≈ $0.03.

## One page, Kamal round 6 (2026-11-22, `next` rev 00160, no traffic)
- **A picture for every theme:** each theme is now an original illustration drawn in the page (inline SVG, nothing downloaded): Coastal a lighthouse, a sailboat and gulls over layered sea; Alpine ranges with snow, pines, a lit cabin and a lake; Desert dunes, a low sun, saguaros and a camel caravan; City lights a skyline with a bridge, lit windows, a moon and stars; Classic a paper map with a compass rose, the logo's dotted route with a plane, and a stamp. The picture's base keeps every text ≥ 4.5:1 in light and dark (checked on the real pixels: 230 views, 13,180 text lines, none below); its richer accents show only beside the column on the start page and fade once the chat docks. Scenes: `docs/design/themes.md`.
- **Search rounds in the theme:** the working step's round is a small scene of the theme (a plane on a dotted ring, waves in a porthole, a sun behind a ridge, a turning sun, windows coming on); finished steps fill with the theme's ink. Still with reduced motion.
- **The cabin on every flight:** "Air Canada · 1 stop · Economy" on the cards, under the price in the full list, in the folded Flights row and on Your plan's flight lines; the fare brand when the source names one ("Basic Economy" on a re-checked Ignav fare), "Mixed cabins" when the flights differ.
- **Bigger prices on Your plan:** the total 34 px (was 20), the flight's fare and each hotel's price 24 px, other plans' parts 20 px, the per-person line and the breakdown 16 px; the pinned bar keeps its height.
- **A quiet look switch on the start page:** the theme's emoji and name at the right of the header; a small list of the five looks; a pick applies at once and is kept. Spend ≈ $0.003.

## One page, Kamal round 5 (2026-11-22, `next` rev 00157, no traffic)
- **Themes you can see:** each theme paints the page in its own soft colour and draws its scene at full strength in a pastel of its hue (about 2× as visible in light, 2.5–2.8× in dark; light can't double the old 7% without dropping text below 4.5:1). Cards, bars and the chat stay solid.
- **A calm search:** only the progress and Stop while it runs; "The plans" appears with the plans.
- **Longer searches:** the stop was the 90 s run limit while LiteAPI hotel rates were slow. Now 4 minutes (route 270 s, Cloud Run 300 s, the page waits 300 s), with an honest "Taking longer than usual" line; no extra paid calls.
- **Long hotel names** end in "…" inside the Choose button and the pick bar, full name on hover. Spend ≈ $0.01.

## One page: themes through the journey (2026-11-22, `next` rev 00156, no traffic)
- Each theme now has a faint scene at the bottom of the page and its own colour on everything that marks the journey (steps, rows, Choose, the chosen card, Book, links, focus), checked for contrast in light and dark; the emoji sits beside the theme's name; the searching line and a small plan flourish speak in the theme. What was rejected and why: `docs/design/themes.md`. Spend ≈ $0.01.

## One page: desktop polish + Kamal round 3 (2026-11-22, `next` rev 00155, no traffic)
- Calmer frame on desktop: the total and Book stay pinned; one slim pinned strip (steps + the trip in one line) instead of three stacked bars; one left edge from the logo down; no jumps while things load; a Skip on the theme picker.
- Kamal's round 3: clicking on a step never moves the page; finished steps fold to one row each; a clear "Choose …" button on every card; the page uses the width beside the chat. Spend ≈ $0.01.

## One page, round 2 (2026-11-21, `next` rev 00154, no traffic)
- The chat sits in the middle of the page until the search starts, with the trip-check questions as today's components (date ranges and calendar, nights split, between the cities + "Let's discuss it in chat"); answers stick (also after a reload); themes (5, per user); picks step by step with a sticky steps bar and going back by chat; the final plan is the whole classic Plan page; the chat stays live during the search. Spend ≈ $0.015.

## North-star #9, part 1: entry rules for any country (2026-11-21, on main, not deployed)
- **Any destination:** Before you go now links an official visa and entry page for every country we plan for. The 5 hand-checked pages (Portugal, France, Japan, Mexico, the U.S.) stay as they are.
- **How a new country gets its page:** when Claude learns a city in a new country, one more Haiku call names that country's government page (template: name, address, who runs it; never a rule). Code keeps it only if it is https and on that country's government domain (.gov.tr, .gov.uk, .gc.ca, .gouv.fr, .go.jp, .gob.mx, .gov for the U.S., europa.eu for EU/Schengen) or a short list of known official hosts tied to their country.
- **Otherwise:** a neutral line with no link: "Check your country's travel advice for Türkiye."
- **Labelled:** "found by AI, checked to be a government site". Kept in Firestore with the learned cities: one call per country, ever. Cities learned before this ask once from the Plan page (GET /api/entry/<CC>).
- **Cost:** the same Budget and caps; the kill switch makes 0 calls. Spend: $0 (stubbed replies).

## North-star #6, reliability: the search stream keeps alive and resumes (2026-11-21, on main, not deployed)
- **Keep-alive:** while a search works, the stream sends a small ping every 10 s, so it is never quiet for long stretches (a 2-city run can go 30 s or more between steps).
- **Resume by run id:** the stream names the run as soon as it is stored. If the stream drops, or goes quiet for 30 s, the page reads the run every 2 s until it is done and then opens its saved result. The plans, layout and price compare are the same, and no second search runs.
- **The run survives a drop:** sending to a browser that has gone away no longer throws into the run, so the run finishes and saves its result.
- **Cloud Run timeout:** 120 s (`deploy.sh`); the run itself stops at 90 s. Nothing in our setup cuts at 50 s, so the local proxy is the likely culprit (assumption in the workplan).
- **Spend:** $0 (fake timers and streams only).

## North-star 1–4: one page, one conversation (2026-11-21, `next` tag rev 00151, no traffic)
- **Where:** https://next---itinera-1040045265193.us-west1.run.app (sign-in as usual). Live traffic is unchanged (rev 00100). Promote: `--to-tags next=100`; roll back: `--to-tags stable=100` (or `--to-revisions itinera-00100-lhg=100` until `stable` exists).
- **One page:** a headline and a box; after the first Send the page builds in place: summary line (guesses outlined, open items "to settle"), a quiet status line, the three plans (one radio group), then the chosen plan below with the table folded to one line, and the total bar with Book. No step pages; the URL becomes the trip's link after the search.
- **The chat asks:** the trip check's questions come one per chat turn; answers are read in words (several at once, or "you pick", marked as our guess). The first search starts by itself; any later one waits for a typed yes.
- **The AI arranges the page (`show`):** focus, open (all flights, all hotels, what we checked, nearby dates, a city guide, compare), fold, hide, reorder, reset. View only, checked by the same code on the server and the page; each change is said, marked "· from the chat", and undone by asking.
- **Fewer controls:** at most 3 in any state (the mark, the composer, and Stop / the plan choice / Book). Header links moved to the footer.
- **PL's calls for Kamal (the designer's 4 choices):** links in the footer; first search on its own; share by asking; one-tap plan choice kept.
- **Spend:** ≈ $0.02 (2 readings, 1 search, 8 chat messages).

## Ask Itinera fixes: undo, G2b, 2-city filters (2026-11-21, canary rev 00102, not switched)
- **Undo:** the chat's changes are a stack in the tab. Each entry keeps what was there before it, so "undo that" puts it back, also after a reload, and only on that run.
- **Said only when done (G2b):** the reply says what it changed (`change_said`). With no tool behind it, the model gets one more round to call the tool, then an honest "Nothing on the page has changed yet" line.
- **2-city filters:** "only nonstop" (and the other filters) apply to every leg and city. Nothing changes when a leg has no match, and the reply names that leg.
- **Plans redraw:** a swap or undo from the chat redraws Plans like a tap, and the link takes the new pair.
- **Live check (local):** 1 reading, 1 search, 6 chat messages ≈ $0.008 for the chat. Swap → undo worked; nonstop gave a per-leg answer; "4 nights in Porto" proposed; "No" ran no search.

## Ask Itinera (#29) merge and canary (2026-11-21, canary rev 00101, not promoted)
- **What:** the chat panel (Home, trip, Plans, Plan) merged onto sign-in (#90), #23, the timeline, any city and the come-back fix. POST /api/ask is behind the sign-in (401 without a session). No panel on /login.
- **Image build fix:** the Ask UI tests awaited a timer that fake-dom unrefs. Node 22 then ended the test early, so the build failed until the test kept the real timer.
- **Live check (local, real keys):** 2-city brief from Kamal's text; 1 search; the chat answered a walkability question from the offers and swapped the Porto hotel. "Undo that" was answered without the undo tool (twice), so nothing was undone: not promoted. "Only nonstop" is not available from the chat on 2-city trips.
- **Spend:** 1 reading, 1 search (Ignav 2 one-ways, LiteAPI), AI layout, 9 chat messages ≈ $0.008. Anthropic total < $0.02.

## #23 follow-ups (2026-11-21, live rev 00099)
- **Clearer price-change lines:** on 2-city trips each part is named (flight to Lisbon, Lisbon hotel, flight home) in trip order; with 3+ parts only the moved ones are listed. A pick equal to the suggested plan's pair is told as "suggested", not "you chose". Whole-dollar words; "unchanged" instead of "the same".
- **When a pick is gone:** the line names the next step ("Choose another flight below.").
- **Plan page** shows the change line on the compared pair; **Your trips** keeps one row per trip after a re-check, with "down $86 since the earlier check" when both totals exist.
- **Live check (canary 00099, 1 paid search):** Home; saved Istanbul trip (hotel step, Compare two hotels, Plan); one "Check prices again" on the saved Lisbon trip → "Since Fri 10:40 pm: that flight is no longer offered · hotel unchanged / Choose another flight below."; Continue to hotel, Plan, and Your trips kept one Lisbon row. No console errors from the app.
- **Watch:** during that search the browser's stream dropped at about 50 s (ERR_INCOMPLETE_CHUNKED_ENCODING, "network error" on the page) while the server finished and saved the run (the AI layout hit its 15 s limit). The search route is unchanged by #23; it looks like the local proxy. Watch for it on the next live search.
- **Family access (#30) not turned on:** see the workplan. Nothing was changed in IAM or IAP.

## Horizontal trip timeline (2026-11-21, live rev 00098)
- **Trip bar on the Plan page:** under the title, the whole trip in one calm line: home → flight → each stay (sized by its nights) → the hop (2 cities) → flight home, a date under each point. It comes from the chosen flight and stay only, so a swap redraws it. On phones it stacks as a short vertical line.
- **Tap to jump:** each flight or stay part is a button; a tap moves to its card (16 px of air) and puts focus on the card's heading.
- **Fixed on the canary:** the browser's own smooth scroll sometimes didn't move, or landed late and pushed past the card (revs 00096, 00097). The page now runs its own short ease-out and, if needed, jumps there at 700 ms; a wheel, touch or key stops it; reduced motion jumps at once.
- **Live check (canary, no new search):** Home; saved Seattle→Istanbul and Seattle→Lisbon trips: Plans, Continue to hotel, Compare, Plan. Bar checked at 1280 px and 400 px, light and dark; taps land on the Flight and Stay cards. No console errors.

## Any city (#88) (2026-11-21, live rev 00095)
- **Any city:** Itinera now plans trips to any city with an airport, not only the 13 entered by hand. When the traveler names a city we don't have, Claude Haiku looks it up once: the airport (or metro) code, its time zone, the center and 3–5 areas, each with coordinates. Code checks it (IATA and country codes, a real time zone, airport within 150 km and areas within 30 km of the center), and the city is kept in Firestore, so the next trip there costs nothing extra. Hand-entered cities always win.
- **Wording:** "We don't have X in this prototype yet" is gone. A place we can't find now asks for the spelling, or the nearest city with an airport.
- **Fixed on the way:** the city guide refused keys with an underscore (Mexico City, New York); the page now re-reads kept cities, so a reloaded trip to a new city keeps its name.
- **Live check (canary):** "Seattle to Istanbul, 2 adults, 5 nights in mid March" → Claude read it and looked Istanbul up (IST, Europe/Istanbul, Sultanahmet) → 7 flights SEA→IST, 337 stays → Plan page with Istanbul local times and a hotel 5 min from Sultanahmet. No console errors.
- **Open:** a "type any city" field in the From/To chip menus (today the menu lists known cities; new ones arrive through the words); entry-rule links for countries beyond the 5 we list.

## Round 10 and roadmap #14 / #20 (2026-11-21, live rev 00068)
- **Plan page:**
  - a trip calendar beside Day by day: flight days dotted, nights banded per city (Lisbon and Porto apart, named on their first night), with a legend;
  - "Leave home" removed;
  - outbound and return are separate cards, and the price sits below with no rule.
- **Hotels:** "See all" counts hotels, not room rates (331 → one row per hotel). Meals ("Breakfast Included") and the free-cancellation date are shown in the hotel's local date. Category shelves (#75) are in build.
- **#14:** one type and spacing scale (375 off-scale values → 0, a script and a test keep it there), and tabular numerals on every price and time.
- **Needs Kamal:** check-in times and bed type need a new LiteAPI call (/data/hotel); the Home headline size change needs a design OK.

## Roadmap #17 and #19 (2026-11-21, live rev 00065)
- **Compare two:** tap "Compare" on any two flights or hotels. A side-by-side table shows the difference first ("British Airways: $187 more, 49 m faster than Delta"), marks only the rows that differ, and offers "Choose this one" on each side. It survives Back and refresh.
- **Wording:** one calm voice ("We checked N flights and M places to stay …"). Every odd state (past dates, too long, party too big, city not covered, cap reached, searches paused, no hotels for these dates) has a named message and a next step. Raw server text and ids never reach the page, and a test guards it. Voice guide: `docs/copy.md` (10 key strings for Kamal).
- Live check (no API cost): the compare panel on the saved Lisbon trip.

## Roadmap #13 and #18 (2026-11-20, live rev 00064)
- **Keep my place:** Back from a plan, or a refresh, brings back the same flight and hotel, open step, list settings, cabin and scroll. The link carries the pick (`?f=…&s=…`), so a shared link opens on it. An unknown pick falls back with one calm line. A cabin is never loaded by itself (no surprise cost).
- **Calm loading:** a share link, a plan and a cabin load open on quiet placeholder shapes, then fade in. Late area notes update in place without moving the page.
- Live check (no API cost): pick a flight → refresh → the same flight, the same scroll.

## Roadmap #15 and #16 (2026-11-20, live rev 00063)
- **Book hand-off:** one card per flight and stay saying exactly what to pick on the other site: flight numbers, times, cabin, room, dates, cancellation, the price we saw with its source and age, and "Prices may differ there". Each button names where it opens.
- **Day by day:** the Plan page shows each day: leave home, depart (with flight numbers), arrive (+1 next day), check in, the nights collapsed into one line, then check out → fly home. 2-city trips include the change day.
- Live check: the reopened Lisbon trip (no API cost) shows both correctly.

## Rounds 8 and 9 (2026-11-20, live rev 00060+)
- **Round 8 (#73):**
  - **Cabin choice on Plans:** Economy / Premium economy / Business, each with its price. A cabin we haven't searched costs 1 flight call, only when tapped, and is cached 3 h.
  - **A map snapshot on every hotel:** free OpenStreetMap tiles, a pin for the hotel and a dot for where the walk is measured to, opening Google Maps.
  - **AI area line:** "Historic, quiet lanes, near riverfront · AI summary".
  - **Phones:** compact hotel cards and a one-row selection bar. Badges now name the plans an option belongs to.
- **Round 9 (#74):**
  - Plans is now 3 steps (Flight → Hotel → Review).
  - Flights show Recommended / Cheapest / Fastest picks, each with a reason line. Hotels show Recommended / Best value / Top rated or Closest.
  - "See all N" lists add sort, filters and "Show 10 more", with options that miss a check grouped last.
  - Layovers show their wait on every flight card ("JFK · 2 h 10 m layover").
- **Fixed live:**
  - Since the 200-hotel pool, results were over 1 MB, so share links and the repeat-search cache had silently stopped saving. Results are now stored compressed.
  - A cabin tap before the AI layout finished answered "no such trip"; it now waits.
- **Next:** roadmap 13–20 (calm loading states, type scale, booking hand-off, trip timeline, compare two, keep my place, wording, hotel facts).

## Polish 2 and 3 (2026-11-20, live rev 00043)
- **Polish 2:** design tokens everywhere, depth in dark mode, and 8 detail fixes (unbroken times, 2-city hotel sheets under their city, one "Our estimate", merged warnings, visible switches).
- **Polish 3:**
  - plans arrive first (about 3 s live), and the AI layout follows without blocking;
  - a crafted Searching screen with a skeleton;
  - designed failure blocks with **Try again**;
  - the AI layout for 2-city trips.
  - Live fix: layout max_tokens 3000 and a 15 s limit.
- **Next:** save and share a plan link (no API cost) and polish audit round 2.

## Rounds 5–6 and Polish 1 (2026-11-20, live rev 00040)
- **Always 3 options** (single and 2-city), with plain caveats when an option misses something. Claude picks the 2 alternatives that suit the trip.
- **Plan page:** the hotel is a compact fact sheet, each flight direction is one horizontal line, other options are short rows, and nothing scrolls sideways.
- **Check your trip:** Claude picks the questions ("How old are your two kids?") and your limits show as chips you can change.
- **Multi-city on.** Fixed: Claude's cut-off reading, Porto hotels failing silently, and full days counted as nights (3 full + transition + 2 full = 4 + 3).
- **Polish 1** (Designer audit and build):
  - design tokens for type, spacing and color;
  - Book opens on screen;
  - a primary action on the no-plan page;
  - dark-mode chips fixed, no ALL-CAPS, less accent color, no doubled flight summary on phones;
  - a build test so the prototype can't silently break.
- **Next:** Polish 2 (P1-11, P1-12, P1-17, P1-20, P1-21) and a second Designer pass on the live pages.

## AI-composed pages, phase 1 (live 2026-11-20, rev 00029, behind a switch)
- **One extra Claude call per search picks the page layout for your trip:** which sections and comparison rows come first, what to highlight, and a "why this plan" line in your terms.
- **Example:** your luxury, walkable Lisbon trip leads with the hotel, its class and reviews. The Osaka family trip leads with the flight timeline and the layover.
- **Safety:** required parts (total, prices checked, sources) always stay, a number the AI made up is never shown, and any failure falls back to the normal page.
- **Also this session:** every waiting branch merged (multi-city screens behind a switch, AI interpretation backend, run logging, wording fixes), the AI-reader fix confirmed with a canary, and 340 tests passing.

## Iterations 4–10 (2026-11-19; live up to rev 00023, then paused)
- **Iteration 4:** stay wishes LiteAPI doesn't confirm are shown as "not confirmed: ask the hotel". Plus rooms for 3+ adults, times and budgets read from the text, connection reasons and street addresses.
- **Iteration 5 and the table fix:** the plan comparison reads top to bottom, with "Same flight/stay" cells and buttons at the bottom. Clearer price labels, and "Flights that passed" when there's no plan.
- **Iteration 6:** the Book panel step table, the refundable-rate fact and a one-line flight summary on phones.
- **Hotfixes:**
  - the Home box kept the sample sentence
  - "Lisbon March 3-10" was read as two cities
  - the AI reader failed (schema had more than 16 unions)
  - "Find plans" did nothing after an edit
- **Date panel:** weeks across your rough window, plus one range calendar.
- **Walkable (R61):** Claude sets the walk limit from your words ("very walkable" ≈ 10 min). Walking time only, labelled honestly.
- **Flight timeline (R62):** Depart / Arrive / Layover / Depart / Arrive for each direction.
- **Osaka:** the child was searched wrongly at Ignav (fixed), and there's a new "Allow journeys up to 2× the fastest" option.
- **Built but not live:**
  - multi-city phase 1: backend plus screens, behind a switch
  - Loop 10, AI interpretation: Claude sets each trip's limits; its template is too large for the API and needs shrinking
  - R53 copy fixes
  - the walk preset menu
  - RL run-log fields (WIP)
- **Principles set by Kamal:** let the AI interpret, not hard rules (#57); engineers write templates for Claude Haiku to fill (#58); engineers in parallel, always more than 1 (#53).

## Iterations 2 and 3 (live 2026-11-19, revision 00016; built in parallel by two engineers)
- **"If possible" wishes are soft** ("nonstop if possible", "ideally", "prefer"). When nothing fits, the search sets the wish aside and says so.
- **No more silent dead ends.** The real blocker is named, with one-tap fixes, including relaxing longer connections and any departure hour together. Osaka now gets that offer.
- **Clearer wording.** The chip echoes your word ("Luxury: 4★ or more"). The reason line names the place: "no stay is 10 min closer to Chiado".
- **Intake.** A lower-case second city ("lisbon and rome") is flagged instead of dropped, and "for 2" means 2 travelers.
- **Phone.** Your trip's chips show on every screen, "How we pick" is always visible, every button is at least 44 px, the swipe hint sits above the table, and nothing scrolls sideways.
- **Plan details.** The hotel class cell is tidier, and the checked-bag switch matches what we assume.
- **Results:** T1 gives 2 plans, T2 gives 3, and T3 gets a one-tap fix. 174 of 174 tests pass.
- **Found in the demo:** the Home box keeps its sample sentence as real text, so what you type gets added after it. That's a P0 for iteration 6.

## Iteration 1 (live 2026-11-19, revision 00014, commit `20dda9c`)
**Goal:** your comments: "why only one option?" and "make the flow easier to follow".
- **A third kind of plan, "More comfort":** the same flight with the best-rated, highest-star hotel your budget allows. (Decision #42: capped by your budget.)
- **Hotel class is read from your words.** "luxury" means 4★ or more, "5-star" means 5★, and "cheap" means any class. Wishes the search can't check yet ("boutique", "quiet") show up as notes instead of being dropped silently.
- **"Why only N plans" is right under the title** with the counts, replacing small notes that sat two screens down.
- **Fewer taps.** The "Your trip" screen is skipped when there's nothing to confirm, and answering the last question starts the search. Your Lisbon trip went from 3 taps to 2.
- **Plain words.** "Cheapest good" became "Lowest price", along with similar wording fixes.
- **Results:** your Lisbon trip went from 1 plan to 2 (a 4★ for $2,627 and a 5★ rated 9.8 for $3,119). The simple Lisbon trip went from 2 plans to 3. The Osaka trip still got 0 plans (that's iteration 2).
- **Quality:** 144 of 144 tests pass. The PM accepted all 12 acceptance criteria. Cost was about $0.01.
- **Also set up:** the improvement loop itself, Node on your Mac for local tests (#43), and permission for the PL to push (#44).
