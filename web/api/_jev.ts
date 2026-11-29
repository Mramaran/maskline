// Jev on OpenRouter's Decisions API. Response shape confirmed against test/fixtures/jev-decision.json
// (typesafe/jev-1.14, 2026-11-28): answers.task.choice is a label; answers.difficulty.score is a
// decimal on the 0-4 scale of the criteria (expected index), so it is rounded and shifted to 1-5.
import type { Turn } from "../src/lib/transcript.js";
import { TASKS, type Answer, type Task } from "./_route.js";

const DECISIONS_URL = "https://openrouter.ai/api/alpha/decisions";
const STATE_TURNS = 3;
const STATE_MAX_CHARS = 6000;

const QUESTIONS = {
  task: {
    type: "choice",
    instructions: "What kind of task is the last user message?",
    criteria: {
      chat: "conversation or a simple question",
      rewrite: "rewrite, translate or summarise given text",
      extraction: "pull fields or facts out of text",
      code: "write, fix or explain code",
      reasoning: "multi-step reasoning, maths or planning",
    },
  },
  difficulty: {
    type: "score",
    instructions: "How hard is this request for a language model?",
    criteria: ["trivial", "easy", "moderate", "hard", "expert"],
  },
};

export async function classify(
  turns: Turn[],
  opts: { key: string; model: string; timeoutMs?: number; fetch?: typeof fetch },
): Promise<Answer | null> {
  const { key, model, timeoutMs = 1500, fetch: f = globalThis.fetch } = opts;
  const state = turns
    .slice(-STATE_TURNS)
    .map((t) => `${t.role}: ${t.masked}`)
    .join("\n")
    .slice(-STATE_MAX_CHARS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await f(DECISIONS_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "X-OpenRouter-Title": "Maskline" },
      body: JSON.stringify({ model, state, questions: QUESTIONS }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { answers?: { task?: { choice?: unknown }; difficulty?: { score?: unknown } } };
    const task = body.answers?.task?.choice;
    const score = body.answers?.difficulty?.score;
    if (typeof task !== "string" || !TASKS.includes(task as Task)) return null;
    if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 4) return null;
    return { task: task as Task, difficulty: (Math.round(score) + 1) as Answer["difficulty"] };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
