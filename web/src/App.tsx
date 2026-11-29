import { useEffect, useState } from "react";
import { ChatPage } from "./components/ChatPage";
import { PrivacyPage, SiteFooter, TermsPage } from "./components/Legal";
import { VerifyPage } from "./components/VerifyPage";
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

function Page({ path }: { path: string }) {
  if (path.startsWith("/verify")) return <VerifyPage />;
  if (path.startsWith("/terms")) return <TermsPage />;
  if (path.startsWith("/privacy")) return <PrivacyPage />;
  return <ChatLoader />;
}

export function App(): JSX.Element {
  const path = window.location.pathname;
  const onVerify = path.startsWith("/verify");
  const onLegal = path.startsWith("/terms") || path.startsWith("/privacy");
  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="/">
          maskline
        </a>
        <span className="tagline">Your privacy buddy for AI, paid per question on QoreChain</span>
        <nav>
          <a href="/" aria-current={onVerify || onLegal ? undefined : "page"}>
            Chat
          </a>
          <a href="/verify" aria-current={onVerify ? "page" : undefined}>
            Verify a receipt
          </a>
        </nav>
      </header>
      <Page path={path} />
      <SiteFooter />
    </div>
  );
}
