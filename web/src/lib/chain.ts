// Reads a transaction back from QoreChain testnet REST. Field paths confirmed against
// test/fixtures/tx-hybrid.json (tx 46CBBAF8…975D, 2026-11-28).

/** REST base. The public REST API sends no CORS headers, so the browser goes through /lcd (Vite proxy, Vercel rewrite). */
const REST = (import.meta.env?.VITE_QORE_REST_URL as string | undefined) ?? "/lcd";

const PQC_EXTENSION = "/qorechain.pqc.v1.PQCHybridSignature";

export type Receipt = {
  code: number;
  memo: string;
  sender: string;
  height: string;
  /** `status` of the chain's `pqc_hybrid_verify` event, or "missing". */
  hybrid: string;
  pqcSigBytes: number | null;
  secpSigBytes: number | null;
  messageCount: number;
  /** First message's type, recipient and uqor amount (a bank send for receipts). */
  messageType: string;
  recipient: string;
  amountUqor: bigint | null;
  timestamp: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchTx(
  hash: string,
  opts: { tries?: number; delayMs?: number; fetch?: typeof fetch; rest?: string } = {},
): Promise<unknown | null> {
  const { tries = 10, delayMs = 2000, fetch: f = globalThis.fetch, rest = REST } = opts;
  const h = hash.trim().replace(/^0x/i, "").toUpperCase();
  for (let i = 0; i < tries; i++) {
    try {
      const res = await f(`${rest}/cosmos/tx/v1beta1/txs/${h}`);
      if (res.ok) return await res.json();
      if (res.status !== 404) return null;
    } catch {
      // network error: retry like a 404
    }
    if (i < tries - 1) await sleep(delayMs);
  }
  return null;
}

function base64Bytes(s: unknown): number | null {
  if (typeof s !== "string" || s.length === 0) return null;
  const padding = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return (s.length / 4) * 3 - padding;
}

type Attr = { key?: string; value?: string };
type Ev = { type?: string; attributes?: Attr[] };

export function readReceipt(tx: unknown): Receipt {
  const t = (tx ?? {}) as {
    tx?: {
      body?: {
        memo?: string;
        messages?: { "@type"?: string; from_address?: string; to_address?: string; amount?: { denom?: string; amount?: string }[] }[];
        extension_options?: { "@type"?: string; pqc_signature?: string }[];
      };
      signatures?: string[];
    };
    tx_response?: { code?: number; height?: string; events?: Ev[]; timestamp?: string };
  };
  const body = t.tx?.body;
  const resp = t.tx_response;
  const event = resp?.events?.find((e) => e.type === "pqc_hybrid_verify");
  const status = event?.attributes?.find((a) => a.key === "status")?.value;
  const ext = body?.extension_options?.find((o) => o["@type"] === PQC_EXTENSION);
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const first = messages[0];
  const uqor = first?.amount?.find((a) => a.denom === "uqor")?.amount;
  return {
    code: typeof resp?.code === "number" ? resp.code : -1,
    memo: typeof body?.memo === "string" ? body.memo : "",
    sender: body?.messages?.[0]?.from_address ?? "",
    height: resp?.height ?? "",
    hybrid: status ?? "missing",
    pqcSigBytes: base64Bytes(ext?.pqc_signature),
    secpSigBytes: base64Bytes(t.tx?.signatures?.[0]),
    messageCount: messages.length,
    messageType: first?.["@type"] ?? "",
    recipient: first?.to_address ?? "",
    amountUqor: typeof uqor === "string" && /^[0-9]+$/.test(uqor) ? BigInt(uqor) : null,
    timestamp: resp?.timestamp ?? "",
  };
}
