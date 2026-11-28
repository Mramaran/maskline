// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import tx from "../../test/fixtures/tx-hybrid.json";
import type { Masker } from "../lib/masker";
import { WalletError } from "../lib/qorex";
import { parseAnyMemo, transcriptHash } from "../lib/transcript";
import { ChatPage } from "./ChatPage";

afterEach(cleanup);

const SHA = "a".repeat(64);
const TX = "AB".repeat(32);
const fakeMasker: Masker = {
  mask: async (text) => {
    const masked = text.split("Asha Rao").join("[PERSON_1]");
    return { masked, count: masked.includes("[PERSON_1]") ? 1 : 0 };
  },
  maskAlso: () => {},
  remask: (text) => text.split("Asha Rao").join("[PERSON_1]"),
  restore: (text) => ({ text: text.split("[PERSON_1]").join("Asha Rao"), unrestored: [] }),
  modelSha256: SHA,
  verified: true,
  reset: () => {},
};
const policyInfo = (sha: string) => async () => ({ id: 1, library: "x", modelSize: "medium", modelSha256: sha, labels: "PERSON" });
const config = async () => ({ serviceAddress: "qor1svc", priceUqor: "100000", chatReady: true, maxChars: 60000, maxTotalChars: 250000 });
const wallet = (over: Partial<{ connect: any; payQuestion: any }> = {}) => ({
  connect: vi.fn().mockResolvedValue({ address: "qor1abc" }),
  payQuestion: vi.fn().mockResolvedValue({ txHash: TX, code: 0, shield: "shielded" }),
  ...over,
});
type Over = Partial<Parameters<typeof ChatPage>[0]>;
const page = (over: Over = {}) =>
  render(<ChatPage masker={fakeMasker} send={vi.fn()} readPolicy={policyInfo(`0x${SHA}`)} wallet={wallet()} fetchTx={async () => tx} getConfig={config} {...over} />);
const answer = (text: string) => screen.findByText((_, el) => !!el?.classList.contains("answer") && el.textContent === text);
const sendButton = () => screen.getByRole("button", { name: /send/i });

async function connectAndType(text: string) {
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await screen.findByRole("button", { name: "Pay and send" });
  await userEvent.type(screen.getByRole("textbox"), text);
  await waitFor(() => expect(sendButton()).toBeEnabled());
}

test("Send needs a wallet, and the send button connects one", async () => {
  const w = wallet();
  page({ wallet: w });
  await userEvent.type(screen.getByRole("textbox"), "hello");
  expect(screen.queryByRole("button", { name: "Pay and send" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX to send" }));
  expect(w.connect).toHaveBeenCalledTimes(1);
  expect(w.payQuestion).not.toHaveBeenCalled();
  await screen.findByRole("button", { name: "Pay and send" });
});
test("pays, then sends only masked text with the tx hash, and lists the receipt", async () => {
  const w = wallet();
  const send = vi.fn().mockResolvedValue({ reply: "Sorry, [PERSON_1]." });
  page({ wallet: w, send });
  await connectAndType("I'm Asha Rao");
  await userEvent.click(sendButton());
  await answer("Sorry, Asha Rao.");
  const [from, to, amount, memo] = w.payQuestion.mock.calls[0];
  expect([from, to, amount]).toEqual(["qor1abc", "qor1svc", "100000"]);
  const turns = [{ role: "user", masked: "I'm [PERSON_1]" }];
  expect(parseAnyMemo(memo)).toEqual({ hash: await transcriptHash(turns as any), policy: 1, turns: 1, masked: 1, version: 2 });
  expect(send).toHaveBeenCalledWith(turns, TX);
  expect(JSON.stringify([send.mock.calls, w.payQuestion.mock.calls])).not.toContain("Asha");
  expect(screen.getByText(/messages 1-1/)).toBeInTheDocument();
});
test("Send is disabled for whitespace", async () => {
  page();
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await screen.findByRole("button", { name: "Pay and send" });
  await userEvent.type(screen.getByRole("textbox"), "   ");
  expect(screen.getByRole("button", { name: "Pay and send" })).toBeDisabled();
});
test("a leak is refused before payment", async () => {
  const w = wallet();
  page({ wallet: w });
  await connectAndType("a@b.co");
  await userEvent.click(sendButton());
  await screen.findByText("Mask this and send again");
  expect(w.payQuestion).not.toHaveBeenCalled();
});
test("a model mismatch is refused before payment", async () => {
  const w = wallet();
  page({ wallet: w, readPolicy: policyInfo(`0x${"b".repeat(64)}`) });
  await screen.findByText("Model does not match policy #1");
  await connectAndType("hello");
  await userEvent.click(sendButton());
  await screen.findByText(/does not match the on-chain policy/);
  expect(w.payQuestion).not.toHaveBeenCalled();
});
test("a server without an AI key is refused before payment", async () => {
  const w = wallet();
  page({ wallet: w, getConfig: async () => ({ serviceAddress: "qor1svc", priceUqor: "100000", chatReady: false, maxChars: 60000, maxTotalChars: 250000 }) });
  await connectAndType("hello");
  await userEvent.click(sendButton());
  await screen.findByText("The AI is not configured on this server.");
  expect(w.payQuestion).not.toHaveBeenCalled();
});
test("a failed answer can be retried without paying again", async () => {
  const w = wallet();
  const send = vi.fn().mockResolvedValueOnce({ error: "model_failed" }).mockResolvedValueOnce({ reply: "ok" });
  page({ wallet: w, send });
  await connectAndType("hello");
  await userEvent.click(sendButton());
  await userEvent.click(await screen.findByRole("button", { name: "Try again (already paid)" }));
  await answer("ok");
  expect(w.payQuestion).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][1]).toBe(TX);
});
test("declining in QoreX keeps the draft", async () => {
  const send = vi.fn();
  page({ wallet: wallet({ payQuestion: vi.fn().mockRejectedValue(new WalletError("rejected", "x")) }), send });
  await connectAndType("hello");
  await userEvent.click(sendButton());
  await screen.findByText(/You declined the request in QoreX/);
  expect(screen.getByRole("textbox")).toHaveValue("hello");
  expect(send).not.toHaveBeenCalled();
});
test("shows a policy match when the loaded model's hash equals the on-chain one", async () => {
  page({ readPolicy: policyInfo(`0x${SHA.toUpperCase()}`) });
  await screen.findByText("Model matches policy #1");
});
test("AI's view shows exactly the placeholders that were sent", async () => {
  page({ send: vi.fn().mockResolvedValue({ reply: "Hello [PERSON_1]." }) });
  await connectAndType("I'm Asha Rao");
  await userEvent.click(sendButton());
  await answer("Hello Asha Rao.");
  await userEvent.click(screen.getByRole("button", { name: "AI's view" }));
  expect(screen.getByRole("button", { name: "AI's view" })).toHaveAttribute("aria-pressed", "true");
  expect(document.querySelector(".thread")?.textContent).not.toContain("Asha");
  expect(screen.getAllByText("[PERSON_1]")).toHaveLength(2);
});
test("the receipt line sits between the question and its answer", async () => {
  page({ send: vi.fn().mockResolvedValue({ reply: "ok" }) });
  await connectAndType("hello");
  await userEvent.click(sendButton());
  await answer("ok");
  const turn = document.querySelector(".turn")!;
  expect([...turn.children].map((c) => c.className)).toEqual(["turn-no", "question", "ledger", "answer-block"]);
  expect(turn.querySelector(".ledger")?.textContent).toContain("paid 0.1 QOR");
  expect(screen.getByRole("button", { name: "Download transcript" })).toBeEnabled();
});
test("the raccoon shuts its eyes while masking and is alarmed by a leak", async () => {
  page();
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await userEvent.type(screen.getByRole("textbox"), "a@b.co");
  expect(screen.getByRole("img", { name: "Masking your message" })).toBeInTheDocument();
  expect(document.title).toBe("maskline · masking…");
  await waitFor(() => expect(sendButton()).toBeEnabled());
  expect(document.title).toBe("maskline");
  await userEvent.click(sendButton());
  await screen.findByRole("img", { name: "Personal data found that is not masked" });
});
test("counts the values that never left the browser, overall and per question", async () => {
  page({ send: vi.fn().mockResolvedValue({ reply: "ok" }) });
  await connectAndType("I'm Asha Rao");
  await userEvent.click(sendButton());
  await answer("ok");
  expect(screen.getByText("1 value never left this browser")).toBeInTheDocument();
  expect(screen.getByText("1 stayed here")).toBeInTheDocument();
  await screen.findByRole("img", { name: "Payment recorded on chain" });
});
test("in AI's view, pressing and holding a placeholder shows its real value", async () => {
  page({ send: vi.fn().mockResolvedValue({ reply: "ok" }) });
  await connectAndType("I'm Asha Rao");
  await userEvent.click(sendButton());
  await answer("ok");
  await userEvent.click(screen.getByRole("button", { name: "AI's view" }));
  const ph = screen.getByLabelText("[PERSON_1], press and hold to see the real value");
  ph.focus();
  const keys = userEvent.setup();
  await keys.keyboard("[Space>]");
  expect(ph).toHaveTextContent("Asha Rao");
  await keys.keyboard("[/Space]");
  expect(ph).toHaveTextContent("[PERSON_1]");
});
