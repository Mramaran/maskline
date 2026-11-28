import { expect, test } from "vitest";
import { handleChat } from "./chat";
import { RateLimited } from "./_model";
import type { FreeModel } from "./_route";

const ok = { turns: [{ role: "user", masked: "Hi, I'm [PERSON_1]" }] };
const table: FreeModel[] = [{ id: "a:free", quality: 3, tasks: ["chat"] }];
const deps = (over: Partial<Parameters<typeof handleChat>[1]> = {}): Parameters<typeof handleChat>[1] => ({
  model: async () => ({ text: "Hello [PERSON_1]", model: "a:free" }),
  classify: async () => ({ task: "chat" as const, difficulty: 2 as const }),
  table, ...over,
});
test("forwards masked turns and returns reply, model and route", async () => {
  const seen: any[] = [];
  const r = await handleChat(ok, deps({ model: async (s, t, m) => { seen.push([s, t, m]); return { text: "Hello [PERSON_1]", model: "a:free" }; } }));
  expect(r).toEqual({ status: 200, json: { reply: "Hello [PERSON_1]", model: "a:free", route: { task: "chat", difficulty: 2, classifier: "jev" } } });
  expect(seen[0][0]).toContain("Copy it exactly as written");
  expect(seen[0][2]).toEqual(["a:free"]);
});
test("refuses a leak and calls neither Jev nor the model", async () => {
  let called = 0;
  const r = await handleChat({ turns: [{ role: "user", masked: "mail kim@example.com" }] }, deps({ classify: async () => { called++; return null; }, model: async () => { called++; return { text: "", model: "" }; } }));
  expect(r.status).toBe(422); expect((r.json as any).leaks[0].kind).toBe("email"); expect(called).toBe(0);
});
test("Jev failing still answers on the default route", async () => {
  const r = await handleChat(ok, deps({ classify: async () => { throw new Error("down"); } }));
  expect(r.status).toBe(200); expect((r.json as any).route.classifier).toBe("default");
});
test.each([null, {}, { turns: [] }, { turns: [{ role: "assistant", masked: "x" }] }, { turns: [{ role: "user", masked: "" }] }, { turns: [{ role: "user", masked: "x".repeat(4001) }] }, { turns: Array(41).fill({ role: "user", masked: "x" }) }])("bad request %#", async (b) => {
  expect((await handleChat(b, deps())).status).toBe(400);
});
test("a model error becomes 502", async () => { expect((await handleChat(ok, deps({ model: async () => { throw new Error("x"); } }))).status).toBe(502); });
test("a rate limit becomes 429", async () => { expect((await handleChat(ok, deps({ model: async () => { throw new RateLimited(); } }))).status).toBe(429); });
test("an empty table becomes 503", async () => { expect((await handleChat(ok, deps({ table: [] }))).status).toBe(503); });
