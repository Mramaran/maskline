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
  expect(body.max_tokens).toBe(1500);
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
