# Accessibility and keyboard pass (roadmap 13), 2026-12-11

**Summary.** The main flow was already in good shape from #21 (one focus ring, traps in the Book drawer, menus and
dialogs, contrast tokens tested). This pass found 8 kinds of problems and fixed them all. axe-core now reports **0
violations** of any impact on 10 states × light/dark × 1024/1280/1440 (60 runs). The look is unchanged. Every fix is
invisible: screen-reader-only text, ARIA, and one hiding technique swapped for another.

How it was checked: `scripts/a11y-axe.mjs` (dev only; axe-core and puppeteer-core are installed outside the repo and
never shipped) on the keyless `ITINERA_AUTH=off ITINERA_ONE_PAGE=true next dev --webpack` (sample data, 0 paid calls).
Plus a manual Tab/Shift+Tab/Enter/Esc walk in headless Chrome at 1280. States: front door, sign-in, privacy, terms,
your data, Home, the sample trip (picks), its plan, Book drawer open, the ideas board.

## Findings and fixes

| # | Where | Finding | Fix |
|---|---|---|---|
| 1 | Plans, every flight and hotel card | **Keyboard trap-out.** Tab from a card's radio went to the hidden Compare box, which was `visibility:hidden` until the card had focus. The box couldn't take focus, so focus fell to `<body>` and the next Tab restarted at the top of the page. | The box is hidden with `clip-path:inset(50%)`, which keeps it focusable. It shows on hover or focus exactly as before. |
| 2 | AI popup (`ask-popup.js`) | Picking an answer or sending typed words closed the dialog with focus lost (to the top of the page). Only Esc/Close gave focus back. | Every close returns focus to the control that opened it, or to the chat input if the page redrew that control away. |
| 3 | Theme switch, progress steps, itinerary bar slots, trip timeline, idea tiles, "Plan this", chat strip | **Label in name (WCAG 2.5.3, axe serious).** An `aria-label` said different words than the button shows, so voice control ("click 3 flights") failed. | Buttons are named by their own words. The extra meaning is screen-reader-only text before or after ("Flight: … . Change the flight"). The theme switch is "Theme Coastal: change the look". |
| 4 | Trip page | No level-1 heading (Home's hero h1 hides once a trip opens). | A screen-reader-only `<h1>Your trip</h1>` shows whenever the hero is hidden. |
| 5 | Every page with the sample bar | Content outside any landmark (axe `region`). | The bar is `role="complementary"`, named "About the prices". |
| 6 | Chat replies | A reply was never announced: the log redraws, so it can't be a live region. | Each AI reply is said once by the page's polite `#announce` region ("Itinera: …"), with its words only (not the page's notes), cut at about 400 characters. |
| 7 | Search progress | No announcement while searching. | The search's first line is said once at the start and its outcome once at the end. The per-stage lines stay silent (not chatty). |
| 8 | Contrast with theme inks | The contrast checker didn't cover the four theme inks that replace `--terra` (links, focus ring). | Checked: all ≥ 4.77:1 light and ≥ 5.51:1 dark on bg/sheet/tint/mist. No change needed. |

## Already fine (verified, not changed)
- The focus ring: 2 px terra on every control that was walked. Tab order is header → page → footer → chat on every page, with no traps. The Book drawer moves focus in (to its lead line), keeps Tab inside, and Esc or × returns focus to Book. The plan view moves focus to its heading.
- Hotel photos have alt text (the hotel's name, and the photo number in the gallery). Map tiles are decorative (`alt=""`). Icon-only buttons all have names (a test now scans for this).
- Limit and failure states carry `role="status"` (a limit) or `role="alert"` (a failure). The stale-price caution is `role="status"`. Cabin price changes, the live total and the date panels are polite live regions.
- Reduced motion: `motion.js` and the CSS switch every move off (tests in calm-motion and keyboard-contrast).
- axe-core reported no contrast failures in either theme at any width. It can't judge text over the themes' background pictures. Those layers sit behind sheets.

## Notes for the PL
- **Decision #81** (Kamal, 2026-11-21): "no need for voice over … No screen-reader announcement work." Items 6 and 7 are announcement work that this brief asked for. Each is a few lines in `src/ui/chat.js` (`askSpeak` / `askAnnounce`) and easy to remove if #81 still stands.
- **Removed 2026-12-11 per #81** (Kamal reaffirmed: "we don't need screen reader"): items 6 and 7 (`askSpeak` / `askAnnounce` and their calls) and item 4 (the screen-reader-only `<h1>Your trip</h1>`) are gone. Kept: items 1, 2, 3, 5 and 8 (keyboard focus, Esc, visible focus, contrast, button names that match their words, labels, landmarks). The page's `#announce` region predates this pass and stays.
- Not done: the chat panel sits after the footer in the DOM, so a keyboard user reaches it last. It's reachable, but a "skip to chat" or a DOM move would be better. That is a layout change, so it was left for a decision.
- Not covered by axe: the AI popup and sign-in with auth on (the popup needs a live AI). Both are covered by unit tests in `tests/a11y-pass.test.js` and the existing login tests.

## Re-run
```
mkdir -p /tmp/a11ydeps && (cd /tmp/a11ydeps && npm init -y && PUPPETEER_SKIP_DOWNLOAD=1 npm i axe-core puppeteer-core)
ITINERA_AUTH=off ITINERA_ONE_PAGE=true npx next dev --webpack -p 3217
A11Y_DEPS=/tmp/a11ydeps node scripts/a11y-axe.mjs http://localhost:3217
```
