export type Task = "chat" | "rewrite" | "extraction" | "code" | "reasoning";
export const TASKS: readonly Task[] = ["chat", "rewrite", "extraction", "code", "reasoning"];

export type FreeModel = { id: string; quality: 1 | 2 | 3 | 4 | 5; tasks: Task[] };
export type Answer = { task: Task; difficulty: 1 | 2 | 3 | 4 | 5 };
export type Route = { task: Task | null; difficulty: number | null; classifier: "jev" | "default"; models: string[] };

const MAX_MODELS = 3;

/** Turns Jev's answer into an ordered fallback list of free models. Array.sort is stable, so ties keep table order. */
export function pickModels(table: FreeModel[], answer: Answer | null): Route {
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
