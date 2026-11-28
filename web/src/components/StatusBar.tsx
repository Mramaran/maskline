import type { PublicConfig } from "../lib/api";
import { formatQor } from "../lib/receipts";
import type { PolicyState } from "./ChatPage";
import { Raccoon, type Mood } from "./Raccoon";

export type View = "yours" | "ai";

function PolicyStatus({ policy, modelVerified }: { policy: PolicyState; modelVerified: boolean }) {
  if (!modelVerified) return <span className="warn">Model files failed their checksum</span>;
  switch (policy.state) {
    case "loading":
      return <span>Reading policy…</span>;
    case "unset":
      return <span>No policy contract configured</span>;
    case "error":
      return <span className="warn">Could not read policy: {policy.message}</span>;
    case "ok":
      return policy.matches ? (
        <span className="ok" title={`${policy.info.modelSize} masking model`}>
          Model matches policy #{policy.info.id}
        </span>
      ) : (
        <span className="warn">Model does not match policy #{policy.info.id}</span>
      );
  }
}

type Props = {
  mood: Mood;
  /** Distinct values replaced by placeholders in this conversation; none of them left the browser. */
  stayed: number;
  view: View;
  onView: (v: View) => void;
  policy: PolicyState;
  modelVerified: boolean;
  config: PublicConfig | null;
  address: string | null;
  onConnect: () => void;
  connecting: boolean;
  walletMessage: string | null;
  onNewChat: () => void;
  busy: boolean;
};

export function StatusBar({ mood, stayed, view, onView, policy, modelVerified, config, address, onConnect, connecting, walletMessage, onNewChat, busy }: Props) {
  return (
    <div className="statusbar">
      <div className="statusbar-row">
        <Raccoon mood={mood} />
        <div className="seg" role="group" aria-label="Show the conversation as">
          <button type="button" aria-pressed={view === "yours"} onClick={() => onView("yours")}>
            Your view
          </button>
          <button type="button" aria-pressed={view === "ai"} onClick={() => onView("ai")}>
            AI's view
          </button>
        </div>
        <span className="facts-line">
          <PolicyStatus policy={policy} modelVerified={modelVerified} />
          {config && <span>{formatQor(config.priceUqor)} QOR per question</span>}
          {stayed > 0 && (
            <span className="stayed" title="Each was replaced by a placeholder before sending. The real values exist only in this browser.">
              {stayed} {stayed === 1 ? "value" : "values"} never left this browser
            </span>
          )}
        </span>
        <span className="statusbar-actions">
          {address ? (
            <span className="wallet" title={address}>
              {address.slice(0, 8)}…{address.slice(-4)} · testnet
            </span>
          ) : (
            <button type="button" className="quiet" onClick={onConnect} disabled={connecting}>
              Connect QoreX
            </button>
          )}
          <button type="button" className="quiet" onClick={onNewChat} disabled={busy}>
            New chat
          </button>
        </span>
      </div>
      {walletMessage && <p className="warn statusbar-note">{walletMessage}</p>}
    </div>
  );
}
