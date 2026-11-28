import { findLeaks } from "../shared/leakCheck";
import type { Turn } from "../src/lib/transcript";
import { RateLimited, type ModelClient } from "./_model";
import { pickModels, type Answer, type FreeModel } from "./_route";

export const SYSTEM_PROMPT =
  "You are a helpful assistant. Text in square brackets with a label and a number, such as [PERSON_n], stands for a value hidden from you. Copy it exactly as written, brackets included, wherever you refer to it. Never guess what a hidden value is.";

export const LIMITS = { maxTurns: 40, maxChars: 4000 };

export type ChatDeps = {
  model: ModelClient;
  classify: (turns: Turn[]) => Promise<Answer | null>;
  table: FreeModel[];
};

type Result = { status: number; json: unknown };

function parseTurns(body: unknown): Turn[] | null {
  if (typeof body !== "object" || body === null) return null;
  const turns = (body as { turns?: unknown }).turns;
  if (!Array.isArray(turns) || turns.length < 1 || turns.length > LIMITS.maxTurns) return null;
  const out: Turn[] = [];
  for (const t of turns) {
    if (typeof t !== "object" || t === null) return null;
    const { role, masked } = t as { role?: unknown; masked?: unknown };
    if (role !== "user" && role !== "assistant") return null;
    if (typeof masked !== "string" || masked.length === 0 || masked.length > LIMITS.maxChars) return null;
    out.push({ role, masked });
  }
  return out[out.length - 1].role === "user" ? out : null;
}

/** Sizes and choices only; never the text. */
function log(fields: Record<string, unknown>) {
  console.log(JSON.stringify({ at: "api/chat", ...fields }));
}

export async function handleChat(body: unknown, deps: ChatDeps): Promise<Result> {
  const turns = parseTurns(body);
  if (!turns) {
    log({ status: 400 });
    return { status: 400, json: { error: "bad_request" } };
  }
  const size = { turns: turns.length, chars: turns.reduce((n, t) => n + t.masked.length, 0) };

  for (let i = 0; i < turns.length; i++) {
    const leaks = findLeaks(turns[i].masked);
    if (leaks.length > 0) {
      log({ ...size, status: 422, leaks: leaks.length });
      return { status: 422, json: { error: "leak", turn: i, leaks } };
    }
  }

  let answer: Answer | null = null;
  try {
    answer = await deps.classify(turns);
  } catch {
    answer = null;
  }
  const route = pickModels(deps.table, answer);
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
    log({ ...size, ...routeInfo, status: 502 });
    return { status: 502, json: { error: "model_failed" } };
  }
}
