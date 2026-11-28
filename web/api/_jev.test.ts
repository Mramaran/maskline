import { expect, test } from "vitest";
import decision from "../test/fixtures/jev-decision.json";
import type { Turn } from "../src/lib/transcript";
import { classify } from "./_jev";

const turns: Turn[] = [{ role: "user", masked: "Please rewrite my note to [PERSON_2] more politely." }];
const reply = (status: number, body: unknown) => (async () => Response.json(body, { status })) as typeof fetch;

test("reads the real decision: rewrite, and score 0.6 on 0-4 becomes difficulty 2", async () => {
  expect(await classify(turns, { key: "k", model: "m", fetch: reply(200, decision) })).toEqual({ task: "rewrite", difficulty: 2 });
});
test("score maps by rounding onto 1-5", async () => {
  const at = (score: number) => { const d = structuredClone(decision) as any; d.answers.difficulty.score = score; return d; };
  expect((await classify(turns, { key: "k", model: "m", fetch: reply(200, at(0)) }))!.difficulty).toBe(1);
  expect((await classify(turns, { key: "k", model: "m", fetch: reply(200, at(2.5)) }))!.difficulty).toBe(4);
  expect((await classify(turns, { key: "k", model: "m", fetch: reply(200, at(4)) }))!.difficulty).toBe(5);
});
test("non-2xx gives null", async () => { expect(await classify(turns, { key: "k", model: "m", fetch: reply(402, {}) })).toBeNull(); });
test("an unexpected shape gives null", async () => { expect(await classify(turns, { key: "k", model: "m", fetch: reply(200, { answers: { task: { choice: "poetry" } } }) })).toBeNull(); });
test("an out-of-range score gives null", async () => {
  const d = structuredClone(decision) as any; d.answers.difficulty.score = 7;
  expect(await classify(turns, { key: "k", model: "m", fetch: reply(200, d) })).toBeNull();
});
test("a timeout gives null", async () => {
  const slow = ((_u: unknown, i?: RequestInit) => new Promise((_, rej) => i?.signal?.addEventListener("abort", () => rej(new Error("aborted"))))) as typeof fetch;
  expect(await classify(turns, { key: "k", model: "m", timeoutMs: 10, fetch: slow })).toBeNull();
});
test("sends masked text only, and the last 3 turns at most", async () => {
  let body: any; let auth = "";
  const f = (async (_u: unknown, i?: RequestInit) => { body = JSON.parse(String(i!.body)); auth = new Headers(i!.headers).get("authorization") ?? ""; return Response.json(decision); }) as typeof fetch;
  const many: Turn[] = ["a", "b", "c", "d"].map(x => ({ role: "user", masked: x }));
  await classify(many, { key: "k", model: "typesafe/jev-1.14", fetch: f });
  expect(body.model).toBe("typesafe/jev-1.14");
  expect(body.state).toBe("user: b\nuser: c\nuser: d");
  expect(Object.keys(body.questions)).toEqual(["task", "difficulty"]);
  expect(auth).toBe("Bearer k");
});
