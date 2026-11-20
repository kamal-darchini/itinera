# Itinera: what changed, iteration by iteration

_Owner: PL. One short entry per iteration, in plain words, newest first. The scored numbers are in `docs/loop-log.md`._

## Iteration 2 (in build, started 2026-11-19)
**Goal:** the Osaka family trip (T3) gets plans instead of a dead end, and the app is easier to use on a phone.
- **"If possible" wishes are soft.** Wording like "nonstop if possible", "ideally" or "prefer" becomes a preference. When nothing fits, the search falls back and says so: "No nonstop flights on this route for your dates; showing flights with 1 stop."
- **No more dead ends.** When nothing passes, the page names the real reason and offers one-tap fixes, including a single tap that relaxes two things together (e.g. longer connections and any departure hour). The plan then warns about what was relaxed. (Decision #45.)
- **Clearer wording.** The hotel chip repeats your word ("Luxury: 4★ or more"). The reason line names the place ("no stay is 10 min closer to Chiado") and adds a price limit only when that limit actually ruled a plan out.
- **Phone fixes.** "How we pick" is visible on every screen size, your trip's chips show on the Searching and Plans screens, and every button is at least 44 px tall (this closes the old tap-target issue D-13).
- **Being checked:** why Ignav returned only 1 flight for Boston → Osaka.
- **Status:** the Engineer is building. Deploy, the T1–T3 test trips and the push come next.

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
