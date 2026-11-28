import { expect, test } from "vitest";
import { addManual, applyManual, restoreManual } from "./manualMask";

test("adds, applies and restores", () => {
  const m = addManual(new Map(), " Project Falcon ");
  expect(applyManual("About Project Falcon and Project Falcon.", m)).toBe("About [CUSTOM_1] and [CUSTOM_1].");
  expect(restoreManual("Re: [CUSTOM_1]", m)).toBe("Re: Project Falcon");
});
test("longest value wins", () => {
  let m = addManual(new Map(), "Rao"); m = addManual(m, "Asha Rao");
  expect(applyManual("Asha Rao", m)).toBe("[CUSTOM_2]");
});
test("ignores empty and duplicate values", () => {
  let m = addManual(new Map(), "  "); expect(m.size).toBe(0);
  m = addManual(m, "x"); m = addManual(m, "x"); expect(m.size).toBe(1);
});
test("a value containing regex characters is matched literally", () => {
  const m = addManual(new Map(), "a.b(c)");
  expect(applyManual("axb(c) a.b(c)", m)).toBe("axb(c) [CUSTOM_1]");
});
