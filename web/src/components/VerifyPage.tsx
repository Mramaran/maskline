import { useState } from "react";
import { fetchTx as realFetchTx, readReceipt, type Receipt } from "../lib/chain";
import { parseAnyMemo, parseMemo, transcriptHash, type ReceiptMemo, type Turn } from "../lib/transcript";
import { EXPLORER_TX, formatQor } from "../lib/receipts";

type Outcome =
  | { kind: "match" | "mismatch"; receipt: Receipt; memo: ReceiptMemo }
  | { kind: "not_found" | "not_maskline" | "bad_file" };

type Row = {
  index: number;
  txHash: string;
  turns: number;
  result: "match" | "does not match" | "not found" | "not a Maskline receipt";
  receipt?: Receipt;
};

const MESSAGES = {
  match: "Match: this transcript is the one recorded in this transaction",
  mismatch: "Does not match: the transcript differs from the recorded hash",
  not_found: "Transaction not found",
  not_maskline: "Not a Maskline receipt",
  bad_file: "Not a transcript file",
};

type Transcript = { version: 1; turns: Turn[] } | { version: 2; turns: Turn[]; receipts: { txHash: string; turns: number }[] };

function parseTurns(raw: unknown): Turn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: Turn[] = [];
  for (const t of raw) {
    const { role, masked } = (t ?? {}) as { role?: unknown; masked?: unknown };
    if ((role !== "user" && role !== "assistant") || typeof masked !== "string") return null;
    turns.push({ role, masked });
  }
  return turns;
}

function parseTranscript(text: string): Transcript | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const d = (data ?? {}) as { version?: unknown; turns?: unknown; receipts?: unknown };
  const turns = parseTurns(d.turns);
  if (!turns) return null;
  if (d.version === 1) return { version: 1, turns };
  if (d.version !== 2 || !Array.isArray(d.receipts)) return null;
  const receipts: { txHash: string; turns: number }[] = [];
  for (const r of d.receipts) {
    const { txHash, turns: n } = (r ?? {}) as { txHash?: unknown; turns?: unknown };
    if (typeof txHash !== "string" || !Number.isSafeInteger(n) || (n as number) < 1 || (n as number) > turns.length) return null;
    receipts.push({ txHash, turns: n as number });
  }
  return { version: 2, turns, receipts };
}

const explorer = (hash: string) => EXPLORER_TX + hash.trim().replace(/^0x/i, "").toUpperCase();

export function VerifyPage({ fetchTx = realFetchTx }: { fetchTx?: (hash: string) => Promise<unknown | null> }) {
  const [hash, setHash] = useState("");
  const [transcript, setTranscript] = useState<Transcript | "bad" | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);

  const isV2 = transcript !== null && transcript !== "bad" && transcript.version === 2;
  const ready = transcript !== null && (isV2 || hash.trim().length > 0);

  async function onFile(f: File | undefined) {
    setOutcome(null);
    setRows(null);
    setTranscript(f ? (parseTranscript(await f.text()) ?? "bad") : null);
  }

  async function verifyOne(turns: Turn[]) {
    const tx = await fetchTx(hash.trim());
    if (tx === null) return setOutcome({ kind: "not_found" });
    const receipt = readReceipt(tx);
    const memo = parseMemo(receipt.memo);
    if (!memo) return setOutcome({ kind: "not_maskline" });
    const same = (await transcriptHash(turns)) === memo.hash;
    setOutcome({ kind: same ? "match" : "mismatch", receipt, memo });
  }

  async function verifyAll(t: Extract<Transcript, { version: 2 }>) {
    const out: Row[] = [];
    for (const [i, r] of t.receipts.entries()) {
      const base = { index: i + 1, txHash: r.txHash, turns: r.turns };
      const tx = await fetchTx(r.txHash);
      if (tx === null) {
        out.push({ ...base, result: "not found" });
        continue;
      }
      const receipt = readReceipt(tx);
      const memo = parseAnyMemo(receipt.memo);
      if (!memo) {
        out.push({ ...base, result: "not a Maskline receipt", receipt });
        continue;
      }
      const same = memo.turns === r.turns && (await transcriptHash(t.turns.slice(0, r.turns))) === memo.hash;
      out.push({ ...base, result: same ? "match" : "does not match", receipt });
    }
    setRows(out);
  }

  async function onVerify() {
    if (!ready) return;
    setBusy(true);
    setOutcome(null);
    setRows(null);
    try {
      if (transcript === "bad" || transcript === null) return setOutcome({ kind: "bad_file" });
      if (transcript.version === 2) await verifyAll(transcript);
      else await verifyOne(transcript.turns);
    } finally {
      setBusy(false);
    }
  }

  const lastCovered = isV2 && transcript.receipts.length > 0 ? transcript.receipts[transcript.receipts.length - 1].turns : 0;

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
            Choose the <code>maskline-transcript.json</code> file saved from the chat. A file with one receipt per question is checked
            receipt by receipt; for an older single-receipt file, also paste its transaction hash. No wallet is needed.
          </p>
          <label>
            Transcript file
            <input type="file" aria-label="Transcript file" accept="application/json,.json" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          {!isV2 && (
            <label>
              Transaction hash
              <input type="text" aria-label="Transaction hash" value={hash} onChange={(e) => setHash(e.target.value)} spellCheck={false} />
            </label>
          )}
          <button type="submit" disabled={busy || !ready}>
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
                    <a href={explorer(hash)} target="_blank" rel="noreferrer">
                      open transaction
                    </a>{" "}
                    <span className="muted">(switch the explorer to Testnet)</span>
                  </dd>
                </dl>
              </>
            )}
          </div>
        )}

        {rows && (
          <div className="verify-result">
            {rows.map((r) => (
              <div key={r.index} className="verify-row">
                <p className={`strong ${r.result === "match" ? "ok" : "warn"}`}>{`Receipt ${r.index}, messages 1-${r.turns}: ${r.result}`}</p>
                {r.receipt && r.receipt.code !== 0 && <p className="warn">This transaction failed on chain</p>}
                {r.receipt && r.receipt.hybrid !== "verified" && <p className="warn">Not post-quantum: this receipt was not hybrid-signed</p>}
                {r.receipt && (
                  <p className="muted small">
                    hybrid {r.receipt.hybrid}
                    {r.receipt.amountUqor !== null && ` · paid ${formatQor(r.receipt.amountUqor.toString())} QOR to ${r.receipt.recipient}`}
                    {` · block ${r.receipt.height} · `}
                    <a href={explorer(r.txHash)} target="_blank" rel="noreferrer">
                      open
                    </a>
                  </p>
                )}
              </div>
            ))}
            {isV2 && transcript.turns.length > lastCovered && <p className="muted">The last answer is not covered by a receipt</p>}
            <p className="muted small">In the explorer, switch the network to Testnet (top right).</p>
          </div>
        )}
      </section>
    </main>
  );
}
