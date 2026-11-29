/**
 * Size limits shared by the page and the server. Lengths are of masked text. `maxQuestionChars` is what the user typed;
 * `maxChars` one whole user message (attached file + question); `maxTotalChars` the whole conversation, which the server
 * lowers to what at least two free models accept (see `maxTotalCharsFor`). `maxAssistantChars` is one AI reply: far more
 * than a usual 4,000-token reply, so a long answer can be followed up.
 */
export const LIMITS = { maxTurns: 40, maxQuestionChars: 4000, maxChars: 60000, maxAssistantChars: 60000, maxTotalChars: 250000 };
