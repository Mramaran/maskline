import { memo, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { FILE_ACCEPT } from "../lib/extract";
import { placeholdersIn } from "../lib/placeholders";
import type { AttachState, LeakNotice } from "./ChatPage";
import { FileChip } from "./FileChip";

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

/** The masked file text; redrawn only when it changes, not on every keystroke in the question. */
const FilePreview = memo(function FilePreview({ text, onSelect }: { text: string; onSelect: () => void }) {
  return (
    <details className="will-see-file">
      <summary>Attached file as the AI will see it</summary>
      <div className="will-see-text" onMouseUp={onSelect} onKeyUp={onSelect}>
        <Highlighted text={text} leak={null} />
      </div>
    </details>
  );
});

type Props = {
  /** True once the conversation holds a file, so sending goes to APInex. Shown here because the composer stays on screen. */
  hasFile: boolean;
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
  attach: AttachState | null;
  /** A chosen or dropped file; replaces the one attached. */
  onFile: (file: File) => void;
  /** Removes the file, or cancels reading or masking it. */
  onRemoveFile: () => void;
  onPassword: (password: string) => void;
};

/** Asks for a locked PDF's password. The value lives only in the field and is cleared once handed over. */
function PasswordField({ wrong, onPassword }: { wrong: boolean; onPassword: (password: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const submit = () => {
    const value = field.current?.value ?? "";
    if (!value) return;
    if (field.current) field.current.value = "";
    onPassword(value);
  };
  return (
    <div className="file-password">
      <label>
        <span>{wrong ? "That password did not open it. Try again. " : ""}This PDF is locked. Enter its password. It is used only in this browser.</span>
        <input
          ref={field}
          type="password"
          autoComplete="off"
          onKeyDown={(ev) => {
            if (ev.key === "Enter") {
              ev.preventDefault();
              submit();
            }
          }}
        />
      </label>
      <button type="button" className="quiet" onClick={submit}>
        Open
      </button>
    </div>
  );
}

export function Composer(p: Props) {
  const [selection, setSelection] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const ready = p.attach?.phase === "ready" ? p.attach : null;
  const fileLocked = p.pending || p.onRetry !== null;
  const fileText = ready ? `${ready.masked.maskedName}\n\n${ready.masked.maskedText}` : "";
  const fileCount = useMemo(() => new Set(placeholdersIn(fileText)).size, [fileText]);

  const readSelection = useCallback(() => {
    const s = window.getSelection()?.toString().trim() ?? "";
    setSelection(s && !/[[\]]/.test(s) ? s : null);
  }, []);

  return (
    <form
      className="composer"
      onSubmit={(ev) => {
        ev.preventDefault();
        p.onSend();
      }}
      onDragOver={(ev) => {
        if (ev.dataTransfer.types.includes("Files")) ev.preventDefault();
      }}
      onDrop={(ev) => {
        const file = ev.dataTransfer.files[0];
        if (!file) return;
        ev.preventDefault();
        // While paying, asking or holding a paid retry, the file on screen must stay the one being paid for.
        if (fileLocked) return;
        p.onFile(file);
      }}
    >
      {p.hasFile && (
        <p className="file-route" role="note">
          This conversation includes a file. If you send, the whole masked conversation goes to APInex.
        </p>
      )}
      {ready && (
        <FileChip
          name={ready.name}
          detail={ready.detail}
          count={fileCount}
          warnings={ready.warnings}
          onRemove={fileLocked ? undefined : p.onRemoveFile}
        />
      )}
      {(p.attach?.phase === "reading" || p.attach?.phase === "masking") && (
        <div className="composer-row file-progress">
          <progress max={100} value={p.attach.phase === "masking" ? p.attach.percent : undefined} aria-label="File progress" />
          <button type="button" className="quiet" onClick={p.onRemoveFile}>
            Cancel
          </button>
        </div>
      )}
      {p.attach?.phase === "password" && (
        <div className="composer-row">
          <PasswordField wrong={p.attach.wrong} onPassword={p.onPassword} />
          <button type="button" className="quiet" onClick={p.onRemoveFile}>
            Cancel
          </button>
        </div>
      )}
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
      {ready && <FilePreview text={fileText} onSelect={readSelection} />}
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
          <input
            ref={picker}
            type="file"
            hidden
            aria-label="File to attach"
            accept={FILE_ACCEPT}
            onChange={(ev) => {
              const file = ev.target.files?.[0];
              ev.target.value = "";
              if (file) p.onFile(file);
            }}
          />
          {!p.onRetry && (
            <button type="button" className="quiet attach" aria-label="Attach a file" title={`Attach a file (${FILE_ACCEPT.split(",").join(" ")})`} onClick={() => picker.current?.click()} disabled={p.pending}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M10.5 4.5 5.8 9.2a1.5 1.5 0 0 0 2.1 2.1l5-5a3 3 0 0 0-4.2-4.2l-5.2 5.2a4.5 4.5 0 0 0 6.4 6.4L13.5 10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </button>
          )}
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
