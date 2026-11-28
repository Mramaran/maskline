// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test } from "vitest";
import realTx from "../../test/fixtures/tx-hybrid.json";
import { buildMemo, transcriptHash, type Turn } from "../lib/transcript";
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
