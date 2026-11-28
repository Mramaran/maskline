import type { PublicConfig } from "../lib/api";
import type { Turn } from "../lib/transcript";
import type { PolicyState } from "./ChatPage";

export const EXPLORER_TX = "https://dashboard.qorechain.io/explorer/tx/";

/** One paid question. `turns` is how many messages its memo commits to. */
export type ReceiptRow = { txHash: string; turns: number; pqcSigBytes: number | null };

function downloadTranscript(turns: Turn[], receipts: ReceiptRow[]) {
  const file = { version: 2, turns, receipts: receipts.map(({ txHash, turns: n }) => ({ txHash, turns: n })) };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "maskline-transcript.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

/** uqor (10^-6 QOR) as a short QOR amount, e.g. "100000" -> "0.1". */
export function formatQor(uqor: string): string {
  if (!/^[0-9]+$/.test(uqor)) return uqor;
  const n = BigInt(uqor);
  const whole = n / 1000000n;
  const frac = (n % 1000000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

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

type Props = {
  turns: Turn[];
  maskedCount: number;
  policy: PolicyState;
  modelVerified: boolean;
  address: string | null;
  onConnect: () => void;
  connecting: boolean;
  walletMessage: string | null;
  config: PublicConfig | null;
  receipts: ReceiptRow[];
};

export function ChainPanel({ turns, maskedCount, policy, modelVerified, address, onConnect, connecting, walletMessage, config, receipts }: Props) {
  return (
    <section className="panel chain">
      <header>
        <h2>On chain</h2>
      </header>
      <dl className="facts">
        <dt>Masking</dt>
        <PolicyLine policy={policy} modelVerified={modelVerified} />
        <dt>Price</dt>
        <dd>{config ? `${formatQor(config.priceUqor)} QOR per question` : "…"}</dd>
        <dt>Messages</dt>
        <dd>{turns.length}</dd>
        <dt>Items masked</dt>
        <dd>{maskedCount}</dd>
      </dl>
      <div className="receipt">
        {!address ? (
          <button type="button" onClick={onConnect} disabled={connecting}>
            Connect QoreX
          </button>
        ) : (
          <p className="muted small">
            Wallet {address.slice(0, 10)}…{address.slice(-6)} · testnet
          </p>
        )}
        {walletMessage && <p className="warn">{walletMessage}</p>}
        {receipts.length > 0 && (
          <div className="recorded">
            <p className="ok strong">
              {receipts.length} paid {receipts.length === 1 ? "question" : "questions"} · each hybrid-signed and checked by the server
            </p>
            <ol className="receipts">
              {receipts.map((r, i) => (
                <li key={r.txHash} className="small">
                  #{i + 1}{" "}
                  <a href={EXPLORER_TX + r.txHash} target="_blank" rel="noreferrer">
                    {r.txHash.slice(0, 8)}…
                  </a>{" "}
                  messages 1-{r.turns}
                  {r.pqcSigBytes !== null && <span className="muted"> · ML-DSA-87 {r.pqcSigBytes.toLocaleString("en-US")} B</span>}
                </li>
              ))}
            </ol>
            <p className="muted small">In the explorer, switch the network to Testnet (top right) to see them.</p>
            <button type="button" className="ghost" onClick={() => downloadTranscript(turns, receipts)}>
              Download transcript
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
