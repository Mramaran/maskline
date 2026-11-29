import type { Turn } from "./transcript.js";

/** Starts an attached file inside a user message. The server looks for it to know a file conversation. */
const ATTACHED = "--- attached: ";

/**
 * The user message the AI sees and the receipt covers: the file first, the question last.
 */
export function composeMessage(maskedQuestion: string, file: { maskedName: string; maskedText: string } | null): string {
  if (!file) return maskedQuestion;
  return `${ATTACHED}${file.maskedName} ---\n${file.maskedText}\n--- end of attached file ---\n\n${maskedQuestion}`;
}

/** True once any user message holds a file, so follow-up questions count too. These conversations go only to the models marked for attachments. */
export function isFileConversation(turns: Turn[]): boolean {
  return turns.some((t) => t.role === "user" && t.masked.includes(ATTACHED));
}
