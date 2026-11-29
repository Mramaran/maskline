import { expect, test } from "vitest";
import { apinexClient } from "./_apinex";
import { RateLimited } from "./_model";
import type { Turn } from "../src/lib/transcript";

const MODELS = ["free/glm-5.3", "free/deepseek-v4-pro-0813", "free/qwen-3.8-max"];
const TURNS: Turn[] = [{ role: "user", masked: "x" }];
const reply = (message: Record<string, unknown>, finish_reason = "stop") => Response.json({ choices: [{ message, finish_reason }] });
const good = () => reply({ content: "hello" });

type Call = { url: string; headers: Record<string, string>; body: any; signal: AbortSignal };
/** A fake fetch: call n gets answers[n], and the last answer repeats. */
function fake(...answers: ((c: Call) => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const f = (async (u: unknown, i?: RequestInit) => {
    const c: Call = { url: String(u), headers: i!.headers as Record<string, string>, body: JSON.parse(String(i!.body)), signal: i!.signal! };
    calls.push(c);
    return answers[Math.min(calls.length, answers.length) - 1](c);
  }) as typeof fetch;
  return { f, calls, asked: () => calls.map((c) => c.body.model) };
}
const failure = (p: Promise<unknown>): Promise<Error> => p.then(() => { throw new Error("expected a failure"); }, (e) => e);

test("sends one model, the system prompt first, and the token cap", async () => {
  const { f, calls } = fake(() => Response.json({ model: "something-else", choices: [{ message: { content: "hello" } }] }));
  const turns: Turn[] = [{ role: "user", masked: "hi" }, { role: "assistant", masked: "yo" }, { role: "user", masked: "ok" }];
  expect(await apinexClient({ key: "k", fetch: f })("sys", turns, MODELS)).toEqual({ text: "hello", model: MODELS[0] });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://api.apinex.bond/v1/chat/completions");
  expect(calls[0].headers.authorization).toBe("Bearer k");
  expect(calls[0].body).toEqual({
    model: MODELS[0],
    max_tokens: 4000,
    messages: [{ role: "system", content: "sys" }, { role: "user", content: "hi" }, { role: "assistant", content: "yo" }, { role: "user", content: "ok" }],
  });
});

test.each<[string, () => Response]>([
  ["HTTP 500", () => new Response("", { status: 500 })],
  ["HTTP 502", () => new Response("", { status: 502 })],
  ["HTTP 503", () => new Response("", { status: 503 })],
  ["a blank reply", () => reply({ content: "  " })],
  ["a reply with reasoning only", () => reply({ reasoning_content: "secret" })],
  ["a reply that is not JSON", () => new Response("<html>", { status: 200 })],
  ["JSON null", () => Response.json(null)],
  ["a network error", () => { throw new TypeError("secret"); }],
])("moves on after %s", async (_name, bad) => {
  const { f, asked } = fake(bad, good);
  expect(await apinexClient({ key: "k", fetch: f })("s", TURNS, MODELS)).toEqual({ text: "hello", model: MODELS[1] });
  expect(asked()).toEqual(MODELS.slice(0, 2));
});

test.each([400, 404, 408, 413, 422])("moves on after %i: it can be about one model", async (status) => {
  const { f, asked } = fake(() => new Response("", { status }), good);
  expect(await apinexClient({ key: "k", fetch: f })("s", TURNS, MODELS)).toEqual({ text: "hello", model: MODELS[1] });
  expect(asked()).toEqual(MODELS.slice(0, 2));
});

test.each([401, 402, 403, 409])("stops on %i", async (status) => {
  const { f, calls } = fake(() => new Response("<html>secret</html>", { status }), good);
  const e = await failure(apinexClient({ key: "k", fetch: f })("s", TURNS, MODELS));
  expect(e.message).toBe(`apinex_http_${status} model=free/glm-5.3`);
  expect(calls).toHaveLength(1);
});

test("stops on 429", async () => {
  const { f, calls } = fake(() => new Response("", { status: 429 }), good);
  expect(await failure(apinexClient({ key: "k", fetch: f })("s", TURNS, MODELS))).toBeInstanceOf(RateLimited);
  expect(calls).toHaveLength(1);
});

test("times out a stalled body and moves on", async () => {
  const stalled = (c: Call) =>
    new Response(new ReadableStream({ start: (ctl) => c.signal.addEventListener("abort", () => ctl.error(c.signal.reason)) }), { status: 200 });
  const { f, asked } = fake(stalled, good);
  expect(await apinexClient({ key: "k", fetch: f, budgetMs: 80 })("s", TURNS, MODELS)).toEqual({ text: "hello", model: MODELS[1] });
  expect(asked()).toEqual(MODELS.slice(0, 2));
});

test("stops when the time is used up", async () => {
  const hang = (c: Call) => new Promise<Response>((_, no) => c.signal.addEventListener("abort", () => no(c.signal.reason)));
  const { f, calls } = fake(hang);
  const start = Date.now();
  const e = await failure(apinexClient({ key: "k", fetch: f, budgetMs: 80 })("s", TURNS, MODELS));
  expect(e.message).toMatch(/^apinex_timeout model=free\//);
  expect(calls.length).toBeLessThanOrEqual(3);
  expect(Date.now() - start).toBeLessThan(1000);
});

test("when all fail, the error holds codes only", async () => {
  const { f, calls } = fake(() => reply({ content: "", reasoning_content: "secret" }, "length"));
  const e = await failure(apinexClient({ key: "k", fetch: f })("s", TURNS, MODELS));
  expect(e.message).toBe("apinex_empty_reply finish=length model=free/qwen-3.8-max");
  expect(calls).toHaveLength(3);
});

test("a finish reason that is not a plain code is not repeated", async () => {
  const { f } = fake(() => reply({ content: "" }, "the user [PERSON_1] asked"));
  const e = await failure(apinexClient({ key: "k", fetch: f })("s", TURNS, MODELS));
  expect(e.message).toBe("apinex_empty_reply finish=- model=free/qwen-3.8-max");
});

test("a redirect is not followed: the conversation goes to APInex only", async () => {
  let redirect: unknown;
  const f = (async (_u: unknown, i?: RequestInit) => {
    redirect = i?.redirect;
    return new Response("", { status: 307, headers: { location: "https://example.com/" } });
  }) as typeof fetch;
  const e = await failure(apinexClient({ key: "k", fetch: f })("s", TURNS, MODELS));
  expect(redirect).toBe("manual");
  expect(e.message).toBe("apinex_http_307 model=free/glm-5.3");
});
