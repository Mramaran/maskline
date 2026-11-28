// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import tx from "../../test/fixtures/tx-hybrid.json";
import { WalletError } from "../lib/qorex";
import { parseMemo, transcriptHash, type Turn } from "../lib/transcript";
import { ChainPanel } from "./ChainPanel";
import type { PolicyState } from "./ChatPage";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const turns: Turn[] = [{ role: "user", masked: "Hi [PERSON_1]" }, { role: "assistant", masked: "Hello [PERSON_1]" }];
const okPolicy: PolicyState = { state: "ok", info: { id: 1, library: "x", modelSize: "medium", modelSha256: "0x", labels: "" }, matches: true };
const wallet = (over: Partial<{ connect: any; recordReceipt: any }> = {}) => ({
  connect: vi.fn().mockResolvedValue({ address: "qor1abc" }),
  recordReceipt: vi.fn().mockResolvedValue({ txHash: "46CB", code: 0, shield: "shielded" }),
  ...over,
});
const panel = (props: Partial<Parameters<typeof ChainPanel>[0]> = {}) =>
  render(<ChainPanel turns={turns} maskedCount={1} policy={okPolicy} modelVerified wallet={wallet()} fetchTx={async () => tx} {...props} />);

test("Record receipt is disabled with no turns", async () => {
  panel({ turns: [] });
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  expect(await screen.findByRole("button", { name: "Record receipt" })).toBeDisabled();
});
test("records a receipt whose memo holds the transcript hash, and shows the chain's verdict", async () => {
  const w = wallet();
  panel({ wallet: w });
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await userEvent.click(await screen.findByRole("button", { name: "Record receipt" }));
  await screen.findByText("Hybrid-signed: verified");
  const [address, memo] = w.recordReceipt.mock.calls[0];
  expect(address).toBe("qor1abc");
  expect(parseMemo(memo)).toEqual({ hash: await transcriptHash(turns), policy: 1, turns: 2, masked: 1 });
  expect(screen.getByText(/4,627 B/)).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("maskline.receipts")!)[0]).toMatchObject({ txHash: "46CB", memo });
});
test("a rejected wallet prompt shows one line and stores nothing", async () => {
  panel({ wallet: wallet({ recordReceipt: vi.fn().mockRejectedValue(new WalletError("rejected", "QoreX: rejected")) }) });
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await userEvent.click(await screen.findByRole("button", { name: "Record receipt" }));
  await screen.findByText("You declined the request in QoreX. Nothing was recorded.");
  expect(localStorage.getItem("maskline.receipts")).toBeNull();
});
test("no wallet installed shows a plain message", async () => {
  panel({ wallet: wallet({ connect: vi.fn().mockRejectedValue(new WalletError("not_installed", "x")) }) });
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await screen.findByText(/QoreX is not installed/);
});
test("a transaction not readable yet offers a retry", async () => {
  const f = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(tx);
  panel({ fetchTx: f });
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await userEvent.click(await screen.findByRole("button", { name: "Record receipt" }));
  await screen.findByText("Not found yet, try again");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Hybrid-signed: verified");
});
test("a downgraded receipt is not called post-quantum", async () => {
  panel({ wallet: wallet({ recordReceipt: vi.fn().mockResolvedValue({ txHash: "46CB", code: 0, shield: "downgraded" }) }) });
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await userEvent.click(await screen.findByRole("button", { name: "Record receipt" }));
  await screen.findByText("Not post-quantum: this receipt was not hybrid-signed");
  expect(screen.queryByText("Hybrid-signed: verified")).toBeNull();
});
test("a model that does not match the policy blocks recording", async () => {
  panel({ policy: { ...okPolicy, matches: false } as PolicyState });
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Record receipt" })).toBeDisabled());
});
