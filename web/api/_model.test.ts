import { expect, test } from "vitest";
import chat from "../test/fixtures/openrouter-chat.json";
import { openRouterClient, RateLimited } from "./_model";

test("reads text and model from the real response", async () => {
  const c = openRouterClient({ key: "k", fetch: (async () => Response.json(chat)) as typeof fetch });
  const r = await c("sys", [{ role: "user", masked: "hi" }], ["a:free"]);
  expect(r.text).toBe((chat as any).choices[0].message.content);
  expect(r.model).toBe("liquid/lfm-3-1.7b:free");
});
test("sends the models list, the system prompt first, and room for reasoning", async () => {
  let body: any;
  const c = openRouterClient({ key: "k", fetch: (async (_u: unknown, i?: RequestInit) => { body = JSON.parse(String(i!.body)); return Response.json(chat); }) as typeof fetch });
  await c("sys", [{ role: "user", masked: "hi" }, { role: "assistant", masked: "yo" }, { role: "user", masked: "ok" }], ["a:free", "b:free"]);
  expect(body.models).toEqual(["a:free", "b:free"]);
  expect(body.messages).toEqual([{ role: "system", content: "sys" }, { role: "user", content: "hi" }, { role: "assistant", content: "yo" }, { role: "user", content: "ok" }]);
  expect(body.max_tokens).toBe(4000);
});
test("429 throws RateLimited", async () => {
  const c = openRouterClient({ key: "k", fetch: (async () => Response.json({}, { status: 429 })) as typeof fetch });
  await expect(c("s", [{ role: "user", masked: "x" }], ["a:free"])).rejects.toBeInstanceOf(RateLimited);
});
test("other errors and empty replies throw", async () => {
  const bad = openRouterClient({ key: "k", fetch: (async () => Response.json({}, { status: 500 })) as typeof fetch });
  await expect(bad("s", [{ role: "user", masked: "x" }], ["a:free"])).rejects.toThrow();
  const empty = structuredClone(chat) as any; empty.choices[0].message.content = "";
  const e = openRouterClient({ key: "k", fetch: (async () => Response.json(empty)) as typeof fetch });
  await expect(e("s", [{ role: "user", masked: "x" }], ["a:free"])).rejects.toThrow();
});
test("an empty reply says why: the finish reason and the model", async () => {
  const empty = structuredClone(chat) as any;
  empty.choices[0].message.content = "";
  empty.choices[0].finish_reason = "length";
  empty.model = "nvidia/x:free";
  const e = openRouterClient({ key: "k", fetch: (async () => Response.json(empty)) as typeof fetch });
  await expect(e("s", [{ role: "user", masked: "x" }], ["a"])).rejects.toThrow("openrouter_empty_reply finish=length model=nvidia/x:free");
});
test("an empty reply falls through to the next model in the same request", async () => {
  const bodies: any[] = [];
  const reply = (model: string, content: string) => ({ ...structuredClone(chat), model, choices: [{ ...(chat as any).choices[0], message: { ...(chat as any).choices[0].message, content }, finish_reason: content ? "stop" : "length" }] });
  const answers = [reply("a:free", ""), reply("b:free", "hello")];
  const c = openRouterClient({ key: "k", fetch: (async (_u: unknown, i?: RequestInit) => { bodies.push(JSON.parse(String(i!.body))); return Response.json(answers.shift()); }) as typeof fetch });
  const r = await c("s", [{ role: "user", masked: "x" }], ["a:free", "b:free", "c:free"]);
  expect(r).toEqual({ text: "hello", model: "b:free" });
  expect(bodies.map((b) => b.models)).toEqual([["a:free", "b:free", "c:free"], ["b:free", "c:free"]]);
});
test("when every model replies empty, the error says so", async () => {
  const empty = { ...structuredClone(chat), model: "x", choices: [{ ...(chat as any).choices[0], message: { content: "" }, finish_reason: "length" }] };
  let calls = 0;
  const c = openRouterClient({ key: "k", fetch: (async () => { calls++; return Response.json(empty); }) as typeof fetch });
  await expect(c("s", [{ role: "user", masked: "x" }], ["a:free", "b:free"])).rejects.toThrow(/openrouter_empty_reply/);
  expect(calls).toBe(2);
});
test("all attempts share one time limit", async () => {
  const signals: unknown[] = [];
  const contents = ["", "hello"];
  const f = (async (_u: unknown, i?: RequestInit) => {
    signals.push(i?.signal);
    return Response.json({ model: "a:free", choices: [{ message: { content: contents.shift() }, finish_reason: "stop" }] });
  }) as typeof fetch;
  await openRouterClient({ key: "k", fetch: f })("s", [{ role: "user", masked: "x" }], ["a:free", "b:free"]);
  expect(signals).toHaveLength(2);
  expect(signals[0]).toBeInstanceOf(AbortSignal);
  expect(signals[1]).toBe(signals[0]);
});
test("a reply that is not JSON, or has odd fields, puts none of its text in the error", async () => {
  const ask = (res: () => Response) =>
    openRouterClient({ key: "k", fetch: (async () => res()) as typeof fetch })("s", [{ role: "user", masked: "x" }], ["a:free"]).then(
      () => "no error",
      (e: Error) => e.message,
    );
  expect(await ask(() => new Response("secret text", { status: 200 }))).toBe("openrouter_bad_reply");
  expect(await ask(() => Response.json({ model: "secret text", choices: [{ message: { content: "" }, finish_reason: "secret text" }] }))).toBe(
    "openrouter_empty_reply finish=- model=-",
  );
});
