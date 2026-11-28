import { useEffect, useMemo, useRef, useState } from "react";
import { findLeaks, type Leak } from "../../shared/leakCheck";
import { getConfig as realGetConfig, isLeak, isReply, type PublicConfig, type RouteInfo, type sendChat } from "../lib/api";
import { fetchTx as realFetchTx, readReceipt } from "../lib/chain";
import type { Masker } from "../lib/masker";
import { placeholdersIn } from "../lib/placeholders";
import { modelMatches, PolicyNotConfigured, readCurrentPolicy, type MaskPolicyInfo } from "../lib/policy";
import { connect, payQuestion, WalletError, type WalletErrorReason } from "../lib/qorex";
import { buildMemoV2, transcriptHash, type Turn } from "../lib/transcript";
import { ChainPanel, type ReceiptRow } from "./ChainPanel";
import { SeenPanel } from "./SeenPanel";
import { TypedPanel } from "./TypedPanel";

export type Entry = {
  role: Turn["role"];
  real: string;
  masked: string;
  unrestored: string[];
  model?: string;
  route?: RouteInfo;
};

export type LeakNotice = { text: string; leaks: Leak[] };

export type PolicyState =
  | { state: "loading" }
  | { state: "unset" }
  | { state: "error"; message: string }
  | { state: "ok"; info: MaskPolicyInfo; matches: boolean };

type Wallet = { connect: typeof connect; payQuestion: typeof payQuestion };
type Step = "approve" | "chain" | "ai";
/** A question that was paid for but has no answer yet; retried with the same transaction. */
type Paid = { next: Turn[]; userEntry: Entry; txHash: string; pqcSigBytes: number | null };

const DEBOUNCE_MS = 300;
const MAX_TURNS = 40;
const MAX_CHARS = 4000;

const STEP_TEXT: Record<Step, string> = {
  approve: "Approve the payment in QoreX…",
  chain: "Waiting for the chain…",
  ai: "Asking the AI…",
};

export const WALLET_MESSAGES: Record<WalletErrorReason, string> = {
  not_installed: "QoreX is not installed in this browser. Masking works without it; sending needs QoreX.",
  wrong_network: "QoreX is on another network. Switch it to testnet (diana) and try again.",
  rejected: "You declined the request in QoreX. Nothing was sent.",
  failed: "QoreX could not send the payment. Nothing was sent.",
};

const AFTER_PAYMENT: Record<string, string> = {
  rate_limited: "Free model limit reached.",
  model_failed: "The model did not answer.",
  not_configured: "The AI is not configured on this server.",
  receipt_not_found: "The server could not find your payment on chain yet.",
  tx_failed: "Your payment transaction failed on chain.",
  not_hybrid: "Your payment was not hybrid-signed, so it is not accepted.",
  not_paid: "The payment did not reach the service address or was below the price.",
  memo_mismatch: "The payment's memo does not match this conversation.",
  receipt_expired: "The payment is older than 15 minutes.",
};

type Props = {
  masker: Masker;
  send: typeof sendChat;
  readPolicy?: typeof readCurrentPolicy;
  wallet?: Wallet;
  fetchTx?: typeof realFetchTx;
  getConfig?: typeof realGetConfig;
};

export function ChatPage({
  masker,
  send,
  readPolicy = readCurrentPolicy,
  wallet = { connect, payQuestion },
  fetchTx = realFetchTx,
  getConfig = realGetConfig,
}: Props) {
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState("");
  const [previewFor, setPreviewFor] = useState("");
  const [maskVersion, setMaskVersion] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [step, setStep] = useState<Step | null>(null);
  const [leak, setLeak] = useState<LeakNotice | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [policy, setPolicy] = useState<PolicyState>({ state: "loading" });
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletMessage, setWalletMessage] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [paid, setPaid] = useState<Paid | null>(null);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  const turns: Turn[] = useMemo(() => entries.map((e) => ({ role: e.role, masked: e.masked })), [entries]);
  const maskedCount = useMemo(() => new Set(turns.flatMap((t) => placeholdersIn(t.masked))).size, [turns]);

  useEffect(() => {
    const text = draft;
    if (!text.trim()) {
      setPreview(text);
      setPreviewFor(text);
      return;
    }
    const timer = setTimeout(() => {
      masker.mask(text).then(
        ({ masked }) => {
          if (latestDraft.current !== text) return;
          setPreview(masked);
          setPreviewFor(text);
        },
        () => setNotice("Masking failed. Nothing was sent."),
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, maskVersion, masker]);

  useEffect(() => {
    let live = true;
    readPolicy().then(
      (info) => live && setPolicy({ state: "ok", info, matches: masker.verified && modelMatches(info.modelSha256, masker.modelSha256) }),
      (e: unknown) => {
        if (!live) return;
        if (e instanceof PolicyNotConfigured) setPolicy({ state: "unset" });
        else setPolicy({ state: "error", message: e instanceof Error ? e.message : String(e) });
      },
    );
    getConfig().then((c) => live && setConfig(c));
    return () => {
      live = false;
    };
  }, [masker, readPolicy, getConfig]);

  const busy = step !== null;
  const stale = previewFor !== draft;
  const canSend = !!address && draft.trim().length > 0 && !stale && !busy && !paid;

  async function onConnect() {
    setConnecting(true);
    setWalletMessage(null);
    try {
      setAddress((await wallet.connect()).address);
    } catch (e) {
      setWalletMessage(e instanceof WalletError ? WALLET_MESSAGES[e.reason] : WALLET_MESSAGES.failed);
    } finally {
      setConnecting(false);
    }
  }

  /** Reasons to refuse before QoreX is asked, so nobody pays for an answer they cannot get. */
  function refusal(next: Turn[]): string | null {
    if (!config) return "Could not reach the Maskline server. Nothing was sent.";
    if (!config.chatReady) return "The AI is not configured on this server.";
    if (!masker.verified || policy.state === "loading" || (policy.state === "ok" && !policy.matches)) {
      return "The masking model does not match the on-chain policy, so nothing can be sent.";
    }
    if (next.length > MAX_TURNS || preview.length > MAX_CHARS) return "This conversation is too long. Start a new chat.";
    return null;
  }

  async function ask(p: Paid) {
    setStep("ai");
    setNotice(null);
    try {
      const r = await send(p.next, p.txHash);
      if (isReply(r)) {
        const { text, unrestored } = masker.restore(r.reply);
        const aiEntry: Entry = { role: "assistant", real: text, masked: r.reply, unrestored, model: r.model, route: r.route };
        setEntries((prev) => [...prev, p.userEntry, aiEntry]);
        setReceipts((prev) => [...prev, { txHash: p.txHash, turns: p.next.length, pqcSigBytes: p.pqcSigBytes }]);
        setDraft("");
        setPaid(null);
      } else if (isLeak(r)) {
        setLeak({ text: r.turn === p.next.length - 1 ? p.userEntry.masked : "", leaks: r.leaks });
        setPaid(null);
      } else {
        setPaid(p);
        setNotice(`${AFTER_PAYMENT[r.error] ?? "The AI did not answer."} Your payment is kept: try again.`);
      }
    } finally {
      setStep(null);
    }
  }

  async function onSend() {
    if (!canSend || !address) return;
    setLeak(null);
    setNotice(null);
    const next: Turn[] = [...turns, { role: "user", masked: preview }];
    const stop = refusal(next);
    if (stop) return setNotice(stop);
    const leaks = findLeaks(preview);
    if (leaks.length > 0) return setLeak({ text: preview, leaks });

    const userEntry: Entry = { role: "user", real: draft, masked: preview, unrestored: [] };
    setStep("approve");
    try {
      const memo = buildMemoV2({
        hash: await transcriptHash(next),
        policy: policy.state === "ok" ? policy.info.id : 0,
        turns: next.length,
        masked: new Set(next.flatMap((t) => placeholdersIn(t.masked))).size,
      });
      const r = await wallet.payQuestion(address, config!.serviceAddress, config!.priceUqor, memo);
      if (r.code !== 0) {
        setNotice(`The payment failed on chain (code ${r.code}). Nothing was sent.`);
        return setStep(null);
      }
      setStep("chain");
      const tx = await fetchTx(r.txHash);
      const p: Paid = { next, userEntry, txHash: r.txHash, pqcSigBytes: tx ? readReceipt(tx).pqcSigBytes : null };
      await ask(p);
    } catch (e) {
      setNotice(e instanceof WalletError ? WALLET_MESSAGES[e.reason] : WALLET_MESSAGES.failed);
      setStep(null);
    }
  }

  function onMaskAlso(value: string) {
    masker.maskAlso(value);
    setLeak(null);
    setMaskVersion((v) => v + 1);
  }

  function onNewChat() {
    masker.reset();
    setEntries([]);
    setReceipts([]);
    setPaid(null);
    setDraft("");
    setLeak(null);
    setNotice(null);
  }

  return (
    <main className="chat">
      <TypedPanel
        entries={entries}
        draft={draft}
        onDraft={setDraft}
        onSend={onSend}
        canSend={canSend}
        pending={busy}
        notice={notice}
        onNewChat={onNewChat}
        sendLabel={address ? "Pay & send" : "Connect QoreX to send"}
        step={step ? STEP_TEXT[step] : null}
        onRetry={paid ? () => void ask(paid) : null}
        onDiscard={paid ? () => (setPaid(null), setNotice(null)) : null}
      />
      <SeenPanel entries={entries} preview={preview} stale={stale} leak={leak} onMaskAlso={onMaskAlso} />
      <ChainPanel
        turns={turns}
        maskedCount={maskedCount}
        policy={policy}
        modelVerified={masker.verified}
        address={address}
        onConnect={onConnect}
        connecting={connecting}
        walletMessage={walletMessage}
        config={config}
        receipts={receipts}
      />
    </main>
  );
}
