// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { connect, recordReceipt } from "./qorex";

afterEach(() => vi.unstubAllGlobals());

// getQorexNative() only accepts a provider that has getKey and signDirect.
const native = (over: Record<string, unknown>) => ({
  qorex: { native: { isQoreX: true, capabilities: ["signAndBroadcast"], getKey: async () => ({ bech32Address: "qor1abc" }), signDirect: async () => ({}), enable: async () => null, ...over } },
});
const stub = (over: Record<string, unknown>) => vi.stubGlobal("qorex", native(over).qorex);

test("connect returns the active address", async () => {
  stub({});
  await expect(connect()).resolves.toEqual({ address: "qor1abc" });
});
test("wallet rejection maps to 'rejected'", async () => {
  stub({ enable: async () => { throw Object.assign(new Error("QoreX: signature rejected"), { code: 4001 }); } });
  await expect(connect()).rejects.toMatchObject({ reason: "rejected" });
});
test("no wallet maps to 'not_installed'", async () => {
  vi.stubGlobal("qorex", undefined);
  await expect(connect()).rejects.toMatchObject({ reason: "not_installed" });
});
test("an unsupported chain maps to 'wrong_network'", async () => {
  stub({ enable: async () => { throw new Error("QoreX: unsupported chain qorechain-diana"); } });
  await expect(connect()).rejects.toMatchObject({ reason: "wrong_network" });
});
test("recordReceipt sends one 1 uqor MsgSend to self with the memo on testnet", async () => {
  let req: any;
  stub({ signAndBroadcast: async (r: unknown) => { req = r; return { txHash: "AB", code: 0, shield: "shielded" }; } });
  const memo = `maskline:v1:${"0".repeat(64)}:p1:n0:m0`;
  await expect(recordReceipt("qor1abc", memo)).resolves.toEqual({ txHash: "AB", code: 0, shield: "shielded" });
  expect(req.chainId).toBe("qorechain-diana");
  expect(req.memo).toBe(memo);
  expect(req.messages).toHaveLength(1);
  expect(req.messages[0].typeUrl).toBe("/cosmos.bank.v1beta1.MsgSend");
  const { MsgSend } = await import("cosmjs-types/cosmos/bank/v1beta1/tx");
  expect(MsgSend.decode(req.messages[0].value)).toMatchObject({ fromAddress: "qor1abc", toAddress: "qor1abc", amount: [{ denom: "uqor", amount: "1" }] });
});
test("a memo over 256 bytes is refused before the wallet is asked", async () => {
  const send = vi.fn();
  stub({ signAndBroadcast: send });
  await expect(recordReceipt("qor1abc", "x".repeat(257))).rejects.toMatchObject({ reason: "failed" });
  expect(send).not.toHaveBeenCalled();
});
