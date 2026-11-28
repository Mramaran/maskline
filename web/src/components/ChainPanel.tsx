import { useState } from "react";
import { fetchTx as realFetchTx, readReceipt, type Receipt } from "../lib/chain";
import { connect, recordReceipt, WalletError, type WalletErrorReason } from "../lib/qorex";
import { buildMemo, transcriptHash, type Turn } from "../lib/transcript";
import type { PolicyState } from "./ChatPage";

export const EXPLORER_TX = "https://dashboard.qorechain.io/explorer/tx/";
const STORE_KEY = "maskline.receipts";

type Wallet = { connect: typeof connect; recordReceipt: typeof recordReceipt };
const realWallet: Wallet = { connect, recordReceipt };

type Recorded = { txHash: string; shield: string; memo: string; turns: Turn[] };
type ReadBack = { state: "reading" } | { state: "not_found" } | { state: "done"; receipt: Receipt };

const WALLET_MESSAGES: Record<WalletErrorReason, string> = {
  not_installed: "QoreX is not installed in this browser. The chat still works; only the receipt needs QoreX.",
  wrong_network: "QoreX is on another network. Switch it to testnet (diana) and try again.",
  rejected: "You declined the request in QoreX. Nothing was recorded.",
  failed: "QoreX could not send the receipt. Nothing was recorded.",
};

function saveReceipt(entry: { txHash: string; memo: string; at: string }) {
  try {
    const list = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as unknown[];
    localStorage.setItem(STORE_KEY, JSON.stringify([...(Array.isArray(list) ? list : []), entry]));
  } catch {
    localStorage.setItem(STORE_KEY, JSON.stringify([entry]));
  }
}

function downloadTranscript(turns: Turn[]) {
  const blob = new Blob([JSON.stringify({ version: 1, turns }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "maskline-transcript.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

const bytes = (n: number | null) => (n === null ? "none" : `${n.toLocaleString("en-US")} B`);

function PolicyLine({ policy, modelVerified }: { policy: PolicyState; modelVerified: boolean }) {
  if (!modelVerified) return <dd className="warn">Model files failed their checksum</dd>;
  switch (policy.state) {
    case "loading":
      return <dd>reading…</dd>;
    case "unset":
      return <dd className="muted">no policy contract configured</dd>;
    case "error":
      return <dd className="warn">could not read: {policy.message}</dd>;
    case "ok":
      return policy.matches ? (
        <dd>
          Policy #{policy.info.id}, {policy.info.modelSize} model
          <small className="ok">Model matches policy</small>
        </dd>
      ) : (
        <dd className="warn">Model does not match policy #{policy.info.id}</dd>
      );
  }
}

function Verdict({ shield, read }: { shield: string; read: ReadBack }) {
  if (read.state === "reading") return <p className="muted">Reading the transaction back from the chain…</p>;
  if (read.state === "not_found") return null;
  const r = read.receipt;
  const pq = r.code === 0 && r.hybrid === "verified" && shield !== "downgraded" && shield !== "classical";
  return (
    <>
      {pq ? <p className="ok strong">Hybrid-signed: verified</p> : <p className="warn strong">Not post-quantum: this receipt was not hybrid-signed</p>}
      <dl className="facts tight">
        <dt>Result code</dt>
        <dd>{r.code}</dd>
        <dt>Block</dt>
        <dd>{r.height}</dd>
        <dt>secp256k1</dt>
        <dd>{bytes(r.secpSigBytes)}</dd>
        <dt>ML-DSA-87</dt>
        <dd>{bytes(r.pqcSigBytes)}</dd>
      </dl>
    </>
  );
}

type Props = {
  turns: Turn[];
  maskedCount: number;
  policy: PolicyState;
  modelVerified: boolean;
  wallet?: Wallet;
  fetchTx?: typeof realFetchTx;
};

export function ChainPanel({ turns, maskedCount, policy, modelVerified, wallet = realWallet, fetchTx = realFetchTx }: Props) {
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const [read, setRead] = useState<ReadBack>({ state: "reading" });

  const policyBlocks = !modelVerified || (policy.state === "ok" && !policy.matches) || policy.state === "loading";
  const canRecord = !!address && turns.length > 0 && !policyBlocks && !busy;

  function fail(e: unknown) {
    setMessage(e instanceof WalletError ? WALLET_MESSAGES[e.reason] : WALLET_MESSAGES.failed);
  }

  async function onConnect() {
    setBusy(true);
    setMessage(null);
    try {
      setAddress((await wallet.connect()).address);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function readBack(txHash: string) {
    setRead({ state: "reading" });
    const tx = await fetchTx(txHash);
    setRead(tx === null ? { state: "not_found" } : { state: "done", receipt: readReceipt(tx) });
  }

  async function onRecord() {
    if (!address || !canRecord) return;
    setBusy(true);
    setMessage(null);
    const snapshot = turns.map((t) => ({ ...t }));
    try {
      const memo = buildMemo({
        hash: await transcriptHash(snapshot),
        policy: policy.state === "ok" ? policy.info.id : 0,
        turns: snapshot.length,
        masked: maskedCount,
      });
      const r = await wallet.recordReceipt(address, memo);
      saveReceipt({ txHash: r.txHash, memo, at: new Date().toISOString() });
      setRecorded({ txHash: r.txHash, shield: r.shield, memo, turns: snapshot });
      await readBack(r.txHash);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel chain">
      <header>
        <h2>On chain</h2>
      </header>
      <dl className="facts">
        <dt>Masking</dt>
        <PolicyLine policy={policy} modelVerified={modelVerified} />
        <dt>Messages</dt>
        <dd>{turns.length}</dd>
        <dt>Items masked</dt>
        <dd>{maskedCount}</dd>
        <dt>Receipt</dt>
        <dd>{recorded ? "recorded" : "not recorded"}</dd>
      </dl>
      <div className="receipt">
        {!address ? (
          <button type="button" onClick={onConnect} disabled={busy}>
            Connect QoreX
          </button>
        ) : (
          <>
            <p className="muted small">Wallet {address.slice(0, 10)}…{address.slice(-6)} · testnet</p>
            <button type="button" onClick={onRecord} disabled={!canRecord}>
              Record receipt
            </button>
          </>
        )}
        {message && <p className="warn">{message}</p>}
        {recorded && (
          <div className="recorded">
            <p className="small">
              tx{" "}
              <a href={EXPLORER_TX + recorded.txHash} target="_blank" rel="noreferrer">
                {recorded.txHash.slice(0, 8)}…{recorded.txHash.slice(-4)}
              </a>{" "}
              · wallet says {recorded.shield}
            </p>
            <p className="muted small">In the explorer, switch the network to Testnet (top right) to see it.</p>
            <Verdict shield={recorded.shield} read={read} />
            {read.state === "not_found" && (
              <p className="warn">
                Not found yet, try again{" "}
                <button type="button" className="ghost" onClick={() => readBack(recorded.txHash)}>
                  Try again
                </button>
              </p>
            )}
            <button type="button" className="ghost" onClick={() => downloadTranscript(recorded.turns)}>
              Download transcript
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
