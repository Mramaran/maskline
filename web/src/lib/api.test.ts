import { afterEach, expect, test, vi } from "vitest";
import { getConfig } from "./api";

afterEach(() => vi.unstubAllGlobals());

const full = { serviceAddress: "qor1svc", priceUqor: "100000", chatReady: true, maxChars: 60000, maxTotalChars: 250000 };
const serve = (body: unknown) => vi.stubGlobal("fetch", async () => Response.json(body));

test("the config is read, and refused when a value is missing", async () => {
  serve(full);
  expect(await getConfig()).toEqual(full);
  const { chatReady, ...partial } = full;
  serve(partial);
  expect(await getConfig()).toBeNull();
});
