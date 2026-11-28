/**
 * The user message the AI sees and the receipt covers. The file comes first and the question last,
 * because Jev classifies the end of the conversation.
 */
export function composeMessage(maskedQuestion: string, file: { maskedName: string; maskedText: string } | null): string {
  if (!file) return maskedQuestion;
  return `--- attached: ${file.maskedName} ---\n${file.maskedText}\n--- end of attached file ---\n\n${maskedQuestion}`;
}
