import { afterEach, expect, test, vi } from "vitest";
import { getConfig } from "./api";

afterEach(() => vi.unstubAllGlobals());

const full = { serviceAddress: "qor1svc", priceUqor: "100000", chatReady: true, filesReady: false, maxChars: 60000, maxTotalChars: 250000 };
const serve = (body: unknown) => vi.stubGlobal("fetch", async () => Response.json(body));

test("the config says whether file questions are ready, and is refused without that", async () => {
  serve(full);
  expect(await getConfig()).toEqual(full);
  const { filesReady, ...old } = full;
  serve(old);
  expect(await getConfig()).toBeNull();
});
