# Themes on the one page (Kamal, round 4)

_Owner: PL (engineer). 2026-11-22. Desktop first; phones keep working, nothing phone-only. Builds on the round-2 themes (Classic, Coastal, Alpine, Desert, City lights) and #81 (contrast ≥ 4.5:1 for text, 3:1 for rings, light and dark)._

**The rule:** a theme is a mood, not decoration. It may colour what already marks the journey (where you are, what you chose, what to press next) and set a faint scene behind the page; it never adds a control, never sits behind text strongly enough to change its contrast, and never moves.

## What each theme is made of (tokens only, `src/ui/styles.css`)
- `--th-<theme>`: the decoration colour (scene, rules, underlines). `--th-<theme>-ink`: the same hue darkened (light) or lightened (dark) to ≥ 4.5:1 on every surface; it is what buttons, rings and the accent text use (`--op-btn`, `--terra`).
- `--op-scene`: an inline SVG shape used as a **mask** over a box filled with the theme's colour at 7%, fixed at the bottom of the window: Coastal soft waves, Alpine faint ridgelines, Desert dunes, City lights a skyline, Classic a faint paper dot grid. The shape carries no colour, so light and dark follow the tokens; no image file, crisp at any width.

## Ideas (3–5), and what was built
1. **Colour codes the journey (built).** One colour per theme marks the steps bar (done numbers, the current step's underline), the folded step rows (a left rule), Choose buttons, the chosen card's ring, the total bar's top rule and its Book button, the send button, links' underlines and every focus ring. Classic keeps ink buttons and the terra accent, as today.
2. **A scene that stays out of the way (built).** The faint scene sits at the bottom of the window behind the page column only (the chat and cards are on their own surfaces); it is most visible on the empty page, where it sets the mood, and nearly gone behind long results.
3. **The theme speaks in its own words, once (built).** The reading line was already themed; the searching line now is too ("Searching now, while the tide comes in."; round 5 dropped the "About 40 seconds": the status line beside Stop carries the time), and the line is replaced by the outcome, so it never stays as clutter. The theme's emoji stands beside its name in the picker and in the confirmation ("🌊 Coastal it is"), and is the AI's avatar (once per run of replies).
4. **A small flourish on the plan (built).** Above the final plan, the theme's emoji and a short rule in its colour: the one place the journey "arrives".
5. **A themed progress mark while searching (built, quiet).** The working step's spinner takes the theme's colour; nothing else moves.

## Rejected, and why
- **Emoji on every step row or note:** five small pictures in a column read as icons and clutter (audit rule: no emoji as icons); one emoji per view is enough (the avatar or the flourish).
- **Animated scenes (moving waves, twinkling lights):** motion behind reading text breaks "calm" and fights reduced motion.
- **Themed fonts or card shapes:** the type scale and the card are the product's voice; changing them per theme would make the five themes feel like five apps.
- **Tinted cards or tinted text:** would cut contrast and make prices look like notes; cards stay on `--sheet`, text stays ink and ash.
- **A theme switcher button in the header:** a 4th control; "change theme" in the chat already does it.

## Round 5 (Kamal: "the backgrounds are too subtle")
- **The theme's own page colour.** Each theme sets `--bg` to a soft wash of its hue (`--th-<theme>-bg`: pale sea, sage, sand, lavender; deep tinted greys in dark), so the page, the sticky strips and the chip fills all carry it; Classic keeps its paper.
- **The scene at full strength in its own pastel.** The scene is no longer the accent at 7%: it is drawn at full opacity in `--th-<theme>-scene`, a pastel of the same hue chosen by luminance, 44vh tall. Classic's dot grid has larger dots (r 1.6 px every 20 px) in `--th-classic-scene`.
- **Why not "double the 7%":** in light mode the accent at 14% puts ash text at 4.3–4.4:1 where it crosses the scene. Instead the colours are picked so ink, ash and the theme's ink stay ≥ 4.5:1 on the page, on the scene and on its lighter layers (tested), and the hue does the work: the scene sits 1.9–2.1× as far from the plain paper as before (OKLab), 2.5–2.8× in dark, with the page itself tinted. Cards, bars and the chat keep their solid surfaces.


## Round 6 (Kamal: "add pictures; be more creative and artistic"; "make the search rounds based on the theme")
Each theme is now an original illustration in a quiet poster style, drawn as inline SVG in `src/ui/art.js` (no image file, no stock art, nothing downloaded; 4–7 KB of markup per theme, static, never animated). It sits in one fixed layer behind the page (`#opArt`), in two halves that line up exactly:
- **Base** (shapes in `--art-<theme>-b1…b8`): every colour is in the text-safe band, WCAG luminance ≥ .785 in light and ≤ .0295 in dark, so ink, ash and the theme's ink stay ≥ 4.5:1 on any of them, on any half-and-half blend of two of them, and over the page at the softer 60% used under the plans (tested in `tests/one-page.test.js`, and on the real pixels by `scripts/pixel-contrast.mjs`). This half is always there; behind the plans and the plan it steps back to 60%.
- **Accents** (`--art-<theme>-k1…k8`): the richer colours, shown only on the start page (empty, reading, asking) at ≥ 1100 px, and only in the side margins beside the 760 px column (masked from 384 px off the centre, faded over 36 px) and above the footer (the bottom 104 px are masked). They fade out (480 ms) when the chat docks. No text ever sits there.

The scenes:
- **Classic, a paper map.** The paper dot grid stays; a soft coastline and lines of latitude at the bottom, two graticule arcs at the top; in the margins a compass rose (terra north point), a postage stamp with a small mountain and sun, a round postmark with wavy lines, and the logo's dotted route: from a ring at the left up and away with a small plane, and down to a terra point at the right.
- **Coastal, a seaside poster.** Pale headlands on the horizon, three bands of sea with white foam lines, a sand bar in the corner, a sun with its halo and glints on the water, soft clouds; in the margins a striped lighthouse on its rock with its light on, a sailboat with a red pennant, and gulls.
- **Alpine, a mountain lake.** Blue-grey far ranges with snowcaps, a band of mist, a green mid range and foothills, a lake with the ridge's reflection, a pale sun and clouds; in the margins pine stands on the shore and a red cabin with its window lit, and two birds.
- **Desert, dunes at a low sun.** Flat-topped mesas on the horizon, three layers of dunes with sunlit crests that follow their curves, a low sun sinking behind them, high soft clouds; in the margins two saguaros on a dune and a camel caravan along a crest.
- **City lights, a skyline at dusk.** A far and a near skyline, a suspension bridge across the water with reflections; in the margins foreground towers with lit windows (warm and soft, a fixed pattern), red beacons on a mast and a spire, a crescent moon and stars. In dark mode it is a night city: the windows and the moon glow.

**The search rounds.** On the one page the working step's round is a small scene of the theme's own (24 px, `searchMarkSvg()`): Classic a plane circling the logo's dotted ring, Coastal waves rolling past in a porthole, Alpine a sun rising and setting behind a ridge, Desert a turning sun over a dune, City lights windows coming on in two towers. Loops of 2.4–9 s; the reduced-motion rule leaves a still frame (which still reads as "working": a scene, not a check or an empty ring). Finished steps fill with the theme's ink; waiting steps are a ring in its colour. The words beside each round still say the state.

**The look switch** (the start page only): the theme's emoji and name at the right of the header line, in ash (the theme's ink on hover and focus); it opens the five looks as one radio group with a swatch each. A pick applies at once and is kept like a pick in the chat; arrow keys move through the looks live, Enter or Esc closes. No height of its own in the header (44 px target, negative margins), the list floats.

**Rejected:** photos or stock art (licences, weight, and they fight text); animated scenes (the round 4 rule stands: only the search round moves); accents in the docked layout (text runs the full width of the column there); a darker light-mode base (it would cut ash text below 4.5:1).
