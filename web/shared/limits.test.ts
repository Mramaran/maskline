import { expect, test } from "vitest";
import { LIMITS } from "./limits";

test("limits", () => {
  expect(LIMITS).toEqual({ maxTurns: 40, maxQuestionChars: 4000, maxChars: 60000, maxAssistantChars: 16000, maxTotalChars: 250000 });
});
