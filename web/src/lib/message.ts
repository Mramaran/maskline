import type { Turn } from "./transcript";

/** Starts an attached file inside a user message. The server looks for it too, so both sides agree on what a file conversation is. */
const ATTACHED = "--- attached: ";

/**
 * The user message the AI sees and the receipt covers. The file comes first and the question last,
 * because Jev classifies the end of the conversation.
 */
export function composeMessage(maskedQuestion: string, file: { maskedName: string; maskedText: string } | null): string {
  if (!file) return maskedQuestion;
  return `${ATTACHED}${file.maskedName} ---\n${file.maskedText}\n--- end of attached file ---\n\n${maskedQuestion}`;
}

/** True once any user message holds a file, so follow-up questions count too. These conversations go only to APInex. */
export function isFileConversation(turns: Turn[]): boolean {
  return turns.some((t) => t.role === "user" && t.masked.includes(ATTACHED));
}
