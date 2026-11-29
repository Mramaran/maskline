import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));

test("the chat function may run long enough for chain read, Jev and a reasoning model", () => {
  expect(cfg.functions["api/chat.ts"].maxDuration).toBeGreaterThanOrEqual(60);
});
test("the browser reaches testnet REST through /lcd, and /verify serves the app", () => {
  expect(cfg.rewrites).toEqual(expect.arrayContaining([
    { source: "/lcd/:path*", destination: "https://api-testnet.qore.host/:path*" },
    { source: "/verify", destination: "/index.html" },
  ]));
});
test("/terms and /privacy serve the app", () => {
  expect(cfg.rewrites).toEqual(expect.arrayContaining([
    { source: "/terms", destination: "/index.html" },
    { source: "/privacy", destination: "/index.html" },
  ]));
});
