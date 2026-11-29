import { LIMITS } from "../shared/limits.js";

export type Task = "chat" | "rewrite" | "extraction" | "code" | "reasoning";
export const TASKS: readonly Task[] = ["chat", "rewrite", "extraction", "code", "reasoning"];

/** `maxInputChars`: the largest conversation (masked characters) the model answered in the long-input probe; none means no known limit. */
/** `attachments`: answered a simple question about a long attached file correctly in the probe; file conversations go only to these. */
export type FreeModel = { id: string; quality: 1 | 2 | 3 | 4 | 5; tasks: Task[]; maxInputChars?: number; attachments?: boolean };
export type Answer = { task: Task; difficulty: 1 | 2 | 3 | 4 | 5 };
export type Route = { task: Task | null; difficulty: number | null; classifier: "jev" | "default" | "file"; models: string[] };

const MAX_MODELS = 3;

/** Turns Jev's answer into an ordered fallback list of free models. Array.sort is stable, so ties keep table order. */
export function pickModels(all: FreeModel[], answer: Answer | null, totalChars = 0, hasFile = false): Route {
  const table = all.filter((m) => m.maxInputChars === undefined || m.maxInputChars >= totalChars);
  const forFiles = hasFile ? table.filter((m) => m.attachments) : [];
  if (forFiles.length > 0) {
    const models = [...forFiles].sort((a, b) => b.quality - a.quality).slice(0, MAX_MODELS).map((m) => m.id);
    return { task: null, difficulty: null, classifier: "file", models };
  }
  if (!answer) {
    const models = [...table].sort((a, b) => b.quality - a.quality).slice(0, MAX_MODELS).map((m) => m.id);
    return { task: null, difficulty: null, classifier: "default", models };
  }
  const matching = table.filter((m) => m.tasks.includes(answer.task));
  const candidates = matching.length > 0 ? matching : table;
  const models = [...candidates]
    .sort((a, b) => Math.abs(a.quality - answer.difficulty) - Math.abs(b.quality - answer.difficulty) || b.quality - a.quality)
    .slice(0, MAX_MODELS)
    .map((m) => m.id);
  return { task: answer.task, difficulty: answer.difficulty, classifier: "jev", models };
}

/** The largest conversation at least two models accept, capped at `LIMITS.maxTotalChars`. */
export function maxTotalCharsFor(table: FreeModel[]): number {
  if (table.length < 2) return LIMITS.maxTotalChars;
  const sizes = table.map((m) => m.maxInputChars ?? LIMITS.maxTotalChars).sort((a, b) => b - a);
  return Math.min(sizes[1], LIMITS.maxTotalChars);
}
