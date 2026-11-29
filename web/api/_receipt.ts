// Decides whether a transaction pays for, and commits to, exactly this masked conversation.
// Checked in order; the first failure is returned.
import { readReceipt, type Receipt } from "../src/lib/chain.js";
import { parseAnyMemo, transcriptHash, type Turn } from "../src/lib/transcript.js";

export type ReceiptError = "receipt_not_found" | "tx_failed" | "not_hybrid" | "not_paid" | "memo_mismatch" | "receipt_expired";
export type ReceiptConfig = { serviceAddress: string; priceUqor: bigint; maxAgeMs: number };
export type ReceiptCheck = { ok: true; receipt: Receipt } | { ok: false; error: ReceiptError };

const MSG_SEND = "/cosmos.bank.v1beta1.MsgSend";

export async function checkReceipt(tx: unknown | null, turns: Turn[], cfg: ReceiptConfig, nowMs: number): Promise<ReceiptCheck> {
  if (tx === null || tx === undefined) return { ok: false, error: "receipt_not_found" };
  const r = readReceipt(tx);
  if (r.code !== 0) return { ok: false, error: "tx_failed" };
  if (r.hybrid !== "verified") return { ok: false, error: "not_hybrid" };
  const paid =
    r.messageCount === 1 &&
    r.messageType === MSG_SEND &&
    r.recipient === cfg.serviceAddress &&
    r.amountUqor !== null &&
    r.amountUqor >= cfg.priceUqor;
  if (!paid) return { ok: false, error: "not_paid" };
  const memo = parseAnyMemo(r.memo);
  if (!memo || memo.version !== 2 || memo.turns !== turns.length || memo.hash !== (await transcriptHash(turns))) {
    return { ok: false, error: "memo_mismatch" };
  }
  const at = Date.parse(r.timestamp);
  if (!Number.isFinite(at) || nowMs - at > cfg.maxAgeMs) return { ok: false, error: "receipt_expired" };
  return { ok: true, receipt: r };
}
