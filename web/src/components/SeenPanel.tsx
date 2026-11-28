import { useState } from "react";
import type { RouteInfo } from "../lib/api";
import type { Entry, LeakNotice } from "./ChatPage";

const DIFFICULTY = ["trivial", "easy", "moderate", "hard", "expert"];

export function routeLabel(model: string | undefined, route: RouteInfo | undefined): string {
  const by = model ? `answered by ${model}` : "";
  if (!route) return by;
  const why =
    route.classifier === "jev" && route.task
      ? `routing: jev (${route.task}${route.difficulty ? `, ${DIFFICULTY[route.difficulty - 1] ?? route.difficulty}` : ""})`
      : "routing: default";
  return by ? `${by} · ${why}` : why;
}

function Highlighted({ text, leak }: { text: string; leak: LeakNotice | null }) {
  if (!leak || leak.text !== text || leak.leaks.length === 0) return <>{text}</>;
  const out: React.ReactNode[] = [];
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
  entries: Entry[];
  preview: string;
  stale: boolean;
  leak: LeakNotice | null;
  onMaskAlso: (value: string) => void;
};

export function SeenPanel({ entries, preview, stale, leak, onMaskAlso }: Props) {
  const [selection, setSelection] = useState<string | null>(null);

  function readSelection() {
    const s = window.getSelection()?.toString().trim() ?? "";
    setSelection(s && !/[[\]]/.test(s) ? s : null);
  }

  return (
    <section className="panel seen">
      <header>
        <h2>The AI saw</h2>
      </header>
      <ol className="log">
        {entries.map((e, i) => (
          <li key={i} className={`msg ${e.role === "user" ? "user" : "ai"}`}>
            {e.masked}
            {e.role === "assistant" && <small className="note">{routeLabel(e.model, e.route)}</small>}
          </li>
        ))}
      </ol>
      <div className="preview-box">
        <div className="preview-label">{stale ? "Masking…" : "Will be sent"}</div>
        <div className={`preview ${stale ? "stale" : ""}`} onMouseUp={readSelection} onKeyUp={readSelection}>
          <Highlighted text={preview} leak={leak} />
        </div>
        {leak && <p className="warn">Mask this and send again</p>}
        {selection && (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              onMaskAlso(selection);
              setSelection(null);
            }}
          >
            Mask this too
          </button>
        )}
      </div>
    </section>
  );
}
