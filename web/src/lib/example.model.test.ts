// @vitest-environment node
import { expect, test } from "vitest";
import { findLeaks } from "../../shared/leakCheck";
import { EXAMPLE } from "./example";
import { createMasker } from "./masker";

test("the start screen's example shows exactly what the masker sends", async () => {
  const m = await createMasker({});
  expect((await m.mask(EXAMPLE.text)).masked).toBe(EXAMPLE.masked);
  expect(findLeaks(EXAMPLE.masked)).toEqual([]);
}, 120_000);
