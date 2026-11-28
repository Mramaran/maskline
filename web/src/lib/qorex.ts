import { getQorexNative, isQorexIntegrationError, qorexSignAndBroadcast, QORECHAIN_TESTNET_CHAIN_ID } from "@qorechain/qorex-types";
import { MsgSend } from "cosmjs-types/cosmos/bank/v1beta1/tx";

export const CHAIN_ID = QORECHAIN_TESTNET_CHAIN_ID; // "qorechain-diana"
const MEMO_MAX_BYTES = 256;

export type WalletErrorReason = "not_installed" | "wrong_network" | "rejected" | "failed";

export class WalletError extends Error {
  constructor(
    readonly reason: WalletErrorReason,
    message: string,
  ) {
    super(message);
    this.name = "WalletError";
  }
}

/** Maps what QoreX throws to one of four reasons. Rejection shape (code 4001) is to be confirmed on a real prompt. */
function toWalletError(e: unknown): WalletError {
  if (e instanceof WalletError) return e;
  const message = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: unknown } | null)?.code;
  if (isQorexIntegrationError(e, "QOREX_NOT_INSTALLED")) return new WalletError("not_installed", message);
  if (code === 4001 || /reject|denied|cancel/i.test(message)) return new WalletError("rejected", message);
  if (/unsupported chain|unrecognized chain|network/i.test(message)) return new WalletError("wrong_network", message);
  return new WalletError("failed", message);
}

function native() {
  const n = getQorexNative();
  if (!n) throw new WalletError("not_installed", "QoreX was not found in this page.");
  return n;
}

export async function connect(): Promise<{ address: string }> {
  try {
    const n = native();
    await n.enable(CHAIN_ID);
    const key = await n.getKey(CHAIN_ID);
    return { address: key.bech32Address };
  } catch (e) {
    throw toWalletError(e);
  }
}

async function send(from: string, to: string, amountUqor: string, memo: string): Promise<{ txHash: string; code: number; shield: string }> {
  if (new TextEncoder().encode(memo).length > MEMO_MAX_BYTES) throw new WalletError("failed", `memo is over ${MEMO_MAX_BYTES} bytes`);
  try {
    const msg = MsgSend.fromPartial({ fromAddress: from, toAddress: to, amount: [{ denom: "uqor", amount: amountUqor }] });
    const { txHash, code, shield } = await qorexSignAndBroadcast(
      { chainId: CHAIN_ID, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: MsgSend.encode(msg).finish() }], memo },
      { native: native() },
    );
    return { txHash, code, shield };
  } catch (e) {
    throw toWalletError(e);
  }
}

/** One 1 uqor MsgSend from the address to itself; QoreX adds the hybrid secp256k1 + ML-DSA-87 signature. */
export function recordReceipt(address: string, memo: string) {
  return send(address, address, "1", memo);
}

/** Pays for one question: MsgSend of the price to the service address, memo committing to the conversation. */
export function payQuestion(from: string, to: string, amountUqor: string, memo: string) {
  return send(from, to, amountUqor, memo);
}
