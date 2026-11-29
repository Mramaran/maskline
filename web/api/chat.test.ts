import { expect, test, vi } from "vitest";
import { chatFromEnv, handleChat } from "./chat";
import fileModels from "./file-models.json";
import { RateLimited } from "./_model";
import type { FreeModel } from "./_route";
import fixture from "../test/fixtures/tx-hybrid.json";
import { buildMemoV2, transcriptHash, type Turn } from "../src/lib/transcript";

const TX = "a".repeat(64);
const ok = { turns: [{ role: "user", masked: "Hi, I'm [PERSON_1]" }], txHash: TX };
const table: FreeModel[] = [{ id: "a:free", quality: 3, tasks: ["chat"] }];
const deps = (over: Partial<Parameters<typeof handleChat>[1]> = {}): Parameters<typeof handleChat>[1] => ({
  model: async () => ({ text: "Hello [PERSON_1]", model: "a:free" }),
  classify: async () => ({ task: "chat" as const, difficulty: 2 as const }),
  verifyReceipt: async () => ({ ok: true as const }),
  table, files: null, ...over,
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
  const r = await handleChat({ turns: [{ role: "user", masked: "mail kim@example.com" }], txHash: TX }, deps({ classify: async () => { called++; return null; }, model: async () => { called++; return { text: "", model: "" }; } }));
  expect(r.status).toBe(422); expect((r.json as any).leaks[0].kind).toBe("email"); expect(called).toBe(0);
});
test("Jev failing still answers on the default route", async () => {
  const r = await handleChat(ok, deps({ classify: async () => { throw new Error("down"); } }));
  expect(r.status).toBe(200); expect((r.json as any).route.classifier).toBe("default");
});
test.each([null, {}, { turns: [], txHash: TX }, { turns: [{ role: "assistant", masked: "x" }], txHash: TX }, { turns: [{ role: "user", masked: "" }], txHash: TX }, { turns: [{ role: "user", masked: "x".repeat(60_001) }], txHash: TX }, { turns: Array(41).fill({ role: "user", masked: "x" }), txHash: TX }])("bad request %#", async (b) => {
  expect((await handleChat(b, deps())).status).toBe(400);
});
test("a model error becomes 502", async () => { expect((await handleChat(ok, deps({ model: async () => { throw new Error("x"); } }))).status).toBe(502); });
test("a rate limit becomes 429", async () => { expect((await handleChat(ok, deps({ model: async () => { throw new RateLimited(); } }))).status).toBe(429); });
test("an empty table becomes 503", async () => { expect((await handleChat(ok, deps({ table: [] }))).status).toBe(503); });

test("without OPENROUTER_API_KEY the endpoint says not_configured and calls nothing", async () => {
  const { chatFromEnv } = await import("./chat");
  let called = false;
  const r = await chatFromEnv(ok, {}, (async () => { called = true; return Response.json({}); }) as typeof fetch);
  expect(r).toEqual({ status: 503, json: { error: "not_configured" } });
  expect(called).toBe(false);
});
// A paid copy of the real transaction for the given turns (see _receipt.test.ts).
async function paidTx(turns: { role: "user" | "assistant"; masked: string }[]) {
  const t = structuredClone(fixture) as any;
  t.tx.body.messages[0].to_address = "qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d";
  t.tx.body.messages[0].amount = [{ denom: "uqor", amount: "100000" }];
  t.tx.body.memo = buildMemoV2({ hash: await transcriptHash(turns), policy: 1, turns: turns.length, masked: 1 });
  return t;
}
const NOW = Date.parse("2026-11-28T14:50:00Z");
test("with a key, the receipt is read, then Jev and the model are called", async () => {
  const { chatFromEnv } = await import("./chat");
  const urls: string[] = [];
  const tx = await paidTx(ok.turns as any);
  let txReads = 0;
  const f = (async (u: unknown, i?: RequestInit) => {
    urls.push(String(u));
    if (String(u).includes("/cosmos/tx/")) return ++txReads === 1 ? new Response("", { status: 404 }) : Response.json(tx);
    if (String(u).includes("decisions")) return Response.json({ answers: { task: { choice: "chat" }, difficulty: { score: 0 } } });
    const body = JSON.parse(String(i!.body));
    return Response.json({ model: body.models[0], choices: [{ message: { content: "Hello [PERSON_1]" } }] });
  }) as typeof fetch;
  const r = await chatFromEnv(ok, { OPENROUTER_API_KEY: "k" }, f, NOW, 0);
  expect(r.status).toBe(200);
  expect((r.json as any).route).toEqual({ task: "chat", difficulty: 1, classifier: "jev" });
  expect(txReads).toBe(2);
  expect(urls.filter((u) => u.includes("/cosmos/tx/"))[0]).toBe(`https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/${TX.toUpperCase()}`);
  expect(urls.slice(-2)).toEqual(["https://openrouter.ai/api/alpha/decisions", "https://openrouter.ai/api/v1/chat/completions"]);
});
test("with a key, an unpaid receipt is 402 and nothing else is called", async () => {
  const { chatFromEnv } = await import("./chat");
  const tx = await paidTx(ok.turns as any); tx.tx.body.messages[0].amount[0].amount = "1";
  const urls: string[] = [];
  const f = (async (u: unknown) => { urls.push(String(u)); return Response.json(tx); }) as typeof fetch;
  expect(await chatFromEnv(ok, { OPENROUTER_API_KEY: "k" }, f, NOW, 0)).toEqual({ status: 402, json: { error: "not_paid" } });
  expect(urls.every((u) => u.includes("/cosmos/tx/"))).toBe(true);
});
test("a missing or malformed txHash is 400", async () => {
  expect((await handleChat({ turns: ok.turns }, deps())).status).toBe(400);
  expect((await handleChat({ ...ok, txHash: "xyz" }, deps())).status).toBe(400);
});
test("a failed receipt check is 402 and calls neither Jev nor the model", async () => {
  let called = 0;
  const r = await handleChat(ok, deps({ verifyReceipt: async () => ({ ok: false, error: "not_paid" }), classify: async () => { called++; return null; }, model: async () => { called++; return { text: "", model: "" }; } }));
  expect(r).toEqual({ status: 402, json: { error: "not_paid" } }); expect(called).toBe(0);
});
test("a leak is refused before the receipt is checked", async () => {
  let checked = false;
  await handleChat({ turns: [{ role: "user", masked: "mail kim@example.com" }], txHash: TX }, deps({ verifyReceipt: async () => { checked = true; return { ok: true }; } }));
  expect(checked).toBe(false);
});

test("a long AI reply earlier in the conversation is accepted", async () => {
  const r = await handleChat({ turns: [{ role: "user", masked: "q" }, { role: "assistant", masked: "y".repeat(5000) }, { role: "user", masked: "and?" }], txHash: TX }, deps());
  expect(r.status).toBe(200);
});
test("a pattern inside an AI reply is not a leak; only the user's messages are checked", async () => {
  const r = await handleChat({ turns: [{ role: "user", masked: "q" }, { role: "assistant", masked: "Write to support@example.com or call 1234567890" }, { role: "user", masked: "thanks" }], txHash: TX }, deps());
  expect(r.status).toBe(200);
});

/** n characters of short words: the leak check is slow on long runs without spaces, which real text does not have. */
const text = (n: number) => "x ".repeat(Math.ceil(n / 2)).slice(0, n);
test("a user message of 60,000 characters is accepted; 60,001 is refused before the receipt is read", async () => {
  expect((await handleChat({ turns: [{ role: "user", masked: text(60_000) }], txHash: TX }, deps())).status).toBe(200);
  let read = 0;
  const r = await handleChat({ turns: [{ role: "user", masked: text(60_001) }], txHash: TX }, deps({ verifyReceipt: async () => { read++; return { ok: true as const }; } }));
  expect(r.status).toBe(400);
  expect(read).toBe(0);
});
test("a conversation over 250,000 characters is refused before the receipt is read", async () => {
  const legal = [
    { role: "user", masked: text(60_000) }, { role: "assistant", masked: text(16_000) },
    { role: "user", masked: text(60_000) }, { role: "assistant", masked: text(16_000) },
    { role: "user", masked: text(60_000) }, { role: "assistant", masked: text(16_000) },
    { role: "user", masked: text(22_001) },
  ];
  expect(legal.reduce((n, t) => n + t.masked.length, 0)).toBe(250_001);
  let read = 0;
  const r = await handleChat({ turns: legal, txHash: TX }, deps({ verifyReceipt: async () => { read++; return { ok: true as const }; } }));
  expect(r.status).toBe(400);
  expect(read).toBe(0);
  legal[6].masked = text(22_000);
  expect((await handleChat({ turns: legal, txHash: TX }, deps())).status).toBe(200);
});
test("the conversation limit follows the second-largest model input limit", async () => {
  const small: FreeModel[] = [
    { id: "a", quality: 5, tasks: ["chat"], maxInputChars: 1000 },
    { id: "b", quality: 4, tasks: ["chat"], maxInputChars: 1000 },
    { id: "c", quality: 3, tasks: ["chat"] },
  ];
  let read = 0;
  const r = await handleChat({ turns: [{ role: "user", masked: text(1500) }], txHash: TX }, deps({ table: small, verifyReceipt: async () => { read++; return { ok: true as const }; } }));
  expect(r.status).toBe(400);
  expect(read).toBe(0);
});
test("models whose input limit is below the conversation size are not asked", async () => {
  const mixed: FreeModel[] = [
    { id: "small", quality: 5, tasks: ["chat"], maxInputChars: 100 },
    { id: "big", quality: 3, tasks: ["chat"] },
    { id: "big2", quality: 2, tasks: ["chat"] },
  ];
  const seen: string[][] = [];
  const r = await handleChat({ turns: [{ role: "user", masked: text(500) }], txHash: TX }, deps({ table: mixed, model: async (_s, _t, m) => { seen.push(m); return { text: "ok", model: m[0] }; } }));
  expect(r.status).toBe(200);
  expect(seen[0]).not.toContain("small");
  expect(seen[0]).toHaveLength(2);
});
test("a model failure logs its reason code, never the text", async () => {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((l: string) => void lines.push(l));
  await handleChat(ok, deps({ model: async () => { throw new Error("openrouter_empty_reply finish=length model=m"); } }));
  spy.mockRestore();
  expect(JSON.parse(lines.at(-1)!)).toMatchObject({ status: 502, reason: "openrouter_empty_reply finish=length model=m" });
  expect(lines.join("")).not.toContain("PERSON_1");
});

// ---- file conversations: APInex only ----

const fileTurns: Turn[] = [{ role: "user", masked: "--- attached: s.pdf ---\nrow\n--- end of attached file ---\n\ntotal?" }];
const followUp: Turn[] = [...fileTurns, { role: "assistant", masked: "500" }, { role: "user", masked: "why?" }];
/** Jev and the OpenRouter model, as spies. */
const others = () => ({ classify: vi.fn(async () => null), model: vi.fn(async () => ({ text: "wrong", model: "wrong" })) });

test.each([["the first question", fileTurns], ["a follow-up", followUp]])("a file conversation goes only to the file models: %s", async (_name, turns) => {
  const o = others();
  const seen: unknown[] = [];
  const files = { model: async (_s: string, t: Turn[], m: string[]) => { seen.push(t, m); return { text: "500", model: m[0] }; }, models: ["f1", "f2"] };
  const r = await handleChat({ turns, txHash: TX }, deps({ ...o, files }));
  expect(r).toEqual({ status: 200, json: { reply: "500", model: "f1", route: { task: null, difficulty: null, classifier: "file" } } });
  expect(seen).toEqual([turns, ["f1", "f2"]]);
  expect(o.classify).not.toHaveBeenCalled();
  expect(o.model).not.toHaveBeenCalled();
});
test.each([[502, new Error("apinex_timeout model=f1")], [429, new RateLimited()]])("a file model failure never falls back: %i", async (status, error) => {
  const o = others();
  const r = await handleChat({ turns: fileTurns, txHash: TX }, deps({ ...o, files: { model: async () => { throw error; }, models: ["f1"] } }));
  expect(r.status).toBe(status);
  expect(o.classify).not.toHaveBeenCalled();
  expect(o.model).not.toHaveBeenCalled();
});
test("a missing provider is refused before the receipt is read", async () => {
  const verifyReceipt = vi.fn(async () => ({ ok: true as const }));
  const files = { model: async () => ({ text: "x", model: "f1" }), models: ["f1"] };
  const refused = { status: 503, json: { error: "not_configured" } };
  expect(await handleChat({ turns: fileTurns, txHash: TX }, deps({ verifyReceipt, files: null }))).toEqual(refused);
  expect(await handleChat(ok, deps({ verifyReceipt, model: null, files }))).toEqual(refused);
  expect(verifyReceipt).not.toHaveBeenCalled();
});
test("a leak in a file conversation is refused first", async () => {
  const turns = [{ role: "user", masked: fileTurns[0].masked.replace("row", "kim@example.com") }];
  expect((await handleChat({ turns, txHash: TX }, deps({ files: null }))).status).toBe(422);
});
test("a file conversation works with no OpenRouter models", async () => {
  const files = { model: async () => ({ text: "500", model: "f1" }), models: ["f1"] };
  expect((await handleChat({ turns: fileTurns, txHash: TX }, deps({ table: [], model: null, files }))).status).toBe(200);
});
test.each<[string, Record<string, string>]>([
  ["both keys", { OPENROUTER_API_KEY: "k", APINEX_API_KEY: "a" }],
  ["only the APInex key", { APINEX_API_KEY: "a" }],
])("with %s, a paid file question calls only the chain and APInex", async (_name, env) => {
  const tx = await paidTx(fileTurns);
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (u: unknown, init?: RequestInit) => {
    calls.push({ url: String(u), init });
    return String(u).includes("/cosmos/tx/") ? Response.json(tx) : Response.json({ choices: [{ message: { content: "500" } }] });
  }) as typeof fetch;
  expect((await chatFromEnv({ turns: fileTurns, txHash: TX }, env, f, NOW, 0)).status).toBe(200);
  expect(calls.some((c) => c.url.includes("openrouter.ai"))).toBe(false);
  const last = calls.at(-1)!;
  expect(last.url).toBe("https://api.apinex.bond/v1/chat/completions");
  expect((last.init!.headers as Record<string, string>).authorization).toBe("Bearer a");
  expect(JSON.parse(String(last.init!.body)).model).toBe("free/glm-5.3");
});
test("the shipped file models", () => {
  expect(fileModels.models).toEqual(["free/glm-5.3", "free/deepseek-v4-pro-0813", "free/qwen-3.8-max"]);
});
test.each([["a file conversation", fileTurns], ["a normal one", ok.turns as Turn[]]])("a 4,000-token reply does not block a follow-up: %s", async (_name, first) => {
  const files = { model: async () => ({ text: "x", model: "f1" }), models: ["f1"] };
  const turns = [...first, { role: "assistant", masked: text(40_000) }, { role: "user", masked: "why?" }];
  expect((await handleChat({ turns, txHash: TX }, deps({ files }))).status).toBe(200);
});
