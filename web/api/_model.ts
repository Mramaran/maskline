// OpenRouter chat completions. Response shape confirmed against test/fixtures/openrouter-chat.json
// (2026-11-28): reply text at choices[0].message.content, answering model at `model`.
import type { Turn } from "../src/lib/transcript";

export type ModelClient = (system: string, turns: Turn[], models: string[]) => Promise<{ text: string; model: string }>;

const CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
/** The free models reason before answering; in the live probe 552 of 600 tokens went to reasoning. */
const MAX_TOKENS = 1500;

/** OpenRouter answered 429: the free-model limit was hit. */
export class RateLimited extends Error {
  constructor() {
    super("rate_limited");
    this.name = "RateLimited";
  }
}

export function openRouterClient(opts: { key: string; fetch?: typeof fetch; referer?: string }): ModelClient {
  const f = opts.fetch ?? globalThis.fetch;
  return async (system, turns, models) => {
    const res = await f(CHAT_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${opts.key}`,
        "content-type": "application/json",
        "X-OpenRouter-Title": "Maskline",
        ...(opts.referer ? { "HTTP-Referer": opts.referer } : {}),
      },
      body: JSON.stringify({
        models,
        messages: [{ role: "system", content: system }, ...turns.map((t) => ({ role: t.role, content: t.masked }))],
        max_tokens: MAX_TOKENS,
      }),
    });
    if (res.status === 429) throw new RateLimited();
    if (!res.ok) throw new Error(`openrouter_http_${res.status}`);
    const body = (await res.json()) as { model?: unknown; choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] };
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== "string" || text.trim() === "") {
      // Codes only, for the server log; never the text.
      throw new Error(`openrouter_empty_reply finish=${String(body.choices?.[0]?.finish_reason ?? "-")} model=${String(body.model ?? "-")}`);
    }
    return { text, model: typeof body.model === "string" ? body.model : "" };
  };
}
