import { expect, test } from "vitest";
import { configFromEnv } from "./config";

test("config exposes price and address, and whether chat is ready", () => {
  expect(configFromEnv({})).toMatchObject({ serviceAddress: "qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d", priceUqor: "100000", chatReady: false });
  expect(configFromEnv({ OPENROUTER_API_KEY: "k", PRICE_UQOR: "5" })).toMatchObject({ priceUqor: "5", chatReady: true });
});

test("each provider's key makes only its own kind of question ready", () => {
  expect(configFromEnv({})).toMatchObject({ chatReady: false, filesReady: false });
  expect(configFromEnv({ APINEX_API_KEY: "k" })).toMatchObject({ chatReady: false, filesReady: true });
  expect(configFromEnv({ OPENROUTER_API_KEY: "k" })).toMatchObject({ chatReady: true, filesReady: false });
  expect(configFromEnv({ APINEX_API_KEY: "  " })).toMatchObject({ filesReady: false });
});

test("config gives the page the message and conversation size limits", async () => {
  const { maxTotalCharsFor } = await import("./_route");
  const table = (await import("./free-models.json")).default.models as import("./_route").FreeModel[];
  expect(configFromEnv({})).toMatchObject({ maxChars: 60000, maxTotalChars: maxTotalCharsFor(table) });
});
