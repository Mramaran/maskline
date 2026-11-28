// One-off live check of the OpenRouter calls Maskline depends on (plan Task 5, Step 1).
// Sends only the synthetic masked text below. Saves responses as test fixtures; never the key.
// Run: pnpm exec tsx --env-file=.env scripts/probe-openrouter.ts
import { writeFileSync } from "node:fs";
import { SYSTEM_PROMPT } from "../api/chat";

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) throw new Error("OPENROUTER_API_KEY is not set in web/.env");
const BASE = "https://openrouter.ai";
const SAMPLE = "Hi, I'm [PERSON_1]. Please rewrite my note to [PERSON_2] about the delayed refund more politely.";
const auth = { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", "X-OpenRouter-Title": "Maskline" };
const save = (name: string, data: unknown) => {
  writeFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), JSON.stringify(data, null, 2) + "\n");
  console.log(`saved test/fixtures/${name}`);
};

type ModelEntry = { id: string; architecture?: { output_modalities?: string[] } };

const models = await fetch(`${BASE}/api/v1/models`);
console.log("GET /api/v1/models", models.status);
const all = ((await models.json()) as { data: ModelEntry[] }).data;
const free = all.filter((m) => m.id.endsWith(":free") && (m.architecture?.output_modalities ?? []).includes("text"));
console.log(`${all.length} models, ${free.length} free text models`);
save("openrouter-models.json", { checked: new Date().toISOString(), data: free });

const dec = await fetch(`${BASE}/api/v1/models?output_modalities=decisions`);
const decIds = ((await dec.json()) as { data?: ModelEntry[] }).data?.map((m) => m.id) ?? [];
console.log("decision models:", dec.status, decIds);

const jevModel = process.env.JEV_MODEL || decIds.find((id) => id.includes("jev"));
if (!jevModel) {
  console.log("No Jev model found; skipping the Jev call (chat will use the default route).");
} else {
  const res = await fetch(`${BASE}/api/alpha/decisions`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      model: jevModel,
      state: `user: ${SAMPLE}`,
      questions: {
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
      },
    }),
  });
  const body = await res.json();
  console.log(`POST /api/alpha/decisions (${jevModel})`, res.status);
  console.log(JSON.stringify(body, null, 2));
  if (res.ok) save("jev-decision.json", body);
}

const pair = free.slice(0, 2).map((m) => m.id);
const chat = await fetch(`${BASE}/api/v1/chat/completions`, {
  method: "POST",
  headers: auth,
  body: JSON.stringify({
    models: pair,
    messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: SAMPLE }],
    max_tokens: 600,
  }),
});
const chatBody = await chat.json();
console.log("POST /api/v1/chat/completions", pair, chat.status);
console.log(JSON.stringify(chatBody, null, 2).slice(0, 2000));
if (chat.ok) save("openrouter-chat.json", chatBody);
