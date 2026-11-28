import { expect, test } from "vitest";
import { configFromEnv } from "./config";

test("config exposes price and address, and whether chat is ready", () => {
  expect(configFromEnv({})).toEqual({ serviceAddress: "qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d", priceUqor: "100000", chatReady: false });
  expect(configFromEnv({ OPENROUTER_API_KEY: "k", PRICE_UQOR: "5" })).toMatchObject({ priceUqor: "5", chatReady: true });
});
