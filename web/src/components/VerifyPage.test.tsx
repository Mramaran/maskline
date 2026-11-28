// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test } from "vitest";
import realTx from "../../test/fixtures/tx-hybrid.json";
import { buildMemo, buildMemoV2, transcriptHash, type Turn } from "../lib/transcript";
import { VerifyPage } from "./VerifyPage";

afterEach(cleanup);

const turns: Turn[] = [{ role: "user", masked: "Hi, I'm [PERSON_1], card [FINANCIAL_1]" }, { role: "assistant", masked: "Sorry, [PERSON_1]. வணக்கம் 👋" }];
let tx: any;
beforeAll(async () => {
  tx = structuredClone(realTx);
  tx.tx.body.memo = buildMemo({ hash: await transcriptHash(turns), policy: 1, turns: 2, masked: 2 });
});

const file = (content: unknown) => new File([typeof content === "string" ? content : JSON.stringify(content)], "maskline-transcript.json", { type: "application/json" });

async function verify(transcript: unknown, fetchTx: () => Promise<unknown>) {
  render(<VerifyPage fetchTx={fetchTx} />);
  await userEvent.type(screen.getByRole("textbox", { name: "Transaction hash" }), "46CBBAF806A2AF250B06AC098AE41F1FF1CB2CCF18C7A2E9D95A8774351A975D");
  await userEvent.upload(screen.getByLabelText("Transcript file"), file(transcript));
  await userEvent.click(screen.getByRole("button", { name: "Verify" }));
}

test("the matching transcript shows Match with the chain's details", async () => {
  await verify({ version: 1, turns }, async () => tx);
  await screen.findByText("Match: this transcript is the one recorded in this transaction");
  expect(screen.getByText(/qor1xgfzxnena6rqnhfpd59m6g5t60kfxem83273a9/)).toBeInTheDocument();
  expect(screen.getByText("verified")).toBeInTheDocument();
  expect(screen.getByText("#1")).toBeInTheDocument();
});
test("one changed character shows Does not match", async () => {
  const edited = structuredClone(turns); edited[1].masked = edited[1].masked.replace("Sorry", "sorry");
  await verify({ version: 1, turns: edited }, async () => tx);
  await screen.findByText("Does not match: the transcript differs from the recorded hash");
});
test("a file containing {} is not a transcript", async () => {
  await verify({}, async () => tx);
  await screen.findByText("Not a transcript file");
});
test("invalid JSON is not a transcript", async () => {
  await verify("{not json", async () => tx);
  await screen.findByText("Not a transcript file");
});
test("a missing transaction says so", async () => {
  await verify({ version: 1, turns }, async () => null);
  await screen.findByText("Transaction not found");
});
test("a transaction with another memo is not a Maskline receipt", async () => {
  const other = structuredClone(tx); other.tx.body.memo = "hello";
  await verify({ version: 1, turns }, async () => other);
  await screen.findByText("Not a Maskline receipt");
});
test("a match without hybrid verification carries the warning", async () => {
  const classical = structuredClone(tx); classical.tx_response.events = [];
  await verify({ version: 1, turns }, async () => classical);
  await screen.findByText("Match: this transcript is the one recorded in this transaction");
  await screen.findByText("Not post-quantum: this receipt was not hybrid-signed");
});

// ---- transcript v2: one receipt per paid question ----
const six: Turn[] = [
  { role: "user", masked: "q1 [PERSON_1]" }, { role: "assistant", masked: "a1" },
  { role: "user", masked: "q2" }, { role: "assistant", masked: "a2" },
  { role: "user", masked: "q3" }, { role: "assistant", masked: "a3" },
];
const hashes = ["1".repeat(64), "3".repeat(64), "5".repeat(64)];
async function chainFor(turns: Turn[]) {
  const byHash: Record<string, any> = {};
  for (const [i, n] of [1, 3, 5].entries()) {
    const t = structuredClone(realTx) as any;
    t.tx.body.messages[0].to_address = "qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d";
    t.tx.body.messages[0].amount = [{ denom: "uqor", amount: "100000" }];
    t.tx.body.memo = buildMemoV2({ hash: await transcriptHash(turns.slice(0, n)), policy: 1, turns: n, masked: 1 });
    byHash[hashes[i]] = t;
  }
  return byHash;
}
async function verifyV2(fileTurns: Turn[], fetchTx: (h: string) => Promise<unknown>) {
  render(<VerifyPage fetchTx={fetchTx} />);
  await userEvent.upload(screen.getByLabelText("Transcript file"), file({ version: 2, turns: fileTurns, receipts: [1, 3, 5].map((n, i) => ({ txHash: hashes[i], turns: n })) }));
  await userEvent.click(await screen.findByRole("button", { name: "Verify" }));
}

test("v2: every receipt matches, and the last answer is flagged as uncovered", async () => {
  const chain = await chainFor(six);
  await verifyV2(six, async (h) => chain[h]);
  await screen.findByText("Receipt 1, messages 1-1: match");
  expect(screen.getByText("Receipt 2, messages 1-3: match")).toBeInTheDocument();
  expect(screen.getByText("Receipt 3, messages 1-5: match")).toBeInTheDocument();
  expect(screen.getByText("The last answer is not covered by a receipt")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Transaction hash" })).toBeNull();
});
test("v2: an edit in message 3 breaks every receipt from there on", async () => {
  const chain = await chainFor(six);
  const edited = structuredClone(six); edited[2].masked = "q2 edited";
  await verifyV2(edited, async (h) => chain[h]);
  await screen.findByText("Receipt 1, messages 1-1: match");
  expect(screen.getByText("Receipt 2, messages 1-3: does not match")).toBeInTheDocument();
  expect(screen.getByText("Receipt 3, messages 1-5: does not match")).toBeInTheDocument();
});
test("v2: a missing transaction is shown and the other rows still appear", async () => {
  const chain = await chainFor(six);
  await verifyV2(six, async (h) => (h === hashes[1] ? null : chain[h]));
  await screen.findByText("Receipt 2, messages 1-3: not found");
  expect(screen.getByText("Receipt 1, messages 1-1: match")).toBeInTheDocument();
  expect(screen.getByText("Receipt 3, messages 1-5: match")).toBeInTheDocument();
});
test("v2: a matching but non-hybrid receipt carries the warning", async () => {
  const chain = await chainFor(six);
  chain[hashes[0]].tx_response.events = [];
  await verifyV2(six, async (h) => chain[h]);
  await screen.findByText("Receipt 1, messages 1-1: match");
  expect(screen.getByText("Not post-quantum: this receipt was not hybrid-signed")).toBeInTheDocument();
});
