import { expect, test } from "vitest";
import { formatQor, routeLabel, shortHash } from "./receipts";

test("formats uqor as QOR", () => {
  expect(formatQor("100000")).toBe("0.1");
  expect(formatQor("2000000")).toBe("2");
  expect(formatQor("1234567")).toBe("1.234567");
  expect(formatQor("abc")).toBe("abc");
});
test("shortens hashes", () => {
  expect(shortHash("46CB".repeat(16))).toBe("46CB46…46CB");
});
test("labels routing", () => {
  expect(routeLabel("m", undefined)).toBe("answered by m");
  expect(routeLabel("m", { classifier: "jev", task: "code", difficulty: 3 } as any)).toBe("answered by m · routing: jev (code, moderate)");
});
test("labels file conversations", () => {
  expect(routeLabel("free/glm-5.3", { task: null, difficulty: null, classifier: "file" })).toBe("answered by free/glm-5.3 · routing: file (APInex)");
});
