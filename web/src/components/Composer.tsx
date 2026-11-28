import { useState, type ReactNode } from "react";
import type { LeakNotice } from "./ChatPage";

function Highlighted({ text, leak }: { text: string; leak: LeakNotice | null }) {
  const split = text.split(/(\[[A-Z_0-9]+_\d+\])/g).map((p, i) => (/^\[[A-Z_0-9]+_\d+\]$/.test(p) ? <span key={`p${i}`} className="ph sweep">{p}</span> : p));
  if (!leak || leak.text !== text || leak.leaks.length === 0) return <>{split}</>;
  const out: ReactNode[] = [];
  let at = 0;
  leak.leaks.forEach((l, i) => {
    out.push(text.slice(at, l.start));
    out.push(
      <mark key={i} className="leak" title={l.kind}>
        {text.slice(l.start, l.end)}
      </mark>,
    );
    at = l.end;
  });
  out.push(text.slice(at));
  return <>{out}</>;
}

type Props = {
  draft: string;
  onDraft: (s: string) => void;
  preview: string;
  stale: boolean;
  leak: LeakNotice | null;
  onMaskAlso: (value: string) => void;
  onSend: () => void;
  canSend: boolean;
  pending: boolean;
  sendLabel: string;
  /** Set while no wallet is connected: the send button becomes the way to connect one. */
  onConnect: (() => void) | null;
  connecting: boolean;
  status: string | null;
  isNotice: boolean;
  /** True while masking, paying or waiting for the AI; the status line switches to pixel type. */
  working: boolean;
  onRetry: (() => void) | null;
  onDiscard: (() => void) | null;
};

export function Composer(p: Props) {
  const [selection, setSelection] = useState<string | null>(null);

  function readSelection() {
    const s = window.getSelection()?.toString().trim() ?? "";
    setSelection(s && !/[[\]]/.test(s) ? s : null);
  }

  return (
    <form
      className="composer"
      onSubmit={(ev) => {
        ev.preventDefault();
        p.onSend();
      }}
    >
      <textarea
        aria-label="Message"
        placeholder="Write your question. Personal details are masked before it's sent."
        value={p.draft}
        onChange={(ev) => p.onDraft(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" && !ev.shiftKey) {
            ev.preventDefault();
            p.onSend();
          }
        }}
        rows={3}
      />
      {p.draft.trim() && (
        <div className={`will-see ${p.stale ? "stale" : ""}`}>
          <span className={p.stale ? "will-see-label pixel-busy" : "will-see-label"}>{p.stale ? "Masking…" : "AI will see"}</span>
          <span className="will-see-text" onMouseUp={readSelection} onKeyUp={readSelection}>
            <Highlighted text={p.preview} leak={p.leak} />
          </span>
        </div>
      )}
      {(p.leak || selection) && (
        <div className="composer-row">
          {p.leak && <span className="warn">Mask this and send again</span>}
          {selection && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                p.onMaskAlso(selection);
                setSelection(null);
              }}
            >
              Mask this too
            </button>
          )}
        </div>
      )}
      <div className="composer-row">
        <span className={p.isNotice ? "hint warn" : p.working ? "hint pixel-busy" : "hint"} role="status">
          {p.status ?? "Masked and restored in this browser"}
        </span>
        <span className="composer-actions">
          {p.onDiscard && (
            <button type="button" className="quiet" onClick={p.onDiscard} disabled={p.pending}>
              Discard this question
            </button>
          )}
          {p.onRetry && (
            <button type="button" className="primary" onClick={p.onRetry} disabled={p.pending}>
              Try again (already paid)
            </button>
          )}
          {!p.onRetry && p.onConnect && (
            <button type="button" className="outline" onClick={p.onConnect} disabled={p.connecting}>
              {p.connecting ? "Connecting…" : "Connect QoreX to send"}
            </button>
          )}
          {!p.onRetry && !p.onConnect && (
            <button type="submit" className="primary" disabled={!p.canSend}>
              {p.sendLabel}
            </button>
          )}
        </span>
      </div>
    </form>
  );
}
