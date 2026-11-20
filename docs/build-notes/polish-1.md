# Polish 1: build notes

_Engineer · 2026-11-20 · Spec: `docs/design/polish-1.md` §4, items 1–12 · Sample data only, no paid calls, nothing deployed._

## What's built

| # | Item | Where | Note |
|---|---|---|---|
| 1 | P1-2 bundle | `scripts/build.mjs`, `src/curation/options.js`, `tests/build-prototype.test.js` | `options.js` added after `pick.js`. Clashing helpers renamed: `starsOf`, `scoreOf` and `comfortOrder` became `optStarsOf`, `optScoreOf` and `optComfortOrder`. The build now also fails if any module imports a file that isn't in `MODULES` or is listed after it, which is the bug class that broke three times. A new test runs the real build into a temp file and fails on a non-zero exit. |
| 2 | P1-1 Book | `styles.css`, `app.js` `wireBook()` (shared by 1-city and 2-city) | The drawer sticks above the plan bar (`--pbar-h` is measured on open). Focus moves to `#book .lead` (`tabindex="-1"`), and Esc closes the drawer and returns focus to the button. Labels are "Book →" / "Close". |
| 3 | Tokens | `styles.css` top | The §2 block, pasted as written. The old dark line is replaced. All new rules use tokens. |
| 4 | P1-3 no-plan | `present.js` `deadEndLine`, `app.js` | Primary "Edit trip →" button. New copy: "Nothing we found fits every check. Change the dates, the airport or a preference and we'll search again." **One deviation, to keep R25 (AC59):** a stay dead end says "Change the dates or a stay wish and we'll search again." (no airport advice for stays). A 2-city part keeps "…we found in Porto…". |
| 5 | P1-4 + P1-15 chips | `styles.css` | Said chips use `--fill` (dark included). Guessed chips get a `--line-strong` outline. On the wide rail the chip is inline-block, so "guessed" follows the words. The Assumed line is left-aligned and full width. |
| 6 | P1-5 + P1-22 | `styles.css` | 48 px gutter, ghost rail hidden (≥ 981 px only). R13 is a plain caption with the same words. |
| 7 | P1-6 stay sheet | `present.js` `stayFacts`, `styles.css` | 4 groups, 2 × 2 from 760 px, sentence-case heads. "Stay" is renamed "Name" and "Cancellation" is renamed "Free cancellation" (values: "Until Sep 25" / "Yes" / "No"). |
| 8 | P1-7 + P1-8 flight line | `app.js`, `styles.css` | `.fsum` is no longer rendered (the `flightSummaryLines` / `multiFlightSummary` functions stay, with their tests). Nodes and layovers are quiet. Durations sit in `.nw`. `.tl` uses tabular numbers. |
| 9 | P1-9 accent | `app.js` `noteInfo()`, `styles.css` | Ink hover. "Pick exact dates" is a link. Ash dot on info notes (`stay_shorter`, `multi_one_way`, `multi_between`, `repicked`, "Ranked on estimated prices"). Ash `.tagc`. Ink sample-bar label. |
| 10 | P1-10 fare facts | `styles.css` | 2 columns on phones. `.ext` is a block-level flex link; 44 px kept on coarse pointers and ≤ 980 px. |
| 11 | P1-14 + P1-16 | `app.js` `renderTrip`, `styles.css` | "More options" / "Fewer options" with a turning chevron, placed above `#moreBox`. The On/Off text is gone; only "assumed for a week or more" shows, as a subline. The select is styled (CSS-gradient chevron, because the build's host guard rejects an SVG `xmlns` URL). Week rows align with the question. The empty sheet foot is gone while a question is open. |
| 12 | P1-13 + P1-18 + P1-19 | `styles.css`, `app.js` | `:active` scale and token durations. Popovers fade in over 160 ms (`--sheet-2`, `--shadow-3`). How we pick uses a fixed 180 px first column (≥ 641 px) and shows "6:00 am" via `fmtTime`. In Closest flights, times and durations are `.nw` and the link column is left-aligned. |

## Tests changed (only where the doc changes the markup or copy)
- `tests/r62.test.js`: the stay groups are now the 4 new ones, with labels mapped back to the old headers (Name→Stay, Free cancellation→Cancellation). The flight section asserts there is no `fsum`.
- `tests/loop6.test.js`: the `.fsum` CSS assertion became "no `fsum` on the page".
- `tests/loop2.test.js`, `tests/loop4.test.js` (AC59), `tests/loop7.test.js`: the new dead-end copy.
- New: `tests/build-prototype.test.js`.

`npm test`: **360 pass, 0 fail**, both normally and in a copy without `.git`, `docs`, `agents`, `dist` (the image-build way).

## Check (headless Chrome, `dist/itinera-prototype.html`)
Shots are in the scratchpad `ui-audit/after/`: Lisbon at 400/1280 light/dark (home, trip with More open, plans, plan, Book), Osaka no-plan at 400/1280 light/dark, and the 2-city trip (`?multicity=1`) plan + Book at 400 light, 1280 light and 1280 dark.
- All three cases reach their result; no "is not defined".
- Book: after a tap from the top of the page, the drawer sits right above the bar (1280: y 503–791 of 900; 400: y 140–759 of 860; 2-city 1280: y 286–811). Focus is on the lead line. Esc closes it and refocuses the button.
- No console errors. `scrollWidth − innerWidth = 0` on every screen. 0 elements with uppercase text-transform.
- Rail chips are filled in dark mode, info notes have ash dots, and no time or duration breaks in the timeline or in Closest flights.

## Not done (Polish 2, per the doc)
P1-11/P1-12 across untouched rules (e.g. `.sheetbox` padding, `.sect-h h4` 22→24), P1-17, P1-20, P1-21 beyond the popover/drawer tokens.
