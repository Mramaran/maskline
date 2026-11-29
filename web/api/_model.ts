// OpenRouter chat completions. Response shape confirmed against test/fixtures/openrouter-chat.json
// (2026-11-28): reply text at choices[0].message.content, answering model at `model`.
import type { Turn } from "../src/lib/transcript.js";

export type ModelClient = (system: string, turns: Turn[], models: string[]) => Promise<{ text: string; model: string }>;

const CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
/**
 * The free models reason before answering, and reasoning counts against this cap. At 1,500 a question about a long
 * attached file often used it all and came back empty (probe 2026-11-28, finish_reason "length").
 */
export const MAX_TOKENS = 4000;
/** All attempts for one question share this, so an answer or an error fits in Vercel's 60 s. */
export const ATTEMPTS_MS = 45_000;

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
    // OpenRouter moves to the next model on an error, not on an empty reply: that is done here, in the same paid request.
    const signal = AbortSignal.timeout(ATTEMPTS_MS);
    let remaining = [...models];
    let last = "";
    while (remaining.length > 0) {
      const r = await once(system, turns, remaining, signal);
      if ("text" in r) return r;
      last = r.empty;
      const i = remaining.indexOf(r.answered);
      remaining = remaining.filter((_, k) => k !== (i >= 0 ? i : 0));
    }
    throw new Error(last);
  };

  async function once(system: string, turns: Turn[], models: string[], signal: AbortSignal): Promise<{ text: string; model: string } | { empty: string; answered: string }> {
    const res = await f(CHAT_URL, {
      method: "POST",
      signal,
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
    let body: { model?: unknown; choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] } | null;
    try {
      body = await res.json();
    } catch {
      // The parser's own message quotes the body.
      throw new Error(signal.aborted ? "openrouter_timeout" : "openrouter_bad_reply");
    }
    const text = body?.choices?.[0]?.message?.content;
    const answered = typeof body?.model === "string" ? body.model : "";
    if (typeof text !== "string" || text.trim() === "") {
      // Codes only, for the server log; never the text.
      const reason = body?.choices?.[0]?.finish_reason;
      const finish = typeof reason === "string" && /^[a-z_]{1,32}$/.test(reason) ? reason : "-";
      const model = /^[\w.:/~-]{1,100}$/.test(answered) ? answered : "-";
      return { empty: `openrouter_empty_reply finish=${finish} model=${model}`, answered };
    }
    return { text, model: answered };
  }
}
