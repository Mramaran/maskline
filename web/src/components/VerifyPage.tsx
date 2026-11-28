import { useState } from "react";
import { fetchTx as realFetchTx, readReceipt, type Receipt } from "../lib/chain";
import { parseMemo, transcriptHash, type ReceiptMemo, type Turn } from "../lib/transcript";
import { EXPLORER_TX } from "./ChainPanel";

type Outcome =
  | { kind: "match" | "mismatch"; receipt: Receipt; memo: ReceiptMemo }
  | { kind: "not_found" | "not_maskline" | "bad_file" };

const MESSAGES = {
  match: "Match: this transcript is the one recorded in this transaction",
  mismatch: "Does not match: the transcript differs from the recorded hash",
  not_found: "Transaction not found",
  not_maskline: "Not a Maskline receipt",
  bad_file: "Not a transcript file",
};

function parseTranscript(text: string): Turn[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const d = data as { version?: unknown; turns?: unknown };
  if (d === null || typeof d !== "object" || d.version !== 1 || !Array.isArray(d.turns)) return null;
  const turns: Turn[] = [];
  for (const t of d.turns as unknown[]) {
    const { role, masked } = (t ?? {}) as { role?: unknown; masked?: unknown };
    if ((role !== "user" && role !== "assistant") || typeof masked !== "string") return null;
    turns.push({ role, masked });
  }
  return turns;
}

export function VerifyPage({ fetchTx = realFetchTx }: { fetchTx?: (hash: string) => Promise<unknown | null> }) {
  const [hash, setHash] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function onVerify() {
    if (!file || !hash.trim()) return;
    setBusy(true);
    setOutcome(null);
    try {
      const turns = parseTranscript(await file.text());
      if (!turns) return setOutcome({ kind: "bad_file" });
      const tx = await fetchTx(hash.trim());
      if (tx === null) return setOutcome({ kind: "not_found" });
      const receipt = readReceipt(tx);
      const memo = parseMemo(receipt.memo);
      if (!memo) return setOutcome({ kind: "not_maskline" });
      const same = (await transcriptHash(turns)) === memo.hash;
      setOutcome({ kind: same ? "match" : "mismatch", receipt, memo });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="verify">
      <section className="panel">
        <header>
          <h2>Verify a receipt</h2>
        </header>
        <form
          className="verify-form"
          onSubmit={(e) => {
            e.preventDefault();
            void onVerify();
          }}
        >
          <p className="muted">
            Paste the transaction hash and choose the <code>maskline-transcript.json</code> file saved when the receipt was recorded.
            The page recomputes the transcript hash and compares it with the one in the transaction. No wallet is needed.
          </p>
          <label>
            Transaction hash
            <input type="text" aria-label="Transaction hash" value={hash} onChange={(e) => setHash(e.target.value)} spellCheck={false} />
          </label>
          <label>
            Transcript file
            <input type="file" aria-label="Transcript file" accept="application/json,.json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <button type="submit" disabled={busy || !file || !hash.trim()}>
            {busy ? "Checking…" : "Verify"}
          </button>
        </form>
        {outcome && (
          <div className="verify-result">
            <p className={`strong ${outcome.kind === "match" ? "ok" : "warn"}`}>{MESSAGES[outcome.kind]}</p>
            {(outcome.kind === "match" || outcome.kind === "mismatch") && (
              <>
                {outcome.kind === "match" && outcome.receipt.hybrid !== "verified" && (
                  <p className="warn strong">Not post-quantum: this receipt was not hybrid-signed</p>
                )}
                <dl className="facts tight">
                  <dt>Sender</dt>
                  <dd>{outcome.receipt.sender}</dd>
                  <dt>Block</dt>
                  <dd>{outcome.receipt.height}</dd>
                  <dt>Hybrid status</dt>
                  <dd>{outcome.receipt.hybrid}</dd>
                  <dt>Policy</dt>
                  <dd>#{outcome.memo.policy}</dd>
                  <dt>Messages</dt>
                  <dd>{outcome.memo.turns}</dd>
                  <dt>Explorer</dt>
                  <dd>
                    <a href={EXPLORER_TX + hash.trim().replace(/^0x/i, "").toUpperCase()} target="_blank" rel="noreferrer">
                      open transaction
                    </a>{" "}
                    <span className="muted">(switch the explorer to Testnet)</span>
                  </dd>
                </dl>
              </>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
