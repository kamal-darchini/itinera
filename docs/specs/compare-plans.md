# Compare plans: versions of a trip

_Owner: PM (designer's eye), for Kamal and the PL. 2026-11-22. Status: **proposal, waits for Kamal** (cost in §5, questions in §7). Mock at 1280: `docs/design/compare-plans-mock.html` (static, sample figures). Builds on `docs/design/one-page.md`, `docs/design/ai-owned-page.md` (#96), `docs/specs/ask-itinera.md` (G1, #93, #94), #57/#58, #64, #85, #95, and parts that already exist: nearby dates (`lib/nearby-dates.ts`, cached fares), the 3 h result cache, Your trips' two-trip compare (`src/ui/trips.js compareTrips`)._

Kamal: "compare dates … same plan the week after, or same dates another destination … that's how people plan their trips, play with dates, maybe even destinations, and compare across the plans."

**Update (UX-2, 2026-11-22, decision #102).** (1) Kamal: "changing locations starts a totally new search. AI should ask if user wants to compare, and if yes, keep the new search (although the destinations are different) in the compare format." Another place (a destination, a city of a 2-city trip, or where they fly from) is a version when their words say compare ("what about Barcelona too?"), a replacement when they say replace ("instead of Lisbon, let's do Barcelona"), and otherwise the chat asks one short question first ("Compare Barcelona with your Lisbon trip, or replace it?") with two reply buttons, Compare and Replace, changing nothing. Places are now allowed on 2-city trips too: another city pair, one city instead of two, or another home city; the board keeps its rows aligned (a Place row; each city's hotel, nights and cancellation named; a cell that doesn't apply says "—"). Still a proposal and one typed or tapped yes before the paid search, ≤ 4 versions a trip, one row in Your trips. (2) Kamal: "when user directs AI to search for new dates, AI opens a calendar for user to visualize the dates": a proposal that moves the dates (a version, or the trip's own dates) shows them on a small calendar under the reply (the trip in grey, the new dates in ink, the days you fly circled, the hotel nights marked), where the traveler can move them before the yes ("Yes, add it →" is a tapped yes). Places get no calendar (their dates don't move). (3) A follow-up joins the versions still waiting for a yes ("…and the week after too": one proposal of both).

## The idea in four lines
1. Every "what if" becomes a **version** of the same trip: other dates, another length, another place. (We say "version" because "plan" already means the three plans and Your plan.)
2. Versions start in the chat. The AI turns the words into the change, says it, and searches only after a typed yes.
3. Versions sit as tiles between the trip summary and the steps. **Side by side** unfolds the tiles into a board. Pick a column, or say which, to carry on with that version.
4. Each version is a normal search (cost in §5) kept with the trip: one row in Your trips, one conversation.

## 1 · The traveler's jobs
| Job | They say | The AI makes (and says) |
|---|---|---|
| Move both ends | "what if we leave 3 days earlier and come back 3 days earlier?" | Sep 28 – Oct 5, 7 nights |
| Move one end / length | "come back 2 days later", "10 nights instead" | Oct 1 – 10, 9 nights |
| Week after / before | "same plan the week after" | Oct 8 – 15 |
| Same dates, other place | "and Barcelona instead?" | Barcelona · Oct 1 – 8 |
| Several at once | "compare the week before and the week after" | 2 versions, one yes |
| See what changes | "side by side", "which is cheaper?" | the board, plus 1–2 sentences on the trade-off |
| Choose | clicks a column or tile, "go with the earlier dates" | the page carries on with that version |

"A few days" is the AI's to read (#57). It says what it took ("3 days earlier: Sep 28 – Oct 5") and the traveler corrects it in words. Code checks the dates are possible: in the future, a return after the departure, within the search horizon.

## 2 · How a version starts
- **By chat (the main way).** The chat proposes, as today's `propose_brief_change` does, and the proposal names each version and what it takes: "Two new searches, next to this plan: Tue Sep 28 – Tue Oct 5, and the week after, Fri Oct 8 – Fri Oct 15. Search both?" Under it, the code-made line reads "2 new searches · 96 left today". A typed yes runs them (G1), and one yes covers a named batch of up to 3. The version on screen stays usable while the others search. Their progress shows in their tiles and in the chat's progress turn, never over the page.
- **Add or replace?** The AI reads the words. "What if / and / compare / also" adds a version. "Change it to / make it" replaces, as today (the old run stays reachable by undo). When it is unclear, it adds: nothing is lost, and "drop it" removes it (Q3). **UX-2 (#102):** for another place, when it is unclear, the AI asks first ("Compare X with your Y trip, or replace it?", reply buttons Compare / Replace).
- **The AI offers, it never spends.** The AI may offer once per trip, after the plans land, at most 2 versions in one sentence. It offers when the traveler's words leave room: a date window it read ("late Feb or early March"), dates they didn't type, or places named as alternatives ("Lisbon or Barcelona"). The evidence is the free cached fares (Aviasales, up to 48 h old, economy, 1 city): "Fares from Sep 28 look about $240 lower for two (cached). Want me to price Sep 28 – Oct 5 next to this one?" It offers only what the evidence supports and the words allow, and a no is remembered. In phase 1, today's nearby-dates offer (±2 days) becomes "add a version" instead of a replacement. Wider offers come in phase 2.
- **Nothing on the page starts a version:** no "+", no date picker. A version is a request with meaning ("3 days earlier"), and words carry that better than a form. Once there are 2 or more versions, the page gains exactly **two controls**: the tiles (one radio group, one Tab stop, arrows move) and one text control, **Side by side / Close**. Removing, reordering, renaming and re-pricing are chat only, and `act` sees the tiles. A traveler who never compares sees no new control.

## 3 · How the comparison looks
| | A · Tiles strip | B · Side-by-side board | C · Price calendar |
|---|---|---|---|
| What | 2–4 compact tiles above the steps: label, total, change against the version on screen, one code-built line of what differs. A click switches the whole page | 2–4 columns with aligned rows. What differs is in ink, what is the same is grey, and the best in each row has a quiet mark | ±7 departure days with cached "about $" flight fares. Picking one makes the chat propose it |
| Good | always there, glanceable | the real decision, everything aligned | finds cheap days before any spend |
| Weak | shallow (one line) | takes the page while open | flights only, cached, 1-city economy, many controls |

**Recommendation: A and B as one surface. The strip is the folded board.** Side by side unfolds each tile downward into its column: the tile becomes the column head (FLIP, 320 ms) and the rows fade in under it. Choosing a column folds the board back into that version's steps. While the board is open, the steps bar and the total bar step aside (one decision at a time) and Home stays. C is phase 2: an on-demand section the chat opens ("show me cheaper days around then"), grown from today's nearby-dates section.

```
1280 · folded, after choosing Sep 28 – Oct 5                              chat 400 px (unchanged)
┌──────────────────────────────────────────────────────────────────────┬────────────────────────────┐
│ ● Itinera                                                            │ Itinera                    │
│ Seattle → Lisbon · Sep 28 – Oct 5 · 7 nights · 2 adults · ≈$4k       │                            │
│ ╔════════════╗ ╭────────────╮ ╭────────────╮ ╭────────────╮          │      go with the earlier   │
│ ║Sep 28–Oct 5║ │Oct 1 – 8   │ │Oct 8 – 15  │ │Barcelona   │  Side by │                     dates  │
│ ║$2,286      ║ │$2,598 +312 │ │$2,864 +578 │ │$2,374  +88 │  side    │ AI  You're on Sep 28 –     │
│ ║On screen   ║ │same flights│ │Air France  │ │new hotel   │          │ Oct 5 now. I kept Casa     │
│ ╚════════════╝ ╰────────────╯ ╰────────────╯ ╰────────────╯          │ Graça and the same Air     │
│ 1 Flights Air Canada  2 Lisbon hotel Casa Graça  3 Your plan  ……     │ Canada flights, so your    │
│ ──────────────────────────────────────────────────────────────────── │ plan is $312 less.         │
│ Seattle to Lisbon, Sep 28 – Oct 5                                    │                            │
│ Kept your hotel and flights: Casa Graça, same Air Canada times       │                            │
│ … journey · flights · stay · costs (as today)                        │ ┌────────────────────────┐ │
│ $2,286 for two · $1,143 each                               Book →    │ │ Say it in your words… ↑│ │
└──────────────────────────────────────────────────────────────────────┴────────────────────────────┘
1280 · unfolded (Side by side): the tiles are the column heads (one radio group)
┌──────────────────────────────────────────────────────────────────────┐
│ ⌂ Home │ Side by side · 4 versions of this trip                Close │
│ ◉ Oct 1 – 8      ○ Sep 28 – Oct 5  ○ Oct 8 – 15     ○ Barcelona      │
│   On screen        3 days earlier    the week after   same dates     │
│ Total for 2                                                          │
│ $2,598           $2,286  −$312     $2,864  +$266    $2,374  −$224    │
│ $1,299 each      • Lowest          $1,432 each      $1,187 each      │
│ Dates · Flights · Hotel · Flights·hotel · Cancellation · Checked     │
│ (one labelled row each; same as on screen in grey, best marked)      │
│ Same in all: 2 adults · Economy · bags estimated                     │
└──────────────────────────────────────────────────────────────────────┘
```

**Code fixes (always the same):**
- Every figure comes from that version's own data.
- The change is shown against the version on screen: + in terra, − in ink (as the trade-off line).
- Each column is the plan you'd get by switching: your picks where they still fit, otherwise that version's Recommended, with its basis named ("Your picks, moved", "Recommended").
- Every version is on the board; none is hidden.
- The best in each row is marked by code: lowest total, shortest flights, fewest stops, top rated, closest.
- No sideways scroll at 1280 or 1520 with 4 versions and the chat docked.

**The AI arranges (checked as in #96):**
- The row order for this traveler: a family sees arrival times and layovers first, a tight budget sees the total first.
- Which identical rows fold into "Same in all".
- The tile order: by date by default, places after.
- The one or two sentences in the chat.

**Back, remove, choose:**
- **Close** (or Esc, Back, "close") folds the board to the version you were on.
- **Choose** a column head or tile by click, arrows and Enter, or words. The page switches from that version's snapshot (0 calls) and keeps the picks that still fit. If the same hotel is there, it is kept. If the same flight numbers fly on the new dates, they are kept. Otherwise you get that version's Recommended, which the AI already fits to the traveler's words. The status line says once what was kept, and the steps resume at the first step whose pick didn't carry over (else Your plan).
- **Remove** by chat: "drop the week after". It can be undone, and one version always stays.
- Book uses the version on screen, which is the trip's chosen version.

## 4 · Saving
- **One trip, many versions.** Each version is its own run, with its own snapshot and `#/trip/<run>` route as today, linked to the trip's first run. Each trip gets a small owner-only versions record beside the chat thread in `run_results` (no new resource). The board's route is `#/trip/<run>/compare`, so Back closes it.
- **Your trips** shows one row per trip: "3 versions · Sep 28 – Oct 5 chosen · $2,286". Opening it shows the chosen version with its strip. The two-trip compare stays, for different trips.
- **Chat:** one thread per trip, keyed by its first run, across all versions (#95 extended).
- **Share link:** the version on screen, plan only, as today (no strip, no board). Sharing the board is phase 2 (Q4).
- **Switching and reopening are free:** snapshots, plus the 3 h result cache when the same version is asked again.

## 5 · Cost and limits
Each version is a normal search of the changed trip. It needs no new reading, because the change is code-applied from the proposal.

| Per version | Ignav | LiteAPI | Anthropic | At most |
|---|---|---|---|---|
| 1 city | ≈ 1 call, $0.002* | ≈ 10–13 calls, no fee | ≈ $0.003–0.005 (proposal, yes, verdict; layout and arrangement when opened) | **≈ $0.007** |
| 2 cities | ≈ 3 calls, $0.006* | ≈ 13 calls, no fee | ≈ $0.005 | **≈ $0.011** |

\*Ignav costs $0.002 a call once the first 1,000 free calls are used (#85). A trip with 3 extra versions costs ≈ $0.02 (1 city) to $0.035 (2 cities). A version in a city we have never seen adds ≈ $0.0005 once, ever.

**Keeping it down:**
1. A typed yes before any paid run. One yes covers a named batch of up to 3. The proposal states the cost in searches, not dollars.
2. Free switching: snapshots, plus the result cache.
3. Free previews: cached Aviasales month fares (one call covers every date in a month pair; no fee; 300 calls/day cap). They show date shifts as "about $X for flights, cached" and they choose the AI's offers. Never a plan total. 1-city economy only (Q2).
4. The AI layout and arrangement run when a version is first opened, not when it lands on the board. That saves ≈ $0.002 per version never opened.
5. **Limits:** at most 4 versions per trip (4 columns fit at 1280) and at most 2 version searches running at once. Versions count in today's caps (100 searches/day, 200 Ignav calls/day, Anthropic $2/day and $50/month), and a new `ITINERA_VERSIONS_PER_DAY` = 30 stops versions from using up first searches. No cap is raised; at 30 versions a day, the worst case is ≈ $0.33/day.

"Flights first, hotels only if the flights look good" doesn't save money: hotels have no fee, and the flights are the paid part. It isn't worth the extra step.

**Needs Kamal's OK:** versions as paid searches at all, because they mean more searches per trip (Q1). Everything else keeps spend the same or lowers it. While building, tests use fixtures only. Each deploy's live check is 1 trip + 1 version (2 searches, #64), ≈ $0.015.

## 6 · Phasing
**Phase 1 (≈ 2 builds, desktop 1280–1520):**
- Versions started by chat: dates (both ends, one end, length, week before or after) and same dates in another place (1 city; on 2 cities, dates only; **UX-2, #102: on 2 cities another city pair, one city, or another home city too**). Batches of up to 3 run on one yes.
- The strip and the board: choose, close, remove by chat, carry-over of picks, and the 4 tile states (mock).
- Nearby-dates offers add a version.
- Saving: the trip with its versions, one row in Your trips, one thread; the share link opens the version on screen.
- The limits and the lazy layout above.

**Phase 2:**
- AI offers beyond ±2 days: the week before or after, and places the traveler named as alternatives, from cached fares and the reading.
- The price calendar section.
- Sharing the board.
- 2-city structure as versions: another city, the order, the nights split. (Another city or pair, and another home city: done in UX-2, #102; the nights split and the order are still to come.)
- "Check prices again" for all versions at once (asks first; N searches).

**Acceptance (phase 1; stubbed model and fixtures unless said):**
- **AC-V1** "What if we leave 3 days earlier and come back 3 days earlier?" on a 1-city trip gives one proposal that names Sep 28 – Oct 5 and "1 new search". There are 0 `POST /api/search` calls before the yes.
- **AC-V2** A typed yes runs exactly one search with the shifted brief. The version on screen stays usable, and the strip appears at the yes with the new tile searching. Afterwards that tile shows the party total, the change and one line of what differs. CLS ≤ 0.02 at 1280 and 1520 while it lands.
- **AC-V3** "Compare the week before and the week after" gives one proposal with 2 versions. One yes runs 2 searches, at most 2 at once.
- **AC-V4** A 5th version, or one past `ITINERA_VERSIONS_PER_DAY`, is refused in words (it names which version to drop) and spends nothing.
- **AC-V5** Tile and board figures match each version's data (the facts check). The change is against the version on screen. Each version's best-in-row marks match code's own ranking.
- **AC-V6** Choosing by click, by arrows and Enter, or by words ("go with the earlier dates") gives the same page and URL `#/trip/<run>`, with 0 provider calls. Back returns.
- **AC-V7** The board shows 2–4 aligned columns with no sideways scroll at 1280 and 1520 with the chat docked. Identical rows fold into "Same in all". Close, Esc and Back fold it to the version on screen.
- **AC-V8** Carry-over: the same hotel id in the new results is kept, and the same flight numbers on the new dates are kept. Otherwise that version's Recommended is used. The status line says what was kept, and the steps resume at the first step that changed.
- **AC-V9** "Drop the week after" removes it, undo restores it, and the last version can't be removed.
- **AC-V10** Your trips shows one row per trip with its count of versions. Reopening shows the chosen version with its strip, and the chat thread is one per trip after a reload.
- **AC-V11** A share link opens its version's plan only, with no strip and no board.
- **AC-V12** Cost spy: a version makes the same provider calls as a normal search of that brief, and layout and arrangement run only when the version is opened. Asking again for a version searched within 3 h makes 0 calls.
- **AC-V13** A yes to the nearby-dates offer adds a version instead of replacing the trip.
- **AC-V14** Visible controls: 0 new controls with one version; with 2 or more, exactly the tile radio group plus Side by side / Close. Reduced motion means no FLIP.
- **AC-V15** Chat evals, at least 12 phrasings to the right tool and patch, including the §1 rows plus "change it to Sep 28" (replace, not add), "side by side", "which is cheaper?" and "drop Barcelona".

## 7 · Open questions for Kamal
1. **May a version run a normal paid search?** That is ≈ $0.007 per 1-city version and ≈ $0.011 per 2-city version at most, after a typed yes, with at most 4 versions per trip and 30 versions a day, all inside today's caps (nothing raised). **Recommend: yes.**
2. **Free cached fares as previews?** Show date shifts as "about $X for flights (cached, up to 48 h)" before any paid search, and let them choose the AI's offers. 1-city economy only, never a plan total. **Recommend: yes.** The price calendar waits for phase 2.
3. **"What if" adds, "change it to" replaces?** The AI reads which one the words mean, and adds when unclear. The alternative is that every new search on a trip becomes a version. **Recommend: the AI reads it, and adds when unclear.**
4. **Share link = the version on screen only** (plan only, as today), with sharing the board in phase 2? **Recommend: yes.**
