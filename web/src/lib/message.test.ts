import { expect, test } from "vitest";
import { composeMessage, isFileConversation } from "./message";
import type { Turn } from "./transcript";

test("the question alone when there is no file", () => {
  expect(composeMessage("What did I spend?", null)).toBe("What did I spend?");
});

test("the file first, the question last", () => {
  expect(composeMessage("What did I spend?", { maskedName: "[PERSON_1].pdf", maskedText: "row" })).toBe(
    "--- attached: [PERSON_1].pdf ---\nrow\n--- end of attached file ---\n\nWhat did I spend?",
  );
});

test("a conversation is a file conversation once a user message holds a file", () => {
  const file: Turn = { role: "user", masked: composeMessage("total?", { maskedName: "s.pdf", maskedText: "row" }) };
  expect(isFileConversation([file])).toBe(true);
  expect(isFileConversation([file, { role: "assistant", masked: "500" }, { role: "user", masked: "why?" }])).toBe(true);
  expect(isFileConversation([{ role: "user", masked: "hello" }])).toBe(false);
  expect(isFileConversation([{ role: "user", masked: "q" }, { role: "assistant", masked: file.masked }, { role: "user", masked: "ok" }])).toBe(false);
});
