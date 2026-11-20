# Dates fix (P0, decision #55)

_Owner: Designer. For Engineer B. Style: v3 Studio (tokens in `src/ui/styles.css`). Replaces the dates chip menu and the dates question in `src/ui/app.js`. No new library: one small hand-built month grid._

Kamal: "start and end date of the trip are in 2 different calendars, disregarding my notes about rough dates of the trip." His text: "a week in Lisbon sometime in late february or early march".

Two fixes, one control:
1. **Weeks from the traveler's window.** We offer stays of the length they gave that fit the whole window they wrote, and we quote their words.
2. **One range calendar** for exact dates: pick the start, then the end, in the same grid, with the nights shown live. The two native `<input type="date">` go away (chip menu `oFrom`/`oTo` and question `qFrom`/`qTo`).

The same component, the **date panel**, is used in both places: the dates chip menu on Check your trip and the dates question.

---

## 1. What the intake must give the UI

`brief.dates` gains a window as real dates. The UI never works out months or parts itself.

```
dates: {
  start: "2027-02-20" | null,     // exact dates, when known
  end:   "2027-02-27" | null,
  nights: 7 | null,               // stay length: from "a week", "5 nights", or end - start
  nights_mark: "read" | "default",// "default" when we used 7 because nothing was said
  mark: "read" | "inferred" | "set" | "default",
  window: null | {
    start: "2027-02-20",          // first day the trip may start
    end:   "2027-03-10",          // last day the trip may end
    label: "late February or early March", // our words, for questions and chips
    quote: "late february or early march"  // the traveler's words, verbatim
  }
}
```

Reading rules (keyword reader and Claude reader give the same result):
- Parts of a month: **early** = 1–10, **mid** = 10–20, **late** = 20–last day, a bare month ("in March") = 1–last day. "End of February" = late; "beginning of March" = early.
- Two parts joined by "or", "to", "through", "–" or "and" ("late Feb or early March", "late February to early March", "between late Feb and mid March") make **one window from the first's start to the second's end**. Today the keyword reader stops at "late february"; it must read the whole phrase.
- `quote` is the matched phrase as typed, without "sometime in" / "in".
- Year: the next one where `window.end` is still ahead of `today` (as `weekQuestion` does now).
- The Claude schema (`lib/intake/schema.ts`): replace `window_month` / `window_part` with `window_start`, `window_end`, `window_quote`. **Engineer: the 400 was "over 16 unions"**, so make these plain strings with `""` for none, not `nullable(...)`, or the schema breaks again. Server code turns `""` into `window: null`.

---

## 2. Week options (rough window first)

Built from `window` and `nights` (7 when `nights` is null):
- The trip starts on or after `window.start` and ends on or before `window.end`. So the last start is `window.end − nights`.
- If that is less than 4 days after `window.start` (a short window, such as "late February" for a week), the last start is `window.start + 4`; the last option may run a few days past the window. That keeps today's 2 options for a single part.
- Span = last start − first start, in days. Options: `min(4, floor(span / 3) + 1)` start days, evenly spaced from first to last, rounded to whole days.
- Past start days (before `today + 1`) are dropped.

Example, "late february or early march", a week, today 2026-11-19 → window Feb 20 – Mar 10, 2027, span 11, 4 options:

| Label | Sub |
|---|---|
| Feb 20 – 27 | Sat to Sat · 7 nights |
| Feb 24 – Mar 3 | Wed to Wed · 7 nights |
| Feb 27 – Mar 6 | Sat to Sat · 7 nights |
| Mar 3 – 10 | Wed to Wed · 7 nights |

"Late February", a week → Feb 20 – 27, Feb 24 – Mar 3 (as today). Labels use `fmtDateRange`; the sub uses short weekdays.

This list replaces `weekQuestion`'s two fixed start days. The question text becomes "Which week in <label>?" ("Which week in late February or early March?").

---

## 3. The date panel

Two modes in one panel: **Weeks** (only when there is a window) and **Calendar**. It opens in Weeks mode when there is a window, else in Calendar mode.

### 3.1 Weeks mode

```
From "late february or early march" · 7 nights
─────────────────────────────────────────────
  Feb 20 – 27                Sat to Sat · 7 nights
  Feb 24 – Mar 3             Wed to Wed · 7 nights
  Feb 27 – Mar 6             Sat to Sat · 7 nights
  Mar 3 – 10                 Wed to Wed · 7 nights
─────────────────────────────────────────────
  Pick exact dates
```

- Header line: `From "<quote>" · <nights> nights`, with typographic quotes and the traveler's words as typed. When `nights_mark` is `default`: `From "<quote>" · 7 nights (our guess)`.
- Each week is a `menuitem` row, ≥ 44 px high: label left (ink, 15 px, tabular numbers), sub right (ash, 13 px). The week that matches `dates.start/end` has `aria-current="true"` and the `--bg` fill, as other chip menus do.
- "Pick exact dates": a quiet text row in terra, switches the panel to Calendar mode in place (focus moves to the calendar's first focusable day, see 3.3).

### 3.2 Calendar mode

```
Pick your dates                                   ‹  ›
Shaded: late february or early march
        February 2027                March 2027
  Su Mo Tu We Th Fr Sa      Su Mo Tu We Th Fr Sa
      1  2  3  4  5  6          1  2  3  4  5  6
   7  8  9 10 11 12 13       7  8  9 10 11 12 13
  14 15 16 17 18 19 20      14 15 16 17 18 19 20
  21 22 23 24 25 26 27      21 22 23 24 25 26 27
  28                        28 29 30 31
─────────────────────────────────────────────
Tap the day you leave.
  [ Use these dates ]   Clear   Back to weeks
```

- **Months shown:** 2 side by side when the panel is ≥ 600 px wide, else 1. The first month shown is the month of `dates.start`, else `window.start`, else the current month. "‹" and "›" step one month (44 × 44 px buttons, labels "Previous month" / "Next month"). Months before the current one are not reachable.
- **Days:** 44 × 44 px buttons in a 7-column grid, week starts Sunday. Past days and today are disabled (ash, no hover). Days in the window get the `--tint` fill and a 1 px `--mist` underline, with the line "Shaded: <quote>" above (no line when there is no window).
- **Selected range:** start and end days are solid ink circles with sheet-coloured numbers; days between get a `--bg` band. Same in dark theme via tokens.
- **Status line** (above the buttons, `aria-live="polite"`, 14 px), always one of:
  - Nothing picked: "Tap the day you leave."
  - Start picked: "Sat Feb 20 → tap the day you come back."
  - Start picked and a stay length is known: the end is proposed at start + nights, drawn as a dashed circle, and the line reads "Sat Feb 20 – Sat Feb 27 · 7 nights. Tap another day to change the return." "Use these dates" is enabled.
  - Both picked: "Sat Feb 20 – Sat Feb 27 · 7 nights".
  - Over the cap: "Up to 21 nights for now." (end not set).
- **Live nights:** while a start is picked and no end yet, hovering or focusing a later day previews the band and the line "Sat Feb 20 – Thu Feb 25 · 5 nights". Moving away goes back to the line above.
- **Buttons:** "Use these dates" (pill, ink fill; disabled until start and end exist), "Clear" (text), "Back to weeks" (text, only when there is a window).

### 3.3 What selecting does

| Action | Result |
|---|---|
| Tap a week row | `setBriefField(b, 'dates', {start, end})`; panel closes; the chip re-renders and gets focus. The dates question, if shown, is answered. |
| Calendar, first tap | Sets start (plus the proposed end when nights are known). |
| Calendar, tap a day after start | Sets end. Doesn't close: the traveler confirms with "Use these dates". |
| Calendar, tap the start day or a day before it | That day becomes the new start; end cleared (or re-proposed). |
| Calendar, tap a day > 21 nights after start | No change; status "Up to 21 nights for now." |
| Use these dates | Same as a week row: set, close, chip focused. |
| Clear | Start and end cleared in the panel only; the brief is unchanged until "Use these dates". |
| Esc, or a click outside | Closes with no change; focus back on the chip (as today). |

- After a pick, the brief's dates are `mark: 'set'` (solid chip, "said"), `window` is kept so the panel can reopen in Weeks mode with the new week marked current.
- **Chip text:** before a pick, `Late February or early March · 7 nights` (as today, using `label`). After, `Feb 20 – 27 · 7 nights` (as today for exact dates).
- In the question (Check your trip, no dates yet) the panel is drawn inline, not as a popover, under "Which week in late February or early March?" with the lead "Pick a week and we'll start the search." When it's the last question, week rows end in " →" and the calendar button reads "Find plans →", as the current pattern does. With no window, the question is "When are you going?" and the panel shows Calendar mode inline.

### 3.4 Keyboard and screen readers

- Weeks: rows are `role="menuitem"` buttons; ↑ ↓ move, Enter picks (as other chip menus).
- Calendar: each month is a `role="grid"` with `aria-label="February 2027"`; days are buttons with `aria-label="Saturday, February 20, 2027"` plus ", start" / ", end" / ", in your window" / ", unavailable". One roving tab stop: ← → one day, ↑ ↓ one week, Home / End start or end of week, Page Up / Page Down one month (crosses month edges and scrolls the view). Enter or Space taps the day. Tab moves from the grid to the buttons.
- Focus on open: Weeks → the current week, else the first. Calendar → the start day, else the first window day, else tomorrow.
- Focus ring: the existing 2 px terra outline. Nothing relies on colour alone: start/end are filled circles, the band is a shape, the window has an underline.

---

## 4. Sizes and mocks

### 400 px phone

The chip menu becomes a panel the full width of the sheet (16 px side gutter), opened under the chip; the page scrolls if needed. One month.

```
┌──────────────────────────────────────┐
│ Seattle → Lisbon  [Late Feb or early │
│ March · 7 nights]  2 adults …        │
│ ┌──────────────────────────────────┐ │
│ │ From "late february or early     │ │
│ │ march" · 7 nights                │ │
│ │──────────────────────────────────│ │
│ │ Feb 20 – 27      Sat to Sat · 7 n│ │  <- sub shortens to
│ │ Feb 24 – Mar 3   Wed to Wed · 7 n│ │     "Sat to Sat" under 360 px
│ │ Feb 27 – Mar 6   Sat to Sat · 7 n│ │
│ │ Mar 3 – 10       Wed to Wed · 7 n│ │
│ │──────────────────────────────────│ │
│ │ Pick exact dates                 │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘

Calendar mode, start Feb 20 picked, 7 nights proposed:
┌──────────────────────────────────┐
│ Pick your dates            ‹   › │
│ Shaded: late february or early … │
│          February 2027           │
│ Su  Mo  Tu  We  Th  Fr  Sa       │
│      1   2   3   4   5   6       │
│  7   8   9  10  11  12  13       │
│ 14  15  16  17  18  19 (20)      │
│ 21==22==23==24==25==26=[27]      │
│ 28                               │
│──────────────────────────────────│
│ Sat Feb 20 – Sat Feb 27 · 7      │
│ nights. Tap another day to       │
│ change the return.               │
│ [ Use these dates ]              │
│ Clear · Back to weeks            │
└──────────────────────────────────┘
(20) solid start · [27] dashed proposed end · == band
```

Each day cell: (400 − 2×16 gutter − 2×12 panel padding) / 7 ≈ 49 px, so 44 px targets fit.

### 1280 px

Popover anchored to the chip, 640 px wide (left edge clamped to the sheet), two months.

```
┌──────────────────────────────────────────────────────────────┐
│ Pick your dates                                        ‹   › │
│ Shaded: late february or early march                         │
│        February 2027                  March 2027             │
│  Su Mo Tu We Th Fr Sa          Su Mo Tu We Th Fr Sa          │
│      1  2  3  4  5  6              1  2  3  4  5  6          │
│   7  8  9 10 11 12 13           7  8  9 10 11 12 13          │
│  14 15 16 17 18 19(20)         14 15 16 17 18 19 20          │
│  21=22=23=24=25=26=[27]        21 22 23 24 25 26 27          │
│  28                            28 29 30 31                   │
│──────────────────────────────────────────────────────────────│
│ Sat Feb 20 – Sat Feb 27 · 7 nights      Clear  Back to weeks │
│                                          [ Use these dates ] │
└──────────────────────────────────────────────────────────────┘
```

Weeks mode at 1280: the popover is 360 px wide, rows as in 3.1.

Styling: panel `--sheet`, radius 16 px, the `.pop` shadow; month titles 14 px semibold; weekday heads 12 px ash; day numbers 14 px tabular. No new colours.

---

## 5. Accept checks

| # | Given | When | Then |
|---|---|---|---|
| D1 | "From Seattle, a week in Lisbon sometime in late february or early march with my wife" (keyword reader and Claude reader), today 2026-11-19 | Read | `window` = 2027-02-20 → 2027-03-10, `quote` "late february or early march", nights 7 `read`; chip "Late February or early March · 7 nights"; question "Which week in late February or early March?" |
| D2 | D1 | Question and chip menu shown | Both show the header `From "late february or early march" · 7 nights` and 4 weeks: Feb 20 – 27, Feb 24 – Mar 3, Feb 27 – Mar 6, Mar 3 – 10, each with weekday sub |
| D3 | "a week in late February" | Read | 2 weeks, Feb 20 – 27 and Feb 24 – Mar 3 (no regression) |
| D4 | "late Feb to early March", "between late February and mid March" | Read | One window each (Feb 20 – Mar 10; Feb 20 – Mar 20) |
| D5 | D1, Weeks mode | Tap "Feb 27 – Mar 6" | Dates Feb 27 – Mar 6, 7 nights, `set`; panel closed; chip "Feb 27 – Mar 6 · 7 nights" focused; question gone |
| D6 | Chip menu, Calendar mode | Tap Feb 20, then Feb 25 | One grid; status "Sat Feb 20 – Thu Feb 25 · 5 nights"; "Use these dates" sets them and closes |
| D7 | Calendar, start picked, nights 7 | Look | End proposed at Feb 27 (dashed), "Use these dates" enabled |
| D8 | Calendar, start Feb 20 | Tap Feb 15 | Start becomes Feb 15, end cleared or re-proposed |
| D9 | Calendar, start Feb 20 | Tap Mar 20 (28 nights) | No end; "Up to 21 nights for now." |
| D10 | Any date UI | Inspect | No `<input type="date">` remains in the dates chip menu or the dates question |
| D11 | Keyboard only | Open the chip, "Pick exact dates", arrows, Enter twice, Tab, Enter | Dates set without a mouse; Esc closes and returns focus to the chip |
| D12 | 400 px | Calendar | One month, day targets ≥ 44 px, no horizontal scroll; 1280 px shows two months |
| D13 | Dark theme | Calendar with a range | Start/end/band/window all visible via tokens |
| D14 | Today, any day | Calendar | Past days and today disabled; the month before the current one not reachable |
| D15 | No window, no dates ("Seattle to Lisbon, 2 adults") | Check your trip | Question "When are you going?" with the Calendar inline; last question → "Find plans →" |

---

## 6. Later ideas (not now)

- "I'm flexible ± 3 days": a toggle under the calendar that searches nearby starts. Needs more searches per trip, so it touches the daily cap.
- A nights stepper in Weeks mode ("− 7 nights +") that rebuilds the weeks.
- Per-city dates for 2-city trips (Loop 8 UI, `docs/design/multi-city.md`).
