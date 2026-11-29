// Live check of APInex, which answers conversations with a file. Sends only the made-up text below.
// Never prints the key, a reply or an error body. Uses the account's daily free allowance: do not run --long on demo day.
// Run from web/: pnpm exec tsx --env-file=.env scripts/probe-apinex.ts [--long]
//   default: one small question to the first model. --long: every model with statements of up to 250,000 characters.
import { ATTEMPTS_MS, MAX_TOKENS } from "../api/_model";
import { SYSTEM_PROMPT } from "../api/chat";
import fileModels from "../api/file-models.json";

const KEY = process.env.APINEX_API_KEY?.trim();
if (!KEY) {
  console.error("APINEX_API_KEY is not set in web/.env");
  process.exit(1);
}
const CHAT_URL = "https://api.apinex.bond/v1/chat/completions";
const SIZES = [2_000, 60_000, 120_000, 250_000];
/** The free tier allows 15 requests a minute. */
const PAUSE_MS = 5_000;
/** The key, balance, access (Cloudflare too) or rate limit: more requests would not help. */
const STOP = new Set([401, 402, 403, 429]);

type Check = { content: string; expected: string[] };

/** A labelled statement of about `size` characters, then a question about its last row, as the page would send it. */
function statement(size: number): Check {
  const head = "--- attached: [CUSTOM_1].csv ---\nColumns: Date | Narration | Amount | Balance\n\n";
  const tail = "\n--- end of attached file ---\n\nWhat is the Narration of the last row? Answer in one line.";
  const rows: string[] = [];
  let expected: string[] = [];
  let length = head.length + tail.length;
  for (let i = 0; ; i++) {
    const day = String((i % 28) + 1).padStart(2, "0");
    const person = `[PERSON_${(i % 40) + 1}]`;
    const ref = `[CUSTOM_${(i % 300) + 2}]`;
    const row = `Date: 2026-10-${day}\nNarration: UPI ${person} ref ${ref}\nAmount: ${(i * 37) % 5000}.00\nBalance: ${100000 - i * 11}.50`;
    if (length + row.length + 2 > size) break;
    rows.push(row);
    expected = [person, ref];
    length += row.length + 2;
  }
  return { content: head + rows.join("\n\n") + tail, expected };
}

/** Sends one question, prints one line of codes and counts, and returns the HTTP status (0 if there was none). */
async function check(model: string, { content, expected }: Check): Promise<number> {
  const started = Date.now();
  const print = (...fields: (string | number)[]) =>
    console.log([model, `${content.length} chars`, `${((Date.now() - started) / 1000).toFixed(1)}s`, ...fields].join("\t"));
  const signal = AbortSignal.timeout(ATTEMPTS_MS);
  try {
    const res = await fetch(CHAT_URL, {
      method: "POST",
      signal,
      redirect: "manual",
      headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content }],
        max_tokens: MAX_TOKENS,
      }),
    });
    if (!res.ok) {
      print(res.status, "no answer");
      return res.status;
    }
    const body = (await res.json()) as {
      choices?: { finish_reason?: unknown; message?: { content?: unknown } }[];
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; completion_tokens_details?: { reasoning_tokens?: unknown } };
    } | null;
    const choice = body?.choices?.[0];
    const reply = typeof choice?.message?.content === "string" ? choice.message.content.trim() : "";
    const reason = choice?.finish_reason;
    const count = (v: unknown) => (typeof v === "number" ? v : "-");
    print(
      res.status,
      reply === "" ? "EMPTY" : expected.every((e) => reply.includes(e)) ? "right" : "WRONG",
      `finish=${typeof reason === "string" && /^[a-z_]{1,32}$/.test(reason) ? reason : "-"}`,
      `prompt=${count(body?.usage?.prompt_tokens)}`,
      `completion=${count(body?.usage?.completion_tokens)}`,
      `reasoning=${count(body?.usage?.completion_tokens_details?.reasoning_tokens)}`,
    );
    return res.status;
  } catch {
    print(signal.aborted ? "timeout" : "network error or unreadable reply");
    return 0;
  }
}

const runs: [string, Check][] = process.argv.includes("--long")
  ? fileModels.models.flatMap((m) => SIZES.map((size): [string, Check] => [m, statement(size)]))
  : [[fileModels.models[0], { content: "What is 417 + 25? Answer with the number only.", expected: ["442"] }]];

for (const [i, [model, c]] of runs.entries()) {
  if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
  const status = await check(model, c);
  if (STOP.has(status)) {
    console.error(`Stopped on ${status}. A 403 can be Cloudflare: ask APInex to allow access, do not work around it.`);
    process.exit(1);
  }
}
