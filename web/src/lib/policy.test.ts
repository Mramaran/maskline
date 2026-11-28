import { expect, test } from "vitest";
import { modelMatches } from "./policy";

const SHA = "a84ba05d2e98e51c6d1a10cc898285862e98c02e1c5604f0a1be0e367e46c6ad";

test("0x-prefixed upper case matches plain lower case", () => {
  expect(modelMatches(`0x${SHA.toUpperCase()}`, SHA)).toBe(true);
});
test("different values do not match", () => {
  expect(modelMatches(`0x${SHA}`, SHA.replace(/^a/, "b"))).toBe(false);
});
test("empty strings do not match", () => {
  expect(modelMatches("", "")).toBe(false);
  expect(modelMatches("0x", "")).toBe(false);
});
