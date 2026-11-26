# Profile: "What Itinera knows about you"

_Owner: PM, 2026-11-25. Status: **design, waits for Kamal** (questions at the end). Builds on `lib/prefs.ts` (home, theme, card facts), #57/#58, stars #104, STOPS-1 #107, stay kind #113–#114, ratings #115, tabs #116._

Kamal: "should we ask the user what is important for them, and store it? They can update later … a defined set of questions/fields for each user."

## 1. The fields (15, in 6 groups)
Used: **R** ranking · **D** Discover · **S** first search (the trip check skips what's answered) · **C** chat (read as facts). Learn: can be proposed from behaviour, always confirmed (§2).

| Group | Field | Type · allowed values | Default | Used | Learn |
|---|---|---|---|---|---|
| Where from | 1. Home airports | 1–3 airports (IATA + city), first = usual | last trip's, confirmed (#109) | S D C | yes |
| Who travels | 2. Usual party | adults 1–9; children's ages 0–17 | not set (asked per trip) | S D R C | yes |
| Flights | 3. Stops | Nonstop only · Nonstop if possible · Any | not set (#107 asks) | S R | yes |
| | 4. Cabin | Economy · Premium · Business · First | Economy | S R | yes |
| | 5. Flight times | any of: no red-eyes · no departures before 7 am · land by evening | none | R | yes |
| | 6. Airlines | preferred and avoided airlines or alliances (≤ 5 each); loyalty **programme names** only | none | R C | yes |
| Stays | 7. Kind of stay | City hotel · Resort · All-inclusive · Apartment · Villa or lodge · Any (#113) | Any (AI reads per trip) | S D R | yes |
| | 8. Hotel class | Any · 3★+ · 4★+ · 5★ | Any | R | yes |
| | 9. Location style | Central and walkable · Quiet · By the beach or nature · No preference | No preference | R D | yes |
| | 10. Must-haves | any of: free cancellation · breakfast · pool · gym · parking · kitchen · A/C | none | S R | yes |
| What matters most | 11. Priorities | ordered list of up to 6: **Price · Rating · Location · Comfort** (time, class) **· Flexibility** (cancellation) **· Nonstop** | not set (code defaults) | R C | yes |
| | 12. Budget style | Saver · Balanced · Comfort · Treat | Balanced | R D C | yes |
| | 13. Driving from the airport | the traveler's words; the AI turns them into a limit (#109) | not set | D | yes |
| Avoid and needs | 14. Avoid | ≤ 5 short notes in their words ("no hostels", "not via Heathrow") | none | R C | yes |
| | 15. Accessibility | any of: step-free · lift · accessible room · airport assistance, plus a note | none | S R C | **never** |

Theme and card facts stay display settings, not profile. **Loyalty numbers: don't store them.** They are personal account identifiers, booking hands off to the airline's own site where the traveler types them anyway, and Itinera can't use them (no fare or status lookup). The programme name ("Alaska Mileage Plan", "Oneworld") is enough to rank its airlines up.

## 2. How it's filled
- **Asked once, in the chat** (recommended over a separate screen: one page, one conversation). Right after the first trip's plans land, never before the first search: "Two quick ones so next time is faster." **At most 3 questions:** what matters most (tap Price, Rating, Location… in order; the AI reads words too), who usually travels, home airport (a confirm, "Seattle, SEA?"). Every question has **Skip**; a skipped one shows "not set" on the page and isn't asked again.
- **Learned, with a yes.** Signals: the traveler's own words ("we always fly nonstop"), a trip-check answer (#107 stops), the same pick on 2 of the last 3 trips (code counts picks). The chat proposes **one** at a time, at most one per trip, after the plans: "Remember that you prefer nonstop?" **Remember · Not now · Don't ask**. Not now waits 3 trips; Don't ask is per field, forever. The proposal rides on the existing chat call (a `remember` proposal, Haiku template #58): no new call.
- **Never saved silently.** Only a tap or a typed yes writes a field. Each value keeps its source (asked · you said · you confirmed) and date.

## 3. How it's used
- **Trip words win.** Precedence: this trip's words > this trip's edited chips > profile > code defaults. The trip check shows profile values as chips, "Nonstop only · from your profile · change", and the summary notes an override: "Any stops this trip (usually nonstop)". A profile value is never a hidden hard rule.
- **Ranking (code formula).** Priorities scale `rankWeights` components (price share, rating fit, minutes to the anchor, `hour_usd` + class fit, cancellation fit, `stop_usd`): 1st ×2.0, 2nd ×1.6, 3rd ×1.3, others ×1.0. Budget style scales price: Saver ×1.5, Balanced ×1, Comfort ×0.75, Treat ×0.5. Hard filters stay the trip's (#115). Tabs keep their own measures (#116); only Recommended and plan order change.
- **Explainable per card.** Recommended gets one code-built line naming the priority that won it: "First for you: rating 9.3, 6 min to Chiado (your top two)". The step says once: "Ranked for you: rating, then location · change".
- **The AI reads it as facts.** A compact block (≤ 400 characters) goes into the trip reading, Discover and the chat prompts, labelled "saved profile; the trip's words win". Accessibility and Avoid are always passed; the AI never calls a profile value the traveler's words for this trip.

## 4. Where it's seen and changed
- **One calm page**, "What Itinera knows about you", from the account menu. The 6 groups as quiet sections, one line per field: value, source and date in grey, **Change** inline, **Forget** on hover. "Not set" is grey, never a nag. Top line: "Used only to plan your trips. A trip's own words always win."
- **By chat:** "forget that I like nonstop" → "Forget Nonstop only? Yes · Keep" (a removal needs a yes, #110); "remember I need a lift" sets it after the same yes; "what do you know about me?" opens the page.

## 5. Privacy
Owner-only, keyed by username in the existing `prefs_<user>` record (a `profile` key; no new resource, ≤ 4 KB). Never on a shared link or the board. Logs hold field names, never values. Sent to Claude only inside a planning request; Anthropic's commercial API terms don't use API inputs for training (say so on the page). **Download** (JSON) and **Forget everything** (one yes, deleted at once) on the page. Accessibility is never inferred or proposed. Guests (#111) get a profile that is deleted with their sign-in line.

## 6. Acceptance criteria (fixtures, no live spend)
1. A first trip's plans are followed by ≤ 3 profile questions in the chat, each with Skip; a second trip asks none.
2. No field is written without a tap or typed yes (test: 5 fixture chats with "we always fly nonstop", no yes → profile unchanged).
3. Picking nonstop on 2 of 3 trips yields one "Remember…?" proposal; "Don't ask" stops it for good; at most one proposal per trip.
4. Priorities Rating > Location reorder Recommended on a fixture pool versus no profile, and the top card's line names those two; the Best value and Top rated tabs are unchanged.
5. Profile "Nonstop only" + trip words "any stops is fine" → the trip searches with stops allowed and the summary says "usually nonstop".
6. A saved home airport and party skip those trip-check questions and show as "from your profile · change" chips.
7. "forget that I like nonstop" asks once, then clears the field; the page shows "not set".
8. Another user, a shared link and the logs never contain profile values (tested).
9. Download returns all fields with source and date; Forget everything leaves `prefs_<user>` with no profile key.
10. The prompt block is ≤ 400 characters and the chat adds no model call for profile questions or proposals.

## 7. Questions for Kamal
1. **When to ask:** in the chat right after the first plans (not a screen before the first search)? *Recommend yes*: value first, no delay to the first search.
2. **Loyalty numbers:** store programme names only, never numbers? *Recommend yes* (§1).
3. **Learning from picks:** on at launch, one proposal a trip at most, always with a yes? *Recommend yes*; words and trip-check answers alone teach slowly.
