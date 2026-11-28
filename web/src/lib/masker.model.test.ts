// @vitest-environment node
import { expect, test } from "vitest";
import { createMasker } from "./masker";

test("masks, restores, and reports altered placeholders", async () => {
  const m = await createMasker({});
  const { masked, count } = await m.mask("Call Kim Minsu on 010-1234-5678 or kim@example.com");
  expect(masked).not.toContain("Kim Minsu");
  expect(masked).not.toContain("kim@example.com");
  expect(count).toBeGreaterThanOrEqual(2);
  const name = masked.match(/\[PERSON_\d+\]/)![0];
  expect(m.restore(`I called ${name}.`).text).toBe("I called Kim Minsu.");
  const altered = m.restore("I called [Person_1] and PERSON_1 and [PERSON_99].");
  expect(altered.text).toContain("[Person_1]");
  expect(altered.unrestored).toEqual(["[PERSON_99]"]);
  expect(m.modelSha256).toMatch(/^[0-9a-f]{64}$/);
}, 120_000);
