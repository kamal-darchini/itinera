# AI pages, phase 2: the AI picks the questions (AQ1–AQ6)

**Summary**
- The intake reading (the same single Haiku call, so no new call and no new cost) now also returns `questions`: up to 3 `{id, ask}` items. `id` is one of 10 types, and `ask` is the model's wording.
- The code merges them with its own required questions. Origin, destination and dates always stay, come first and keep our wording. A model question about something the code already asks only rewords it, for example "How old are your two kids?". Unknown or duplicate ids are dropped, and there are never more than 3 questions. With the keyword fallback (or an older reading that has no `questions`), the questions are exactly what they were before.
- Answers come from our fixed answer sets (the chip-menu options), so the code applies them. A question that has been answered, or whose field was set by hand, is not asked again.
- The Loop 10 pref chips now render on Check your trip with the traveler's quote and a menu. A pick reads "(you set it)" and survives the re-read (AC139).
- Schema: still under every ceiling (numbers below). To make room, I flattened 3 small objects on the wire; `fromWire()` rebuilds them, so no code downstream changed.
- Tests: 347 pass (340 before, plus 7 new). No paid calls.

## Schema size (the guard in `tests/phase1/schema-limits.test.ts`)
| | serialized chars | enum values | properties | objects | unions / optional |
|---|---|---|---|---|---|
| Ceiling (rev 00023, last live-accepted) | < 5,538 | < 122 | < 59 | ≤ 15 | ≤ 12 / ≤ 24 |
| Before (main @ b5bf04f) | 4,903 | 90 | 58 | 15 | 0 / 0 |
| After | 4,968 | 100 | 58 | 13 | 0 / 0 |

Adding `questions` costs 3 properties and 1 object, which would have broken both the properties ceiling (59) and the objects ceiling (16). What I shrank:
- `loop4.depart_after` / `arrive_before`: each was `{time, strength}` and is now two flat fields (`depart_after`, `depart_strength`, `arrive_before`, `arrive_strength`). That saves 2 properties and 2 objects.
- `anchor`: it was `{said, walkable}` and is now top-level `anchor` (the words) and `walkable` (the toggle). That saves 1 property and 1 object. The prompt lines name the new fields.

`fromWire()` accepts both the old and the new shapes, so recorded fixtures still read back the same.

## What changed
- `lib/intake/schema.ts`: `QUESTION_IDS`, `QUESTIONS_SCHEMA`, `QUESTIONS_RULES` (one prompt line), and the flat loop4 and anchor fields.
- `lib/intake/index.ts`: `fromWire()` rebuilds the flat fields. `applyQuestionsReading()` keeps known ids only, removes duplicates, allows at most 3, and checks the wording: a wording over 90 characters, or one containing a number that isn't in the traveler's text, is replaced by our wording for that id. The result is stored in `brief.ai_questions`.
- `src/intake/parse.js`:
  - `mergeAiQuestions()` is called from `briefQuestions()`.
  - `aiQuestionOptions()` holds the answer sets for travelers, children_ages (how many, then the code asks the ages), budget, walk, connections (Nonstop, 3 h, 5 h our usual, 8 h), cabin and hotel_class.
  - `answerAiQuestion()` applies an answer and records it in `brief.ai_answered`.
  - `dates`, `nights_split` and `between` only ever reword the code's own question.
  - `setBriefField('travelers')` with a `null` age marks the ages as still to ask.
  - `setBriefField('pref:area')` looks the area up in places.json and measures distances to it.
- `src/curation/prefs.js`: `prefMenuItems()` (menus for every pref, including any hour, bags and area) and `prefValueText()`.
- `src/ui/app.js`:
  - Pref chips are drawn on Check your trip. The walk and hotel-class prefs are skipped there because they already show on the anchor and class chips.
  - The pref menus are wired to the chips, and AI answers are wired to the questions.
  - `reapplySet` keeps prefs set on the page and the answered AI ids.
  - The re-read at Find plans (`briefForSearch`) drops the AI's questions, so it only blocks on the code's questions.
- `lib/validate.ts`: strips `ai_questions` and `ai_answered` from a brief sent in by the browser, because the search never needs them.

## How to test
- `npm test`, and the new file `tests/phase1/ai-questions.test.ts` (AQ1, AQ2, AQ3 ×2, AQ4, AQ5, plus re-read). All Claude replies are stubbed.
- AQ6 (headless, Browser pane): I patched a scratch copy of the prototype build so its local reader added two AI questions (walk, connections) and three prefs. At 400 px and 1280 px there was no sideways scroll and no console errors. At 400 px every chip and answer is at least 44 px tall. At 1280 px, chips are 38 px and answers 40 px, the same as the existing chips, because the 44 px rule is phone-only in the CSS. Picking "8 h" in the connections menu turned the chip solid with "(you set it)" and removed the connections question. Answering the walk question started the search and reached Plans.

## Known issues and notes
- **AQ2 vs the skip rule:** "luxury, walkable" gives no questions, but "luxury" → 4★ is marked as a guess, so the unchanged skip rule still shows Check your trip. With a stated class ("5-star, walkable"), the search starts straight away. The PM should decide whether an inferred class should count as a guess.
- AI questions block Find plans in the same way the code's questions do. Each one has a "no preference / our usual" answer.
- The PL still needs to check AQ4 live (`source=claude` on the deployed build). The flat wire fields are a grammar change, so this check must be run live before the change is trusted.
- I also fixed a prototype-build break: the build script can't strip an import that has a trailing comment.
