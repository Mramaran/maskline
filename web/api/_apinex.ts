// APInex chat completions, for conversations with a file. Shapes follow APInex's public docs
// (https://apinex.bond/developers/models/chat, read 2026-11-29); no live call has confirmed them yet.
import type { Turn } from "../src/lib/transcript";
import { ATTEMPTS_MS, MAX_TOKENS, RateLimited, type ModelClient } from "./_model";

const CHAT_URL = "https://api.apinex.bond/v1/chat/completions";

/** These can be about one model (renamed, or the conversation is too long for it), so the next one is asked. */
const ONE_MODEL = new Set([400, 404, 408, 413, 422]);

/** `retry`: the next model may still answer. Messages hold codes and the requested model id only. */
type Attempt = { text: string } | { error: string; retry: boolean };

/**
 * APInex takes one model per call, so the fallback is done here. Each attempt gets half the time left and the last
 * gets all of it. The returned model is the one asked for; the reply cannot prove which model answered.
 */
export function apinexClient(opts: { key: string; fetch?: typeof fetch; budgetMs?: number }): ModelClient {
  const f = opts.fetch ?? globalThis.fetch;
  const budgetMs = opts.budgetMs ?? ATTEMPTS_MS;
  return async (system, turns, models) => {
    const deadline = Date.now() + budgetMs;
    let last = "apinex_no_models";
    for (let i = 0; i < models.length; i++) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      const model = models[i];
      const r = await once(system, turns, model, i === models.length - 1 ? left : left / 2);
      if ("text" in r) return { text: r.text, model };
      last = `${r.error} model=${model}`;
      if (!r.retry) break;
    }
    throw new Error(last);
  };

  async function once(system: string, turns: Turn[], model: string, ms: number): Promise<Attempt> {
    // The signal also covers reading the body.
    const signal = AbortSignal.timeout(Math.max(1, Math.floor(ms)));
    const failed = (code: string): Attempt => ({ error: signal.aborted ? "apinex_timeout" : code, retry: true });

    let res: Response;
    try {
      res = await f(CHAT_URL, {
        method: "POST",
        signal,
        // A followed redirect could send the conversation to another host.
        redirect: "manual",
        headers: { authorization: `Bearer ${opts.key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: system }, ...turns.map((t) => ({ role: t.role, content: t.masked }))],
          max_tokens: MAX_TOKENS,
        }),
      });
    } catch {
      return failed("apinex_network");
    }
    if (res.status === 429) throw new RateLimited();
    if (!res.ok) return { error: `apinex_http_${res.status}`, retry: res.status >= 500 || ONE_MODEL.has(res.status) };

    let body: { choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] } | null;
    try {
      body = await res.json();
    } catch {
      return failed("apinex_bad_reply");
    }
    const choice = body?.choices?.[0];
    const text = choice?.message?.content;
    if (typeof text === "string" && text.trim() !== "") return { text };
    const reason = choice?.finish_reason;
    return { error: `apinex_empty_reply finish=${typeof reason === "string" && /^[a-z_]{1,32}$/.test(reason) ? reason : "-"}`, retry: true };
  }
}
