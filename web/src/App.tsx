import { useEffect, useState } from "react";
import { ChatPage } from "./components/ChatPage";
import { SpikePage } from "./components/SpikePage";
import { sendChat } from "./lib/api";
import { createMasker, type Masker } from "./lib/masker";

// One masker per page load; StrictMode runs effects twice in development.
let maskerPromise: Promise<Masker> | null = null;
const loadMasker = () => (maskerPromise ??= createMasker({ modelUrl: "/models/medium/" }));

function ChatLoader() {
  const [masker, setMasker] = useState<Masker | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadMasker().then(
      (m) => live && setMasker(m),
      (e: unknown) => {
        maskerPromise = null;
        if (live) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, []);

  if (error) return <p className="status warn">The masking model did not load: {error}. Nothing can be sent without it.</p>;
  if (!masker) return <p className="status">Loading the masking model (about 12 MB, downloaded once)…</p>;
  return <ChatPage masker={masker} send={sendChat} />;
}

export function App(): JSX.Element {
  const onVerify = window.location.pathname.startsWith("/verify");
  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="/">
          Maskline
        </a>
        <span className="tagline">Personal data is masked in your browser before any AI sees it.</span>
        <nav>
          <a href="/" aria-current={onVerify ? undefined : "page"}>
            Chat
          </a>
          <a href="/verify" aria-current={onVerify ? "page" : undefined}>
            Verify a receipt
          </a>
        </nav>
      </header>
      {window.location.pathname.startsWith("/spike") ? (
        <SpikePage />
      ) : onVerify ? (
        <p className="status">The verify page is not built yet.</p>
      ) : (
        <ChatLoader />
      )}
    </div>
  );
}
