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

