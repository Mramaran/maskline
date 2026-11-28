// TEMPORARY (plan Task 7, Steps 1-3): confirms signAndBroadcast with a memo on testnet.
// Removed in Task 7, Step 6.
import { useState } from "react";
import { connect, recordReceipt } from "../lib/qorex";

const MEMO = `maskline:v1:${"0".repeat(64)}:p1:n0:m0`;

export function SpikePage() {
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const add = (line: string) => {
    console.log("[maskline spike]", line);
    setLog((l) => [...l, line]);
  };

  async function run() {
    setBusy(true);
    try {
      const { address } = await connect();
      add(`connected: ${address}`);
      const r = await recordReceipt(address, MEMO);
      add(`result: ${JSON.stringify(r)}`);
      const hash = r.txHash.replace(/^0x/i, "").toUpperCase();
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`/lcd/cosmos/tx/v1beta1/txs/${hash}`);
        if (res.ok) {
          const tx = await res.json();
          const ev = (tx.tx_response?.events ?? []).find((e: { type: string }) => e.type === "pqc_hybrid_verify");
          add(`read back: code ${tx.tx_response?.code}, memo ${JSON.stringify(tx.tx?.body?.memo)}, pqc_hybrid_verify ${JSON.stringify(ev?.attributes ?? "missing")}`);
          break;
        }
        add(`read back try ${i + 1}: HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    } catch (e) {
      const err = e as { reason?: string; message?: string; code?: unknown };
      add(`error: reason=${err.reason} code=${String(err.code)} message=${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="status">
      <h2>Receipt spike (testnet)</h2>
      <p>Sends one 1 uqor transfer to yourself with the memo <code>{MEMO}</code>. QoreX asks you to approve it.</p>
      <button type="button" onClick={run} disabled={busy}>
        {busy ? "Working…" : "Connect QoreX and send test receipt"}
      </button>
      <pre style={{ whiteSpace: "pre-wrap", marginTop: "1rem" }}>{log.join("\n")}</pre>
    </main>
  );
}
