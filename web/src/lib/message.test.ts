import { expect, test } from "vitest";
import { composeMessage } from "./message";

test("the question alone when there is no file", () => {
  expect(composeMessage("What did I spend?", null)).toBe("What did I spend?");
});

test("the file first, the question last", () => {
  expect(composeMessage("What did I spend?", { maskedName: "[PERSON_1].pdf", maskedText: "row" })).toBe(
    "--- attached: [PERSON_1].pdf ---\nrow\n--- end of attached file ---\n\nWhat did I spend?",
  );
});
