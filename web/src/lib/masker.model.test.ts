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

test("keeps the words the model's span boundaries swallow, and still masks repeats", async () => {
  const m = await createMasker({});
  expect((await m.mask("Call Arjun Mehta at arjun@acme.io")).masked).toBe("Call [PERSON_1] at [EMAIL_1]");
  const second = await m.mask("Meet Arjun Mehta at noon, then email arjun@acme.io again");
  expect(second.masked).toMatch(/^Meet \[PERSON_1\] at /);
  expect(second.masked).toContain("email [EMAIL_1] again");
  expect(m.restore("Hi [PERSON_1], [EMAIL_1]").text).toBe("Hi Arjun Mehta, arjun@acme.io");
}, 120_000);

test("placeholder-like text the user typed is escaped, as the library's redact does", async () => {
  const m = await createMasker({});
  const { masked } = await m.mask("Tell Kim Minsu that [PERSON_7] is a placeholder");
  expect(masked).not.toContain("[PERSON_7]");
  expect(masked).toContain("PERSON_7]");
}, 120_000);

test("remask applies known values without the model, and leaves masked text as it is", async () => {
  const m = await createMasker({});
  const { masked } = await m.mask("Call Priya Raman");
  const again = m.remask("Priya Raman was here");
  expect(again).not.toContain("Priya Raman");
  expect(m.remask(masked)).toBe(masked);
  expect(m.remask(again)).toBe(again);
}, 120_000);
