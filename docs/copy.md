# Itinera voice guide (roadmap #19)

_Owner: PL. 2026-11-20. For Kamal to review: the 10 key strings below._

## The voice
- **Calm and plain.** Short sentences, everyday words, contractions ("we didn't", "that's"). No exclamation marks, no ALL CAPS, no "Oops".
- **Say what we did, then what it means.** "We checked 32 flights and 197 places to stay: …", never "No results".
- **Every odd state names a next step:** Edit trip, Try again, Choose another flight, Check prices again, Plan a new trip.
- **Honest about limits.** A price we don't have says so ("Not available for these dates."). We never guess a number, and "our estimate" and "AI summary" are labelled.
- **Nothing technical reaches the traveler:** no ids, codes, "undefined", "null", "NaN", "http_…", status numbers or stack words. A server message that isn't a sentence for a traveler is replaced by the calm default (the logs keep the detail).
- **Numbers come from the offers**, written the same way everywhere: `$1,906`, `4 h 15 m`, `9.2/10 (1,180 reviews)`, `6 min walk`.

## The 10 key strings
1. **After a search (Plans):** "We checked 32 flights and 197 places to stay: 12 flights and 40 stays passed every check."
2. **Nothing passes (searching):** "None passed. Next we'll show why, and any change that would work."
3. **Nothing passes (Plans):** "Nothing we found fits every check. Change the dates, the airport or a preference and we'll search again."
4. **No hotel priced for these dates:** "We didn't search hotels for Mar 12 – 16, 4 nights, the dates this flight gives. Choose another flight, or check prices again."
5. **Hotels priced, none passes:** "None of the hotels priced for these dates passes every check. "See all" lists each one and what it misses."
6. **Dates in the past:** "These dates don't work for a search." / "The trip has to start after today and end after the day it starts." / "Pick new dates under Edit trip, and we'll search again."
7. **Party too big:** "That's more travelers than we plan for." / "Itinera plans for up to 6 travelers on one trip." / "Edit the travelers, or plan the group as two trips."
8. **Search limit reached:** "No more searches today." / "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." / "Your trip is still here. Edit it now and search again once the limit resets."
9. **Searches switched off:** "Searches are paused." / "Itinera isn't running new searches right now." / "Your trip is still here. Edit it now, and search again later."
10. **Sample data:** "Sample data, not real prices" (on every price badge and on the total: "for 2 · sample data").

## Also in this pass
- Connection dropped: "We couldn't reach Itinera." / "Your connection may have dropped before the search finished." / "Check your connection, then Try again runs the same trip. Nothing you entered is lost."
- Any other failure: "We couldn't finish this search." / "The search stopped before it finished." (when the server's own words aren't a sentence for a traveler).
- A trip that's too long, a city we don't cover, a two-city shape we can't plan, or a detail that didn't read: each has its own title and a next step (`briefProblem` in `src/curation/present.js`).
- A check we don't have words for yet reads "Misses one of our checks", never its id.
- Compare (roadmap #17): "Comparing two flights", then "Delta: $186 more, 49 m faster than United." and "Marked rows differ. Every figure is from the offers we found."

Where they live: `src/curation/present.js` (countsLine, ZERO_PASSED_TEXT, deadEndLine, searchFailure, briefProblem, travelerMessage), `src/curation/mix.js` (hotelWindowLine, NO_HOTEL_PASSES_TEXT, UNPRICED_TEXT), `src/curation/labels.js` (SAMPLE_LABEL), `src/ui/share.js` (tripUnavailable), `src/ui/place.js` (placeNote). `tests/compare-copy.test.js` renders the main pages from fixtures and fails on any forbidden string.
