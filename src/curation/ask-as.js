// ASK-1 (Kamal, 2026-12-06: "For situations like this, a window should pop up. Traveler will miss the AI chat asking
// silently. Can we ask AI to decide if a question/clarification is big, then it pops a window, if not or in the middle
// of conversation, ask in the chat?"). Every template whose AI output becomes a question to the traveler (the trip
// reading's questions, the place lookup's airports, the chat's reply) carries one field, ask_as, with this meaning.
// The page shows a popup for "popup" (the question also stays in the chat) and the chat alone for anything else.
// No code list of which questions pop: the AI decides per question.

export const ASK_AS = ['chat', 'popup'];

export const ASK_AS_DESC = 'How to ask: popup when the trip cannot go on without the answer and the traveler may not be looking at the chat (e.g. after a search finds nothing, or a choice that blocks the search); chat when it is a small clarification or the traveler is in the middle of a conversation.';

/** The AI's choice, checked for type only: 'popup' or 'chat' (anything else, or nothing said). */
export function askAsOf(v) {
  return v === 'popup' ? 'popup' : 'chat';
}
