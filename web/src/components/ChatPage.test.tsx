// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import tx from "../../test/fixtures/tx-hybrid.json";
import { LIMITS } from "../../shared/limits";
import type { Masker } from "../lib/masker";
import { PasswordNeeded } from "../lib/extract";
import type { MaskedFile } from "../lib/maskFile";
import { WalletError } from "../lib/qorex";
import { FileRefused } from "../lib/tables";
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
const config = async () => ({ serviceAddress: "qor1svc", priceUqor: "100000", chatReady: true, filesReady: true, maxChars: 60000, maxTotalChars: 250000 });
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
  page({ wallet: w, getConfig: async () => ({ serviceAddress: "qor1svc", priceUqor: "100000", chatReady: false, filesReady: true, maxChars: 60000, maxTotalChars: 250000 }) });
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

// ---- attachments ----

const read = { type: "pdf" as const, text: "Ravi 500", detail: "1 page", warnings: [] as string[] };
const maskedS: MaskedFile = { maskedName: "s.pdf", maskedText: "[PERSON_1] 500", autoMasked: 0 };
const fileTurn = (q: string, m: MaskedFile = maskedS) => `--- attached: ${m.maskedName} ---\n${m.maskedText}\n--- end of attached file ---\n\n${q}`;
const pdf = (name = "s.pdf") => new File(["%PDF-1.7"], name, { type: "application/pdf" });
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

async function connect() {
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await screen.findByRole("button", { name: "Pay and send" });
}
const attach = (file: File) => userEvent.upload(screen.getByLabelText("File to attach"), file);
const composer = () => document.querySelector(".composer")!;

test("attach + question: the paid memo and the sent turn cover the file text, and the thread shows the file", async () => {
  const w = wallet();
  const send = vi.fn().mockResolvedValue({ reply: "ok" });
  page({ wallet: w, send, extract: vi.fn().mockResolvedValue(read), maskAttachment: vi.fn().mockResolvedValue(maskedS) });
  await connect();
  await attach(pdf());
  await screen.findByText("1 page");
  await userEvent.type(screen.getByRole("textbox"), "total?");
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(sendButton());
  await answer("ok");
  const turns = [{ role: "user", masked: fileTurn("total?") }];
  expect(parseAnyMemo(w.payQuestion.mock.calls[0][3])?.hash).toBe(await transcriptHash(turns as any));
  expect(send).toHaveBeenCalledWith(turns, TX);
  const thread = document.querySelector(".thread")!;
  expect(thread.textContent).toContain("s.pdf");
  expect(thread.textContent).toContain("1 page");
  expect(composer().querySelector(".file-chip")).toBeNull();
});

test("while the file is masking, Send is disabled and the status says so", async () => {
  page({ extract: vi.fn().mockResolvedValue(read), maskAttachment: vi.fn(() => new Promise<MaskedFile>(() => {})) });
  await connect();
  await attach(pdf());
  await userEvent.type(screen.getByRole("textbox"), "total?");
  await screen.findByText(/Masking the file…/);
  expect(sendButton()).toBeDisabled();
});

test("a refused file shows why, attaches nothing and never asks QoreX", async () => {
  const w = wallet();
  page({ wallet: w, extract: vi.fn().mockRejectedValue(new FileRefused("s.pdf looks like a scan. Nothing was sent.")), maskAttachment: vi.fn() });
  await connect();
  await attach(pdf());
  await screen.findByText("s.pdf looks like a scan. Nothing was sent.");
  expect(composer().querySelector(".file-chip")).toBeNull();
  expect(w.payQuestion).not.toHaveBeenCalled();
});

test("a locked PDF asks for its password and reads the file with it", async () => {
  const extract = vi.fn().mockRejectedValueOnce(new PasswordNeeded(false)).mockResolvedValueOnce(read);
  page({ extract, maskAttachment: vi.fn().mockResolvedValue(maskedS) });
  await connect();
  const file = pdf();
  await attach(file);
  const field = await screen.findByLabelText(/This PDF is locked/);
  await userEvent.type(field, "pw");
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  await screen.findByText("1 page");
  expect(extract).toHaveBeenLastCalledWith(file, { password: "pw" });
  expect(screen.queryByLabelText(/This PDF is locked/)).toBeNull();
});

test("Review Focus 1: a removed or replaced file's late result never attaches", async () => {
  const runs: Record<string, ReturnType<typeof deferred<MaskedFile>>> = {};
  const maskAttachment = vi.fn((_m: Masker, f: { name: string }) => (runs[f.name] = deferred<MaskedFile>()).promise);
  page({ extract: vi.fn().mockResolvedValue(read), maskAttachment });
  await connect();
  await attach(pdf("a.pdf"));
  await waitFor(() => expect(runs["a.pdf"]).toBeDefined());
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await act(async () => runs["a.pdf"].resolve({ maskedName: "a.pdf", maskedText: "A", autoMasked: 0 }));
  expect(composer().querySelector(".file-chip")).toBeNull();

  await attach(pdf("a.pdf"));
  await waitFor(() => expect(maskAttachment).toHaveBeenCalledTimes(2));
  const second = runs["a.pdf"];
  await attach(pdf("b.pdf"));
  await waitFor(() => expect(runs["b.pdf"]).toBeDefined());
  await act(async () => runs["b.pdf"].resolve({ maskedName: "b.pdf", maskedText: "B", autoMasked: 0 }));
  await waitFor(() => expect(composer().querySelector(".file-chip")?.textContent).toContain("b.pdf"));
  await act(async () => second.resolve({ maskedName: "a.pdf", maskedText: "A", autoMasked: 0 }));
  expect(composer().querySelector(".file-chip")?.textContent).toContain("b.pdf");
  expect(composer().querySelector(".file-chip")?.textContent).not.toContain("a.pdf");
});

test("Review Focus 2: a retry after a model failure re-sends the identical message without paying or masking again", async () => {
  const w = wallet();
  const send = vi.fn().mockResolvedValueOnce({ error: "model_failed" }).mockResolvedValueOnce({ reply: "ok" });
  const maskAttachment = vi.fn().mockResolvedValue(maskedS);
  page({ wallet: w, send, extract: vi.fn().mockResolvedValue(read), maskAttachment });
  await connect();
  await attach(pdf());
  await screen.findByText("1 page");
  await userEvent.type(screen.getByRole("textbox"), "total?");
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(sendButton());
  await userEvent.click(await screen.findByRole("button", { name: "Try again (already paid)" }));
  await answer("ok");
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(send.mock.calls[1][1]).toBe(TX);
  expect(w.payQuestion).toHaveBeenCalledTimes(1);
  expect(maskAttachment).toHaveBeenCalledTimes(1);
});

test("Review Focus 3: a file that pushes the conversation past its limit is refused before QoreX", async () => {
  const w = wallet();
  const big: MaskedFile = { maskedName: "s.pdf", maskedText: "x ".repeat(100), autoMasked: 0 };
  page({
    wallet: w,
    send: vi.fn().mockResolvedValue({ reply: "ok" }),
    getConfig: async () => ({ serviceAddress: "qor1svc", priceUqor: "100000", chatReady: true, filesReady: true, maxChars: 60000, maxTotalChars: 100 }),
    extract: vi.fn().mockResolvedValue(read),
    maskAttachment: vi.fn().mockResolvedValue(big),
  });
  await connectAndType("hello");
  await userEvent.click(sendButton());
  await answer("ok");
  await attach(pdf());
  await screen.findByText("1 page");
  await userEvent.type(screen.getByRole("textbox"), "and now?");
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(sendButton());
  await screen.findByText("This file is too long with this conversation. Start a new chat or use a smaller file. Nothing was sent.");
  expect(w.payQuestion).toHaveBeenCalledTimes(1);
});

test("a file alone cannot be sent: a question is required", async () => {
  page({ extract: vi.fn().mockResolvedValue(read), maskAttachment: vi.fn().mockResolvedValue(maskedS) });
  await connect();
  await attach(pdf());
  await screen.findByText("1 page");
  expect(sendButton()).toBeDisabled();
});

test("a leak in the question is shown and QoreX is not asked, with a file attached", async () => {
  const w = wallet();
  page({ wallet: w, extract: vi.fn().mockResolvedValue(read), maskAttachment: vi.fn().mockResolvedValue(maskedS) });
  await connect();
  await attach(pdf());
  await screen.findByText("1 page");
  await userEvent.type(screen.getByRole("textbox"), "mail a@b.co");
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(sendButton());
  await screen.findByText("Mask this and send again");
  expect(w.payQuestion).not.toHaveBeenCalled();
});

test("Final review: the question is re-masked with what the file taught the vault before it can be sent", async () => {
  const known = new Set(["Asha Rao"]);
  const apply = (t: string) => [...known].reduce((out, n, i) => out.split(n).join(`[PERSON_${i + 1}]`), t);
  const learning: Masker = { ...fakeMasker, mask: async (t) => ({ masked: apply(t), count: 0 }), remask: apply };
  const w = wallet();
  const send = vi.fn().mockResolvedValue({ reply: "ok" });
  const maskAttachment = vi.fn(async () => {
    known.add("Kumar");
    return { maskedName: "s.pdf", maskedText: "[PERSON_2] 500", autoMasked: 0 };
  });
  page({ masker: learning, wallet: w, send, extract: vi.fn().mockResolvedValue(read), maskAttachment });
  await connectAndType("pay Kumar?");
  await attach(pdf());
  await screen.findByText("1 page");
  await userEvent.click(sendButton());
  await answer("ok");
  expect(send.mock.calls[0][0][0].masked).not.toContain("Kumar");
  expect(send.mock.calls[0][0][0].masked.endsWith("pay [PERSON_2]?")).toBe(true);
});

test("Final review: a file dropped while a paid retry is pending is ignored", async () => {
  const extract = vi.fn().mockResolvedValue(read);
  page({ send: vi.fn().mockResolvedValue({ error: "model_failed" }), extract, maskAttachment: vi.fn().mockResolvedValue(maskedS) });
  await connectAndType("hello");
  await userEvent.click(sendButton());
  await screen.findByRole("button", { name: "Try again (already paid)" });
  fireEvent.drop(composer(), { dataTransfer: { files: [pdf("b.pdf")], types: ["Files"] } });
  await new Promise((r) => setTimeout(r, 50));
  expect(extract).not.toHaveBeenCalled();
  expect(screen.getByText(/Your payment is kept/)).toBeInTheDocument();
});

// ---- file conversations go to APInex ----

const APINEX_NOTICE = "This conversation includes a file. If you send, the whole masked conversation goes to APInex.";
const NO_FILES = "File questions are not configured on this server. Nothing was sent.";
const configWith = (over: { chatReady?: boolean; filesReady?: boolean }) => async () => ({ ...(await config()), ...over });
const withFile = () => ({ extract: vi.fn().mockResolvedValue(read), maskAttachment: vi.fn().mockResolvedValue(maskedS) });

async function typeAndSend(text: string) {
  await userEvent.type(screen.getByRole("textbox"), text);
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(sendButton());
}
async function attachAndSend(text: string) {
  await attach(pdf());
  await screen.findByText("1 page");
  await typeAndSend(text);
}

test("the APInex notice shows before payment and stays for follow-ups", async () => {
  const w = wallet();
  page({ wallet: w, send: vi.fn().mockResolvedValue({ reply: "ok" }), ...withFile() });
  await connect();
  expect(screen.queryByText(APINEX_NOTICE)).toBeNull();
  await attach(pdf());
  // Inside the composer, which stays on screen in a long conversation.
  expect(composer()).toContainElement(await screen.findByText(APINEX_NOTICE));
  expect(w.payQuestion).not.toHaveBeenCalled();
  await typeAndSend("total?");
  await answer("ok");
  expect(composer().querySelector(".file-chip")).toBeNull();
  expect(screen.getByText(APINEX_NOTICE)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /new chat/i }));
  expect(screen.queryByText(APINEX_NOTICE)).toBeNull();
});
test("removing an unsent file removes the notice", async () => {
  page(withFile());
  await connect();
  await attach(pdf());
  await screen.findByText(APINEX_NOTICE);
  await userEvent.click(screen.getByRole("button", { name: "Remove the file" }));
  expect(screen.queryByText(APINEX_NOTICE)).toBeNull();
});
test("a file question is refused before payment without APInex", async () => {
  const w = wallet();
  page({ wallet: w, getConfig: configWith({ filesReady: false }), ...withFile() });
  await connect();
  await attachAndSend("total?");
  await screen.findByText(NO_FILES);
  expect(w.payQuestion).not.toHaveBeenCalled();
});
test("a follow-up to a file question is refused without APInex too", async () => {
  const w = wallet();
  const props = { masker: fakeMasker, send: vi.fn().mockResolvedValue({ reply: "ok" }), readPolicy: policyInfo(`0x${SHA}`), wallet: w, fetchTx: async () => tx, ...withFile() };
  const { rerender } = render(<ChatPage {...props} getConfig={config} />);
  await connect();
  await attachAndSend("total?");
  await answer("ok");
  const later = vi.fn(configWith({ filesReady: false }));
  rerender(<ChatPage {...props} getConfig={later} />);
  await waitFor(() => expect(later).toHaveBeenCalled());
  await act(async () => void (await later.mock.results[0].value));
  await typeAndSend("why?");
  await screen.findByText(NO_FILES);
  expect(w.payQuestion).toHaveBeenCalledTimes(1);
});
test("normal questions work without APInex", async () => {
  const w = wallet();
  page({ wallet: w, send: vi.fn().mockResolvedValue({ reply: "ok" }), getConfig: configWith({ filesReady: false }) });
  await connect();
  await typeAndSend("hello");
  await answer("ok");
  expect(w.payQuestion).toHaveBeenCalledTimes(1);
});
test("file questions work without OpenRouter", async () => {
  const w = wallet();
  page({ wallet: w, send: vi.fn().mockResolvedValue({ reply: "ok" }), getConfig: configWith({ chatReady: false }), ...withFile() });
  await connect();
  await attachAndSend("total?");
  await answer("ok");
  expect(w.payQuestion).toHaveBeenCalledTimes(1);
});
test("a rate limit names no model type", async () => {
  page({ send: vi.fn().mockResolvedValue({ error: "rate_limited" }) });
  await connect();
  await typeAndSend("hello");
  await screen.findByText("The AI service's usage limit was reached. Your payment is kept: try again.");
});
test("a reply too long for the server to take back refuses the follow-up before payment", async () => {
  const w = wallet();
  page({ wallet: w, send: vi.fn().mockResolvedValue({ reply: "y".repeat(LIMITS.maxAssistantChars + 1) }) });
  await connect();
  await typeAndSend("hello");
  await waitFor(() => expect(document.querySelector(".answer")).not.toBeNull());
  await typeAndSend("why?");
  await screen.findByText(/An earlier answer is too long/);
  expect(w.payQuestion).toHaveBeenCalledTimes(1);
});
