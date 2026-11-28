// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ChainPanel } from "./ChainPanel";
import type { PolicyState } from "./ChatPage";

afterEach(cleanup);
const okPolicy: PolicyState = { state: "ok", info: { id: 1, library: "x", modelSize: "medium", modelSha256: "0x", labels: "" }, matches: true };
const base = {
  turns: [], maskedCount: 0, policy: okPolicy, modelVerified: true, address: null as string | null, onConnect: vi.fn(), connecting: false,
  walletMessage: null as string | null, config: { serviceAddress: "qor1svc", priceUqor: "100000", chatReady: true }, receipts: [],
};

test("Connect QoreX calls back", async () => {
  const onConnect = vi.fn();
  render(<ChainPanel {...base} onConnect={onConnect} />);
  await userEvent.click(screen.getByRole("button", { name: "Connect QoreX" }));
  expect(onConnect).toHaveBeenCalled();
});
test("shows the price from the server", () => {
  render(<ChainPanel {...base} />);
  expect(screen.getByText("0.1 QOR per question")).toBeInTheDocument();
});
test("lists receipts with the messages they cover, and offers the transcript", () => {
  render(<ChainPanel {...base} address="qor1abc" turns={[{ role: "user", masked: "a" }, { role: "assistant", masked: "b" }, { role: "user", masked: "c" }, { role: "assistant", masked: "d" }]}
    receipts={[{ txHash: "46CB".repeat(16), turns: 1, pqcSigBytes: 4627 }, { txHash: "54B1".repeat(16), turns: 3, pqcSigBytes: null }]} />);
  expect(screen.getByText(/messages 1-1/)).toBeInTheDocument();
  expect(screen.getByText(/messages 1-3/)).toBeInTheDocument();
  expect(screen.getByText(/4,627 B/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Download transcript" })).toBeEnabled();
});
test("a model mismatch is shown as a warning", () => {
  render(<ChainPanel {...base} policy={{ ...okPolicy, matches: false } as PolicyState} />);
  expect(screen.getByText("Model does not match policy #1")).toBeInTheDocument();
});
