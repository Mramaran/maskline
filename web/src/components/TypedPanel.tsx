import type { Entry } from "./ChatPage";

function Restored({ text, unrestored }: { text: string; unrestored: string[] }) {
  if (unrestored.length === 0) return <>{text}</>;
  const missing = new Set(unrestored);
  const parts = text.split(/(\[[A-Z_0-9]+_\d+\])/g);
  return (
    <>
      {parts.map((p, i) =>
        missing.has(p) ? (
          <mark key={i} className="unrestored" title="not restored">
            {p}
          </mark>
        ) : (
          p
        ),
      )}
    </>
  );
}

type Props = {
  entries: Entry[];
  draft: string;
  onDraft: (s: string) => void;
  onSend: () => void;
  canSend: boolean;
  pending: boolean;
  notice: string | null;
  onNewChat: () => void;
  sendLabel: string;
  step: string | null;
  onRetry: (() => void) | null;
  onDiscard: (() => void) | null;
};

export function TypedPanel({ entries, draft, onDraft, onSend, canSend, pending, notice, onNewChat, sendLabel, step, onRetry, onDiscard }: Props) {
  return (
    <section className="panel typed">
      <header>
        <h2>You typed</h2>
        <button type="button" className="ghost" onClick={onNewChat} disabled={pending}>
          New chat
        </button>
      </header>
      <ol className="log">
        {entries.map((e, i) =>
          e.role === "user" ? (
            <li key={i} className="msg user">
              {e.real}
            </li>
          ) : (
            <li key={i} className="msg ai">
              {e.unrestored.length === 0 ? (
                `AI: ${e.real}`
              ) : (
                <>
                  AI: <Restored text={e.real} unrestored={e.unrestored} />
                  <small className="note">not restored: {e.unrestored.join(", ")}</small>
                </>
              )}
            </li>
          ),
        )}
      </ol>
      <form
        className="composer"
        onSubmit={(ev) => {
          ev.preventDefault();
          onSend();
        }}
      >
        <textarea
          aria-label="Message"
          placeholder="Type or paste a message. Personal data is masked before anything is sent."
          value={draft}
          onChange={(ev) => onDraft(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.shiftKey) {
              ev.preventDefault();
              onSend();
            }
          }}
          rows={4}
        />
        <div className="row">
          <span className="hint">{notice ?? step ?? "Restored on your device"}</span>
          <button type="submit" disabled={!canSend}>
            {sendLabel}
          </button>
        </div>
        {(onRetry || onDiscard) && (
          <div className="row">
            {onRetry && (
              <button type="button" onClick={onRetry} disabled={pending}>
                Try again (already paid)
              </button>
            )}
            {onDiscard && (
              <button type="button" className="ghost" onClick={onDiscard} disabled={pending}>
                Discard this question
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}
