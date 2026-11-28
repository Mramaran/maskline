import { expect, test } from "vitest";
import { splitPlaceholders } from "./splitPlaceholders";

test("splits text at placeholders and drops empty parts", () => {
  expect(splitPlaceholders("Hi [PERSON_1], re [ID_2].")).toEqual([
    { text: "Hi ", placeholder: false },
    { text: "[PERSON_1]", placeholder: true },
    { text: ", re ", placeholder: false },
    { text: "[ID_2]", placeholder: true },
    { text: ".", placeholder: false },
  ]);
  expect(splitPlaceholders("no values")).toEqual([{ text: "no values", placeholder: false }]);
  expect(splitPlaceholders("[PERSON_1]")).toEqual([{ text: "[PERSON_1]", placeholder: true }]);
  expect(splitPlaceholders("")).toEqual([]);
});
