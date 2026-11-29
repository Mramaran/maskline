import { useEffect, useMemo, useRef, useState } from "react";
import { findLeaks, type Leak } from "../../shared/leakCheck";
import { LIMITS } from "../../shared/limits";
import { getConfig as realGetConfig, isLeak, isReply, type PublicConfig, type RouteInfo, type sendChat } from "../lib/api";
import { fetchTx as realFetchTx, readReceipt } from "../lib/chain";
import { EXAMPLE } from "../lib/example";
import { extractFile, PasswordNeeded } from "../lib/extract";
import type { Masker } from "../lib/masker";
import { maskFile, remaskFile, type MaskedFile } from "../lib/maskFile";
import { composeMessage } from "../lib/message";
import { placeholdersIn } from "../lib/placeholders";
import { modelMatches, PolicyNotConfigured, readCurrentPolicy, type MaskPolicyInfo } from "../lib/policy";
import { connect, payQuestion, WalletError, type WalletErrorReason } from "../lib/qorex";
import { buildMemoV2, transcriptHash, type Turn } from "../lib/transcript";
import { downloadTranscript, type ReceiptRow } from "../lib/receipts";
import { FileRefused } from "../lib/tables";
import { Composer } from "./Composer";
import type { Mood } from "./Raccoon";
import { StatusBar, type View } from "./StatusBar";
import { Thread } from "./Thread";

export type Entry = {
  role: Turn["role"];
  real: string;
  masked: string;
  unrestored: string[];
  /** Real value for each placeholder in `masked` that this browser can restore. */
  values: Record<string, string>;
  model?: string;
  route?: RouteInfo;
  /** A user message with a file: the masked question alone. `masked` stays the whole composed message. */
  question?: string;
  file?: { maskedName: string; maskedText: string; detail: string };
};

/** The file attached to the next question. Only `ready` can be sent. */
export type AttachState =
  | { phase: "reading" }
  | { phase: "password"; wrong: boolean }
  | { phase: "masking"; percent: number }
  | { phase: "ready"; name: string; detail: string; warnings: string[]; masked: MaskedFile };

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
const PAID_MOOD_MS = 2500;
const TOO_LONG = "This conversation is too long. Start a new chat.";
const REPLY_TOO_LONG = "An earlier answer is too long to send back for a follow-up. Start a new chat. Nothing was sent.";
const FILE_TOO_LONG = "This file is too long with this conversation. Start a new chat or use a smaller file. Nothing was sent.";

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
  rate_limited: "The AI service's usage limit was reached.",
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
  extract?: typeof extractFile;
  maskAttachment?: typeof maskFile;
};

export function ChatPage({
  masker,
  send,
  readPolicy = readCurrentPolicy,
  wallet = { connect, payQuestion },
  fetchTx = realFetchTx,
  getConfig = realGetConfig,
  extract = extractFile,
  maskAttachment = maskFile,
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
  const [view, setView] = useState<View>("yours");
  const [justPaid, setJustPaid] = useState(false);
  const [attach, setAttach] = useState<AttachState | null>(null);
  /** The current attach run. A run whose controller is no longer this one never touches the page. */
  const attachRun = useRef<{ ctl: AbortController; file: File } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  const turns: Turn[] = useMemo(() => entries.map((e) => ({ role: e.role, masked: e.masked })), [entries]);
  const stayed = useMemo(() => new Set(turns.filter((t) => t.role === "user").flatMap((t) => placeholdersIn(t.masked))).size, [turns]);

  useEffect(() => {
    if (!justPaid) return;
    const t = setTimeout(() => setJustPaid(false), PAID_MOOD_MS);
    return () => clearTimeout(t);
  }, [justPaid]);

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

  function valuesFor(masked: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const ph of new Set(placeholdersIn(masked))) {
      const r = masker.restore(ph);
      if (r.unrestored.length === 0) out[ph] = r.text;
    }
    return out;
  }

  const busy = step !== null;
  const stale = previewFor !== draft;
  const fileWorking = attach !== null && attach.phase !== "ready" && attach.phase !== "password";
  const masking = (stale && draft.trim().length > 0) || fileWorking;
  const mood: Mood = leak ? "leak" : masking || step === "approve" || step === "chain" ? "masking" : justPaid ? "paid" : "idle";

  useEffect(() => {
    const doing = masking ? "masking…" : step ? STEP_TEXT[step].replace(/…$/, "").toLowerCase() + "…" : null;
    document.title = doing ? `maskline · ${doing}` : "maskline";
  }, [masking, step]);
  useEffect(() => () => void (document.title = "maskline"), []);
  const canSend = !!address && draft.trim().length > 0 && !stale && !busy && !paid && (attach === null || attach.phase === "ready");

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
    if (next.length > LIMITS.maxTurns || preview.length > LIMITS.maxQuestionChars) return TOO_LONG;
    if (next.some((t) => t.role === "assistant" && t.masked.length > LIMITS.maxAssistantChars)) return REPLY_TOO_LONG;
    const total = next.reduce((n, t) => n + t.masked.length, 0);
    if (next[next.length - 1].masked.length > config.maxChars || total > config.maxTotalChars) return attach ? FILE_TOO_LONG : TOO_LONG;
    return null;
  }

  function stopAttach() {
    attachRun.current?.ctl.abort();
    attachRun.current = null;
    setAttach(null);
  }

  /** Reads and masks a file in this browser. Replacing or removing the file aborts this run; its result is then dropped. */
  async function runAttach(file: File, password?: string) {
    attachRun.current?.ctl.abort();
    const run = { ctl: new AbortController(), file };
    attachRun.current = run;
    const current = () => attachRun.current === run;
    setNotice(null);
    setAttach({ phase: "reading" });
    try {
      const read = await (password === undefined ? extract(file) : extract(file, { password }));
      if (!current()) return;
      setAttach({ phase: "masking", percent: 0 });
      const masked = await maskAttachment(
        masker,
        { name: file.name, text: read.text },
        { signal: run.ctl.signal, onProgress: (percent) => current() && setAttach({ phase: "masking", percent }) },
      );
      if (!current()) return;
      setAttach({ phase: "ready", name: file.name, detail: read.detail, warnings: read.warnings, masked });
      // What the file taught the vault applies to the question too: at once without the model, then again with it.
      setPreview((p) => masker.remask(p));
      setMaskVersion((v) => v + 1);
    } catch (e) {
      if (!current()) return;
      if (e instanceof PasswordNeeded) return setAttach({ phase: "password", wrong: e.wrong });
      attachRun.current = null;
      setAttach(null);
      if (e instanceof DOMException && e.name === "AbortError") return;
      setNotice(e instanceof FileRefused ? e.message : "This file could not be read. Nothing was sent.");
    }
  }

  function onPassword(password: string) {
    const run = attachRun.current;
    if (run) void runAttach(run.file, password);
  }

  async function ask(p: Paid) {
    setStep("ai");
    setNotice(null);
    try {
      const r = await send(p.next, p.txHash);
      if (isReply(r)) {
        const { text, unrestored } = masker.restore(r.reply);
        const aiEntry: Entry = { role: "assistant", real: text, masked: r.reply, unrestored, values: valuesFor(r.reply), model: r.model, route: r.route };
        setEntries((prev) => [...prev, p.userEntry, aiEntry]);
        setReceipts((prev) => [...prev, { txHash: p.txHash, turns: p.next.length, pqcSigBytes: p.pqcSigBytes }]);
        setJustPaid(true);
        setDraft("");
        setPaid(null);
        stopAttach();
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
    const file = attach?.phase === "ready" ? attach : null;
    const message = composeMessage(preview, file ? file.masked : null);
    const next: Turn[] = [...turns, { role: "user", masked: message }];
    const stop = refusal(next);
    if (stop) return setNotice(stop);
    if (findLeaks(message).length > 0) {
      const inQuestion = findLeaks(preview);
      setLeak({ text: preview, leaks: inQuestion });
      if (inQuestion.length === 0) setNotice("The attached file still holds an unmasked number or e-mail address. Remove it and attach it again. Nothing was sent.");
      return;
    }

    const userEntry: Entry = {
      role: "user",
      real: draft,
      masked: message,
      unrestored: [],
      values: valuesFor(message),
      ...(file ? { question: preview, file: { maskedName: file.masked.maskedName, maskedText: file.masked.maskedText, detail: file.detail } } : {}),
    };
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
    // Hand-masked values are conversation-wide: the attached file gets them too, without the model.
    setAttach((a) => (a?.phase === "ready" ? { ...a, masked: remaskFile(masker, a.masked) } : a));
    setPreview((p) => masker.remask(p));
    setMaskVersion((v) => v + 1);
  }

  /** Only fills the message box: the user sees the masked preview and decides whether to pay. */
  function onTry() {
    setDraft(EXAMPLE.text);
    input.current?.focus();
  }

  function onNewChat() {
    stopAttach();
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
      <StatusBar
        mood={mood}
        stayed={stayed}
        view={view}
        onView={setView}
        policy={policy}
        modelVerified={masker.verified}
        config={config}
        address={address}
        onConnect={onConnect}
        connecting={connecting}
        walletMessage={walletMessage}
        onNewChat={onNewChat}
        busy={busy}
      />
      <Thread entries={entries} receipts={receipts} view={view} config={config} onTry={draft.trim() || busy || paid ? null : onTry} />
      {receipts.length > 0 && (
        <footer className="thread-foot">
          <span>
            {receipts.length} paid {receipts.length === 1 ? "question" : "questions"}, each hybrid-signed and checked by the server. In the explorer,
            switch the network to Testnet.
          </span>
          <button type="button" className="quiet" onClick={() => downloadTranscript(turns, receipts)}>
            Download transcript
          </button>
        </footer>
      )}
      <Composer
        inputRef={input}
        draft={draft}
        onDraft={setDraft}
        preview={preview}
        stale={stale}
        leak={leak}
        onMaskAlso={onMaskAlso}
        onSend={onSend}
        canSend={canSend}
        pending={busy}
        sendLabel="Pay and send"
        onConnect={address ? null : onConnect}
        connecting={connecting}
        status={notice ?? (step ? STEP_TEXT[step] : attach?.phase === "masking" ? `Masking the file… ${attach.percent}%` : attach?.phase === "reading" ? "Reading the file…" : null)}
        isNotice={notice !== null}
        working={busy || fileWorking}
        onRetry={paid ? () => void ask(paid) : null}
        onDiscard={paid ? () => (setPaid(null), setNotice(null)) : null}
        attach={attach}
        onFile={(file) => void runAttach(file)}
        onRemoveFile={stopAttach}
        onPassword={onPassword}
      />
    </main>
  );
}
