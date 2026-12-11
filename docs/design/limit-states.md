# Limit and failure states (roadmap #6, #127)

**Summary.** Each limit or failure a traveler can hit now uses one pattern, in one voice. Code: `src/curation/limits.js`, tests: `tests/limit-states.test.js`. Every state has four parts, always in this order:

1. **What happened**: one plain sentence, weight 500. No codes, no "Error".
2. **What still works**: the trip, Your trips, the sample, the page or the chat, whichever is true here (ash).
3. **When it resets**: only for a daily limit. It is given in the traveler's own clock ("Searches reset today at 4:00 PM.", "tomorrow at 9:00 AM" from Tokyo), worked out in the browser from midnight UTC (ink).
4. **One action**, and only if it can work now. Try again appears only where trying again can succeed. A limit's action leads somewhere that still works.

**Layout.** No card and no icon. A 2 px terra rule on the left, the title, two quiet lines, then one small button. It sits in the page's status section under the trip summary, and inside the chat in the reply's place. `role="alert"` for a failure with Try again, `role="status"` for a limit. Max width 560 px, tokens only, the same in light and dark.

**Chat line.** When the page shows a state, the chat says it once in short form: the title, the reset, and what to say next ("Say "try again" to search once more, or what to change.").

## The states

| # | Trigger | Today (quoted) | Designed: what happened · still works · resets · action | Where |
|---|---|---|---|---|
| 1 | Own search cap (member, 3/day) | "No more searches today." + "You've used your 3 searches for today. They reset at midnight UTC (4 pm Pacific, 5 pm in summer); your trip stays here until then." | **You've used today's searches.** · Your trip stays as it is. Your trips still open, and the chat can still change the trip. · Searches reset today at 4:00 PM. · **Open Your trips →** | page status + chat |
| 2 | Guest search cap (5/day) | "No more searches today." + "This guest login has used today's searches. It resets at midnight UTC; the sample trips stay open, with nothing to search." | **This guest login has used today's searches.** · The sample trip and Your trips still open, and the chat can still change the trip. · Searches reset … · **Open the sample trip →** | page + chat |
| 3 | Itinera's daily search cap (100) or a provider cap | "No more searches today." + "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." / "… This trip needs 3 flight searches; try again tomorrow." | **Itinera has reached today's search limit.** · as #1 · Searches reset … · **Open Your trips →** | page + chat |
| 4 | Kill switch (searches off) | "Searches are paused. Searches are paused." (the title and the server line said the same thing twice) | **Searches are paused for now.** · Your trip stays as it is, and Your trips still open. · (no clock: we can't promise when) · **Open Your trips →** | page + chat |
| 5 | Versions: own cap or Itinera's daily cap | "Sep 28 – Oct 5: Today's limit for versions is reached; it resets at midnight UTC. The trip on screen is unchanged." | **Itinera has reached today's limit for versions.** / **You've used today's versions.** · The versions on screen stay side by side. · Versions reset … · (no button: the board is the next step) | chat line by the tile |
| 6 | Versions: 4 per trip, 2 at once | "This trip has 4 versions already. Drop one to add another." | unchanged (it already names the action) | chat |
| 7 | Own chat cap (40/day) | "You've used today's chat messages." / "Your messages reset at 4 pm Pacific (5 pm in summer)." / "Your trip is still here: pick flights and hotels on the page as before." | **You've used today's chat messages.** · Everything on the page still works: pick flights and hotels, compare versions and book. · Messages reset today at 4:00 PM. · (none: the page is the action) | chat |
| 8 | Itinera's chat or AI budget cap | "No more messages today." … / "The assistant has reached today's spending limit." / "It's back at 4 pm Pacific (5 pm in summer)." | **The chat has reached today's limit.** · as #7 · The chat resets … · none. The traveler gets one message; "spending" was our problem, not theirs. | chat |
| 9 | Kill switch or no AI key (chat) | "The assistant is switched off for now." + "Everything on the page still works: …" | **The assistant is off for now.** · Everything on the page still works … · none | chat |
| 10 | Chat: the AI didn't answer (403, 5xx, client timeout) | "I can't reach the AI right now. Your trip is safe; try again in a minute." + Try again | **The assistant didn't answer.** · Your trip is safe. Try again sends your message once more. · **Try again** (it resends: it can work) | chat |
| 11 | Chat: network lost | "We couldn't reach Itinera. Check your connection, then try again." + Try again | **You're offline.** (if the browser knows) or **We couldn't reach Itinera.** · Check your connection. Your trip is safe; Try again sends your message once more. · **Try again** | chat |
| 12 | A provider didn't answer (no plan) | status line only: "Part of this search didn't load. Hotels in Lisbon didn't load from LiteAPI. Please try again in a minute." (no button on the page) | **Part of this search didn't load.** · Hotels in Lisbon didn't load from LiteAPI. · Your trip stays as it is; nothing you entered is lost. · **Search again →** | page + chat |
| 13 | Flights timed out, no plan (`search_failed`) | AI's own question (STUCK-1) + "Try again →" and "Search flights to <city> →" | unchanged. It already follows the pattern: a title ("We couldn't finish this search"), the AI's line, and one main action plus the other airport. | plans section |
| 14 | No flights at all (`no_flights`) | the AI asks about another airport (NOAIR-2) | unchanged (a question, not a failure) | chat + popup |
| 15 | The run passed 240 s | "This search took too long. We stopped waiting after 4 minutes. The flight and hotel sites may be busy." (no button on the page) | **This search ran past 4 minutes, so we stopped it.** · Your trip stays as it is. The flight and hotel sites may be busy; a second try often works. · **Search again →** | page + chat |
| 16 | Stream dropped before the run had an id, or a raw server error | "We couldn't finish this search. The search stopped answering. Please try again." | **We couldn't finish this search.** · The search stopped answering. · Your trip stays as it is … · **Search again →** (raw codes are still replaced by "The search stopped before it finished.") | page + chat |
| 17 | Connection lost during a search | "We couldn't reach Itinera. Your connection may have dropped before the search finished." | **You're offline.** / **We couldn't reach Itinera.** · The connection dropped before the search finished. · Your trip and your words are kept on this device. · **Try again →** | page + chat |
| 18 | The trip can't be searched as written (dates, party, place) | named messages that say "under Edit trip". The one page has no Edit trip. | the named title (e.g. "These dates don't work for a search.") · the named reason · Everything else in your trip stays as it is. · **Change the trip →** (opens the chat) | page + chat |
| 19 | Cached-fare fallback (live fares down, saved prices used) | price labels: "saved price, not confirmed" (rev 00272) and the fare caution under the total | unchanged. The facts are on each price, where the traveler looks. | prices |
| 20 | Place lookup failing | "We couldn't find X on our map yet. Check the spelling, or name the nearest city with an airport." | unchanged (says what happened and what to do) | trip summary |
| 21 | Cabin check: own cap or provider cap | own cap: the server's member line; provider: "… so Premium economy can't be priced. Try again tomorrow." | own cap: the server line, with the reset in the traveler's clock. Provider: "… It resets at midnight UTC (4 pm Pacific, 5 pm in summer)." This is shown in the traveler's clock where the page draws it. | flight card + chat |
| 22 | Moving nights between cities: provider cap | "… so the nights can't be moved. Try again tomorrow." | "… It resets today at 4:00 PM." (traveler's clock) | split control |
| 23 | Live booking link: daily limit | "Today's limit for live links is reached. Try again tomorrow." | "… It resets at midnight UTC (4 pm Pacific, 5 pm in summer)." This is a server page with no browser clock. | /api/go page |
| 24 | Sign-in expired (30 days, or removed) | a silent jump to the sign-in page: "Sign in to plan your trips." | the page sends `?ended=1`; the sign-in page says **Your sign-in has ended.** Your trip and chat are kept on this device; you come back to this page after you sign in. · **Sign in** (the form) | sign-in page |

## Rules this keeps
- Never "Try again" where it would be refused again (#1–#9, #18 have none).
- Never raw codes (`travelerMessage` still screens every server line).
- The reset is a fact (midnight UTC), shown in the traveler's own clock. Nothing on the clock is promised for the kill switch.
- One action. A limit's action goes somewhere that works (Your trips, the sample). A failure's action is the one retry.

## Left for later
- The sign-in screen is being rebuilt (Google sign-in). The new screen should keep the `ended=1` line: `LIMIT_COPY.signin` in `src/curation/limits.js`.
- The classic flow (rollback only) still uses its own failbox with title, message and help. It now gets the same titles.
