# Polish 3: waiting, speed and failures

_Engineer · 2026-11-20 · Sample data and stubs only: no paid calls, nothing deployed._

Screenshots are in the session scratchpad, under `ui-audit/p3/`, named `<case>-<width>-<theme>.png`. Cases: `search`, `search-mc`, `fail-provider`, `fail-provider-mc`, `fail-timeout`, `fail-cap`, `plans-mc`, `late`. The Polish 2 screens were re-checked in `ui-audit/p3-reg/`.

## 1. Plans don't wait for the AI layout

**Server** (`lib/orchestrator.ts`):
- The `result` event goes out as soon as the plans are built, in the default layout.
- The Haiku layout call (`layoutAfterResult`) runs after that. When it returns a checked layout, it sends a second event, `{type:"layout", run_id, layout, result}`. That `result` carries the same plans re-chosen by `applyLayoutChoice`.
- A failed or missing layout sends nothing, and the plans stand as sent.
- `layoutAfterResult` never throws.
- The layout is still asked for only with `ITINERA_AI_LAYOUT` or `layout: 'ai'`, and only while paid calls are on (AP1 unchanged).

**Run log:** a new `result_ms` field records the time to the plans. `ms` is still the whole run, and `layout` is the same record as before (source, plan, ms, usd, reason).

**Page:**
- `backend-remote.js` returns the plans at once and keeps reading the stream. `readLayout()` hands a layout event to `opts.onLayout`.
- `applyLateLayout()` applies it only if all of these hold:
  - the traveler is still on Plans;
  - they haven't scrolled more than 24 px, tapped, pressed a key or used the wheel;
  - nothing was swapped.
- When it applies, the stage cross-fades: 90 ms out, then 110 ms back in. That is 200 ms in all, and instant with reduced motion. Focus stays on the title, and screen readers hear "Plans arranged for your trip."
- In every other case the default order stays.

**Prototype check:** `?latelayout=1` sends a stay-led layout 1.5 s after the plans.
- Untouched: the rows go from "Total / Why / Flight / Bags" to "Stay / Hotel class / Reviews / Total".
- Scrolled first: the order is unchanged.
- 2-city: the rows go to "Stay in Lisbon / Stay in Porto / …".

## 2. The Searching screen
- **Steps are a calm list.** Each row has a state mark: a hairline ring while waiting, a turning arc while working (a still arc with reduced motion), a filled check when done, a terra "!" when failed, and a dash when skipped.
- **Each step has its own short line** (`searchStepLine`):
  - waiting: "Waiting";
  - working: "Searching flights on Ignav…" or "Found 12 flights so far…";
  - done: "Checked 43 flights · 7 fit" or "3 plans";
  - failed: the source's note, for example "LiteAPI didn't respond.".
  - R22 notes follow after a "·".
- **An honest time hint** (`searchTimeHint`): "Usually about 20 seconds." for a live 1-city search (from the run log), "Usually under a minute: we search each flight and each city." for a live 2-city search, and "Sample data, so this takes a few seconds." for sample data.
- **No layout jump:**
  - Every row reserves two text lines from the start.
  - On a live search, the live-check row is there from the start. If the check never runs, the row reads "Not run this time" instead of appearing late.
  - Measured: the skeleton's top doesn't move during a search (713 px in every sample).
- **A skeleton of the Plans comparison** sits under the steps: a label column plus 3 plan columns at 1280 px and 2 at 400 px, with a slow opacity pulse (none with reduced motion).
- **2-city:** one row per part (flight to Lisbon, stays in Lisbon, flight to Porto, stays in Porto, flight home). The server now marks a leg done as soon as it answers ("Found 9 flights"), and a city done or failed as soon as its stays load or fail. The final done event still carries both counts (the Engineer B contract; test updated to check the last one).
- **Small fix:** the sample "Set aside …" note no longer lowercases place names ("chiado" → "Chiado").

## 3. Failure states
`searchFailure()` maps each case to a designed block (`role="alert"`, focus on its title), with the steps as they stood under "Where the search stopped":

| Kind | Title | Message | Actions |
|---|---|---|---|
| provider | Part of this search didn't load. | The source's own line, e.g. "Hotels in Porto didn't load from LiteAPI. Please try again in a minute." | **Try again →** (re-runs the same brief) · Edit trip |
| timeout | This search took too long. | "We stopped waiting after 90 seconds. The flight and hotel sites may be busy." (since round 5: "after 4 minutes") | **Try again →** · Edit trip |
| cap | No more searches today. | "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." | **Edit trip →** only (Try again would be refused); no step list |
| other | We couldn't finish this search. | The error | **Try again →** · Edit trip |

**Copy note for the PL.** The brief said "resets at midnight Pacific", but the cost guard's day is UTC (`dayKey` = `toISOString().slice(0, 10)`). So the honest copy is "midnight UTC (4 pm Pacific, 5 pm in summer)". If you want the reset at midnight Pacific instead, that's a one-line change to `dayKey`.

**Prototype check:** `?fail=provider|timeout|cap` fails the first search once. Try again then succeeds and lands on Plans; all 4 widths and themes were checked.

## 4. 2-city trips get the AI layout
`runMultiSearch` makes the same single Haiku call, after the plans. `layoutInput` has a 2-city branch: per plan, the flights per leg (airline, stops, time, overnight) and the stays per city (name, class, distance, reviews, nights, free cancellation). The 2-city row ids (`flight:i`, `between`, `stay:i`) were already in the layout library.
- 2-city plans have no candidate pool, so `alternatives` is a no-op there.
- Fixed a bug found on the way: the Plans "lead" line called the 1-city `whyText` on a 2-city plan. It now uses `multiWhy`.

## Tests
- New in `tests/phase1/ai-pages.test.ts`:
  - the events go `result` then `layout`, and the first result has no layout; `result_ms` ≤ `ms`;
  - a failed layout call sends no event.
- New in `tests/phase1/loop7.test.ts`: a 2-city search with an AI layout. Plans first, one Haiku call with 3 legs and 2 cities, the 2-city rows ordered, and the run log has `source: ai`.
- New `tests/polish3.test.js` covers:
  - the step lines and the time hints;
  - the failure kinds and their actions;
  - the steps markup with its reserved line;
  - `readLayout` (split chunks, junk ignored);
  - the late-layout guard and timing.
- Updated:
  - `orchestrator.test.ts`: the daily-cap copy;
  - `ai-pages.test.ts`: the `search()` helper reads the layout event;
  - `loop7.test.ts` (AC96): each part's last done event has both counts.

`npm test`: **369 pass, 0 fail**, both normally and the image-build way. `tsc --noEmit` is clean. Across all screens: no console errors and no sideways scroll at 400 or 1280 px, light or dark.
