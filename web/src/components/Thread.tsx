import { useRef, useState, type CSSProperties } from "react";
import type { PublicConfig } from "../lib/api";
import { EXAMPLE } from "../lib/example";
import { placeholdersIn } from "../lib/placeholders";
import { splitPlaceholders } from "../lib/splitPlaceholders";
import { EXPLORER_TX, formatQor, routeLabel, shortHash, type ReceiptRow } from "../lib/receipts";
import type { Entry } from "./ChatPage";
import { FileChip } from "./FileChip";
import { Markdown } from "./Markdown";
import { Raccoon } from "./Raccoon";
import type { View } from "./StatusBar";

const HOLD_MS = 180;

/** A placeholder in the AI's view. Pressing and holding it shows the real value, which only this browser knows. */
function Peek({ ph, real, style }: { ph: string; real: string | undefined; style: CSSProperties }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  if (real === undefined) return <span className="ph sweep" style={style}>{ph}</span>;
  const close = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  return (
    <span
      className={`ph sweep peek${open ? " peeking" : ""}`}
      style={style}
      tabIndex={0}
      title="Press and hold to see the real value. It is shown only on this device."
      aria-label={open ? real : `${ph}, press and hold to see the real value`}
      onPointerDown={(e) => {
        e.preventDefault();
        timer.current = setTimeout(() => setOpen(true), HOLD_MS);
      }}
      onPointerUp={close}
      onPointerLeave={close}
      onPointerCancel={close}
      onBlur={close}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          setOpen(true);
        }
      }}
      onKeyUp={(e) => (e.key === " " || e.key === "Enter") && close()}
    >
      {open ? real : ph}
    </span>
  );
}

/** Delay for the n-th masked value so a sentence's values sweep one after another. */
const sweepDelay = (n: number) => ({ "--d": `${Math.min(n, 8) * 70}ms` }) as CSSProperties;

/** One placeholder: a Peek in the AI's view; the real value, or an "unrestored" mark, in your view. */
export function Placeholder({ ph, values, view, n }: { ph: string; values: Record<string, string>; view: View; n: number }) {
  const style = sweepDelay(n);
  if (view === "ai") return <Peek ph={ph} real={values[ph]} style={style} />;
  const real = values[ph];
  return real !== undefined ? (
    <span className="real sweep" style={style} title={`sent as ${ph}`}>
      {real}
    </span>
  ) : (
    <mark className="unrestored" title="not restored">
      {ph}
    </mark>
  );
}

/** Masked text with each placeholder shown as its real value (your view) or as the placeholder (AI's view). */
export function Segments({ masked, values, view }: { masked: string; values: Record<string, string>; view: View }) {
  let n = 0;
  return (
    <>
      {splitPlaceholders(masked).map((part, i) =>
        part.placeholder ? <Placeholder key={`${view}-${i}`} ph={part.text} values={values} view={view} n={n++} /> : part.text,
      )}
    </>
  );
}

function Ledger({ receipt, price, stayed }: { receipt: ReceiptRow | undefined; price: string | null; stayed: number }) {
  if (!receipt) return <div className="ledger" aria-hidden="true" />;
  return (
    <div className="ledger">
      <span className="ledger-text">
        {price && <span>paid {price} QOR</span>}
        <a href={EXPLORER_TX + receipt.txHash} target="_blank" rel="noreferrer" title={receipt.txHash}>
          tx {shortHash(receipt.txHash)}
        </a>
        {receipt.pqcSigBytes !== null && <span>ML-DSA-87 {receipt.pqcSigBytes.toLocaleString("en-US")} B</span>}
        <span>messages 1-{receipt.turns}</span>
        {stayed > 0 && <span className="stayed">{stayed} stayed here</span>}
      </span>
    </div>
  );
}

type Props = {
  entries: Entry[];
  receipts: ReceiptRow[];
  view: View;
  config: PublicConfig | null;
  /** Puts the example in the message box; null while that would replace typed text or a question is under way. */
  onTry: (() => void) | null;
};

export function Thread({ entries, receipts, view, config, onTry }: Props) {
  const price = config ? formatQor(config.priceUqor) : null;
  const pairs: { q: Entry; a: Entry | undefined }[] = [];
  for (let i = 0; i < entries.length; i += 2) pairs.push({ q: entries[i], a: entries[i + 1] });

  if (pairs.length === 0) {
    return (
      <section className="empty">
        <Raccoon mood="idle" scale={6} />
        <p className="empty-kicker">Meet Buddy, your privacy buddy for AI</p>
        <p className="empty-head">Ask the AI anything. It never sees who you mean.</p>
        <p>
          Names, emails, phone numbers and IDs are swapped for placeholders in this browser before your question leaves it. The answer comes back
          with the real values put back in, here, on your device.
        </p>
        <div className="empty-example">
          <dl>
            <dt>You write</dt>
            <dd>{EXAMPLE.text}</dd>
            <dt>AI will see</dt>
            <dd>
              {splitPlaceholders(EXAMPLE.masked).map((part, i) =>
                part.placeholder ? (
                  <span key={i} className="ph">
                    {part.text}
                  </span>
                ) : (
                  part.text
                ),
              )}
            </dd>
          </dl>
          <button type="button" className="outline" onClick={onTry ?? undefined} disabled={onTry === null}>
            Try this
          </button>
        </div>
      </section>
    );
  }

  return (
    <ol className="thread">
      {pairs.map(({ q, a }, n) => (
        <li key={n} className="turn">
          <span className="turn-no">#{String(n + 1).padStart(3, "0")}</span>
          <div className="question">
            {q.file ? (
              <>
                <FileChip
                  name={<Segments masked={q.file.maskedName} values={q.values} view={view} />}
                  detail={q.file.detail}
                  count={new Set(placeholdersIn(q.file.maskedName + q.file.maskedText)).size}
                />
                <details className="question-file">
                  <summary>{view === "ai" ? "File as the AI saw it" : "File text"}</summary>
                  <div className="question-file-text">
                    <Segments masked={q.file.maskedText} values={q.values} view={view} />
                  </div>
                </details>
                <Segments masked={q.question ?? q.masked} values={q.values} view={view} />
              </>
            ) : (
              <Segments masked={q.masked} values={q.values} view={view} />
            )}
          </div>
          <Ledger receipt={receipts[n]} price={price} stayed={new Set(placeholdersIn(q.masked)).size} />
          {a && (
            <div className="answer-block">
              <div className="answer">
                <Markdown masked={a.masked} values={a.values} view={view} />
              </div>
              <small className="meta">
                {routeLabel(a.model, a.route)}
                {view === "yours" && a.unrestored.length > 0 && <span className="unrestored-note"> · not restored: {a.unrestored.join(", ")}</span>}
              </small>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
