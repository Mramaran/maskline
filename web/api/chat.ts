import { findLeaks } from "../shared/leakCheck.js";
import { LIMITS } from "../shared/limits.js";
import { fetchTx } from "../src/lib/chain.js";
import { isFileConversation } from "../src/lib/message.js";
import type { Turn } from "../src/lib/transcript.js";
import { classify } from "./_jev.js";
import { openRouterClient, RateLimited, type ModelClient } from "./_model.js";
import { checkReceipt, type ReceiptError } from "./_receipt.js";
import { maxTotalCharsFor, pickModels, type Answer, type FreeModel } from "./_route.js";
import freeModels from "./free-models.json" with { type: "json" };

export const SYSTEM_PROMPT =
  "You are a helpful assistant. Text in square brackets with a label and a number, such as [PERSON_n], stands for a value hidden from you. Copy it exactly as written, brackets included, wherever you refer to it. Never guess what a hidden value is.";

export { LIMITS };

export type ChatDeps = {
  model: ModelClient;
  classify: (turns: Turn[]) => Promise<Answer | null>;
  verifyReceipt: (turns: Turn[], txHash: string) => Promise<{ ok: true } | { ok: false; error: ReceiptError }>;
  table: FreeModel[];
};

const TX_HASH = /^(0x)?[0-9a-fA-F]{64}$/;

type Result = { status: number; json: unknown };

/** User messages (file + question) up to `LIMITS.maxChars`, replies up to `maxAssistantChars`, all together up to `maxTotalChars`. */
function parseTurns(body: unknown, maxTotalChars: number): Turn[] | null {
  if (typeof body !== "object" || body === null) return null;
  const turns = (body as { turns?: unknown }).turns;
  if (!Array.isArray(turns) || turns.length < 1 || turns.length > LIMITS.maxTurns) return null;
  const out: Turn[] = [];
  for (const t of turns) {
    if (typeof t !== "object" || t === null) return null;
    const { role, masked } = t as { role?: unknown; masked?: unknown };
    if (role !== "user" && role !== "assistant") return null;
    const max = role === "user" ? LIMITS.maxChars : LIMITS.maxAssistantChars;
    if (typeof masked !== "string" || masked.length === 0 || masked.length > max) return null;
    out.push({ role, masked });
  }
  if (out.reduce((n, t) => n + t.masked.length, 0) > maxTotalChars) return null;
  return out[out.length - 1].role === "user" ? out : null;
}

/** Sizes and choices only; never the text. */
function log(fields: Record<string, unknown>) {
  console.log(JSON.stringify({ at: "api/chat", ...fields }));
}

export async function handleChat(body: unknown, deps: ChatDeps): Promise<Result> {
  const turns = parseTurns(body, maxTotalCharsFor(deps.table));
  const txHash = (body as { txHash?: unknown } | null)?.txHash;
  if (!turns || typeof txHash !== "string" || !TX_HASH.test(txHash)) {
    log({ status: 400 });
    return { status: 400, json: { error: "bad_request" } };
  }
  const size = { turns: turns.length, chars: turns.reduce((n, t) => n + t.masked.length, 0) };

  // Only the user's messages can carry the user's data; the model never saw real values.
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].role !== "user") continue;
    const leaks = findLeaks(turns[i].masked);
    if (leaks.length > 0) {
      log({ ...size, status: 422, leaks: leaks.length });
      return { status: 422, json: { error: "leak", turn: i, leaks } };
    }
  }

  const paid = await deps.verifyReceipt(turns, txHash);
  if (!paid.ok) {
    log({ ...size, status: 402, receipt: paid.error });
    return { status: 402, json: { error: paid.error } };
  }

  // File conversations have their own models, so Jev's answer would not be used.
  const hasFile = isFileConversation(turns);
  const answer = hasFile ? null : await deps.classify(turns).catch(() => null);
  const route = pickModels(deps.table, answer, size.chars, hasFile);
  const routeInfo = { task: route.task, difficulty: route.difficulty, classifier: route.classifier };
  if (route.models.length === 0) {
    log({ ...size, ...routeInfo, status: 503 });
    return { status: 503, json: { error: "no_models" } };
  }

  try {
    const { text, model } = await deps.model(SYSTEM_PROMPT, turns, route.models);
    log({ ...size, ...routeInfo, model, status: 200 });
    return { status: 200, json: { reply: text, model, route: routeInfo } };
  } catch (e) {
    if (e instanceof RateLimited) {
      log({ ...size, ...routeInfo, status: 429 });
      return { status: 429, json: { error: "rate_limited" } };
    }
    log({ ...size, ...routeInfo, status: 502, reason: e instanceof Error ? e.message.slice(0, 160) : "unknown" });
    return { status: 502, json: { error: "model_failed" } };
  }
}

/** Confirmed live on 2026-11-28; override with JEV_MODEL. */
export const DEFAULT_JEV_MODEL = "typesafe/jev-1.14";

type Env = Record<string, string | undefined>;

export const DEFAULT_SERVICE_ADDRESS = "qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d";
export const DEFAULT_PRICE_UQOR = "100000";
const RECEIPT_MAX_AGE_MS = 15 * 60 * 1000;
const DEFAULT_REST = "https://api-testnet.qore.host";

/** Wires the real OpenRouter clients from environment variables. No key: 503, nothing is called. */
export async function chatFromEnv(
  body: unknown,
  env: Env,
  f: typeof fetch = globalThis.fetch,
  nowMs: number = Date.now(),
  retryDelayMs = 1000,
): Promise<Result> {
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) {
    log({ status: 503, reason: "not_configured" });
    return { status: 503, json: { error: "not_configured" } };
  }
  const jevModel = env.JEV_MODEL?.trim() || DEFAULT_JEV_MODEL;
  return handleChat(body, {
    model: openRouterClient({ key, fetch: f, referer: env.APP_URL }),
    classify: (turns) => classify(turns, { key, model: jevModel, fetch: f }),
    verifyReceipt: async (turns, txHash) => {
      const tx = await fetchTx(txHash, { tries: 4, delayMs: retryDelayMs, fetch: f, rest: env.QORE_REST_URL?.trim() || DEFAULT_REST });
      const r = await checkReceipt(tx, turns, receiptConfigFromEnv(env), nowMs);
      return r.ok ? { ok: true } : r;
    },
    table: freeModels.models as FreeModel[],
  });
}

type VercelRequest = { method?: string; body?: unknown };
type VercelResponse = { status(code: number): VercelResponse; json(body: unknown): void; setHeader(name: string, value: string): void };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("allow", "POST");
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const r = await chatFromEnv(req.body, process.env);
  res.status(r.status).json(r.json);
}

export function receiptConfigFromEnv(env: Env) {
  const price = env.PRICE_UQOR?.trim() || DEFAULT_PRICE_UQOR;
  return {
    serviceAddress: env.MASKLINE_SERVICE_ADDRESS?.trim() || DEFAULT_SERVICE_ADDRESS,
    priceUqor: BigInt(/^[0-9]+$/.test(price) ? price : DEFAULT_PRICE_UQOR),
    maxAgeMs: RECEIPT_MAX_AGE_MS,
  };
}
