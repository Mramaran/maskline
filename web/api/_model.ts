import type { Turn } from "../src/lib/transcript";

export type ModelClient = (system: string, turns: Turn[], models: string[]) => Promise<{ text: string; model: string }>;

/** OpenRouter answered 429: the free-model limit was hit. */
export class RateLimited extends Error {
  constructor() {
    super("rate_limited");
    this.name = "RateLimited";
  }
}
