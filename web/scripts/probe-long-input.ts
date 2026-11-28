// One-off live check: which free models answer a long masked conversation (attachments plan Task 5, Step 5).
// Sends only the synthetic labelled rows below (placeholders, made-up amounts; no real data). Never prints the key.
// Run: pnpm exec tsx --env-file=.env scripts/probe-long-input.ts
import { SYSTEM_PROMPT } from "../api/chat";
import freeModels from "../api/free-models.json";

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) throw new Error("OPENROUTER_API_KEY is not set in web/.env");
/** 2,000 is a control: an empty reply there means the model fails this request at any size, not because of length. */
const SIZES = [2_000, 60_000, 120_000, 250_000];
const TIMEOUT_MS = 60_000;
const PAUSE_MS = 5_000;
/** Needs the whole input read but only a short answer, so a reasoning model does not spend its token budget counting. */
const QUESTION = "What is the Narration of the last row? Answer in one line.";
const RETRY_429_MS = 30_000;

/** A labelled statement of about `size` characters, then the question, as the page would send it. */
function statement(size: number): string {
  const head = "--- attached: [CUSTOM_1].csv ---\nColumns: Date | Narration | Amount | Balance\n\n";
  const tail = `\n--- end of attached file ---\n\n${QUESTION}`;
  const rows: string[] = [];
  let length = head.length + tail.length;
  for (let i = 0; ; i++) {
    const day = String((i % 28) + 1).padStart(2, "0");
    const row = `Date: 2026-10-${day}\nNarration: UPI [PERSON_${(i % 40) + 1}] ref [CUSTOM_${(i % 300) + 2}]\nAmount: ${(i * 37) % 5000}.00\nBalance: ${100000 - i * 11}.50`;
    if (length + row.length + 2 > size) break;
    rows.push(row);
    length += row.length + 2;
  }
  return head + rows.join("\n\n") + tail;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

for (const { id } of freeModels.models) {
  for (const size of SIZES) {
    const content = statement(size);
    let line = "";
    let seconds = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const started = Date.now();
      let status = 0;
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", "X-OpenRouter-Title": "Maskline" },
          body: JSON.stringify({ model: id, messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content }], max_tokens: 1500 }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        status = res.status;
        const body = (await res.json().catch(() => null)) as {
          choices?: { finish_reason?: string; message?: { content?: string | null; reasoning?: string | null } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
          error?: { message?: string; metadata?: { raw?: string } };
        } | null;
        const choice = body?.choices?.[0];
        const reply = (choice?.message?.content ?? "").trim();
        const u = body?.usage;
        line = [
          status,
          reply ? "ANSWER" : "EMPTY",
          `finish=${choice?.finish_reason ?? "-"}`,
          `prompt=${u?.prompt_tokens ?? "-"}`,
          `completion=${u?.completion_tokens ?? "-"}`,
          `reasoning=${u?.completion_tokens_details?.reasoning_tokens ?? "-"}`,
          (reply || (body?.error ? `${body.error.message ?? ""} ${body.error.metadata?.raw ?? ""}` : "")).replace(/\s+/g, " ").slice(0, 80),
        ].join("\t");
      } catch (e) {
        line = `ERR\t${(e as Error).name}: ${(e as Error).message}`.slice(0, 100);
      }
      seconds = ((Date.now() - started) / 1000).toFixed(1);
      if (status !== 429 || attempt === 1) break;
      await sleep(RETRY_429_MS);
    }
    console.log(`${id}\t${content.length}\t${seconds}s\t${line}`);
    await sleep(PAUSE_MS);
  }
}
