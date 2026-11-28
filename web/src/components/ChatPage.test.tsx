// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Masker } from "../lib/masker";
import { ChatPage } from "./ChatPage";

afterEach(cleanup);

const fakeMasker: Masker = {
  mask: async (text) => {
    const masked = text.split("Asha Rao").join("[PERSON_1]");
    return { masked, count: masked.includes("[PERSON_1]") ? 1 : 0 };
  },
  maskAlso: () => {},
  restore: (text) => ({ text: text.split("[PERSON_1]").join("Asha Rao"), unrestored: [] }),
  modelSha256: "a".repeat(64),
  verified: true,
  reset: () => {},
};

test("sends only masked text and shows the restored reply", async () => {
  const send = vi.fn().mockResolvedValue({ reply: "Sorry, [PERSON_1]." });
  render(<ChatPage masker={fakeMasker} send={send} />);
  await userEvent.type(screen.getByRole("textbox"), "I'm Asha Rao");
  await screen.findByText("I'm [PERSON_1]");
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(send.mock.calls[0][0]).toEqual([{ role: "user", masked: "I'm [PERSON_1]" }]);
  expect(JSON.stringify(send.mock.calls)).not.toContain("Asha");
  await screen.findByText(/Sorry, Asha Rao\./);
});
test("Send is disabled for whitespace", async () => {
  render(<ChatPage masker={fakeMasker} send={vi.fn()} />);
  await userEvent.type(screen.getByRole("textbox"), "   ");
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
});
test("a leak response adds nothing to the conversation", async () => {
  const send = vi.fn().mockResolvedValue({ error: "leak", turn: 0, leaks: [{ kind: "email", start: 0, end: 5 }] });
  render(<ChatPage masker={fakeMasker} send={send} />);
  await userEvent.type(screen.getByRole("textbox"), "a@b.co");
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  await screen.findByText("Mask this and send again");
  expect(screen.queryByText(/AI:/)).toBeNull();
});

const policyInfo = (sha: string) => async () => ({ id: 1, library: "@newmean-ai/pii 1.7.2", modelSize: "medium", modelSha256: sha, labels: "PERSON" });
test("shows a policy match when the loaded model's hash equals the on-chain one", async () => {
  render(<ChatPage masker={fakeMasker} send={vi.fn()} readPolicy={policyInfo(`0x${"A".repeat(64)}`)} />);
  await screen.findByText("Model matches policy");
});
test("warns when the loaded model differs from the policy", async () => {
  render(<ChatPage masker={fakeMasker} send={vi.fn()} readPolicy={policyInfo(`0x${"b".repeat(64)}`)} />);
  await screen.findByText("Model does not match policy #1");
});
