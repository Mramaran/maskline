import { useEffect, useMemo, useRef, useState } from "react";
import type { Leak } from "../../shared/leakCheck";
import { isLeak, isReply, type RouteInfo, type sendChat } from "../lib/api";
import type { Masker } from "../lib/masker";
import { placeholdersIn } from "../lib/placeholders";
import { modelMatches, PolicyNotConfigured, readCurrentPolicy, type MaskPolicyInfo } from "../lib/policy";
import type { Turn } from "../lib/transcript";
import { ChainPanel } from "./ChainPanel";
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

const DEBOUNCE_MS = 300;

type Props = { masker: Masker; send: typeof sendChat; readPolicy?: typeof readCurrentPolicy };

export function ChatPage({ masker, send, readPolicy = readCurrentPolicy }: Props) {
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState("");
  const [previewFor, setPreviewFor] = useState("");
  const [maskVersion, setMaskVersion] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pending, setPending] = useState(false);
  const [leak, setLeak] = useState<LeakNotice | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [policy, setPolicy] = useState<PolicyState>({ state: "loading" });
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
    return () => {
      live = false;
    };
  }, [masker, readPolicy]);

  const stale = previewFor !== draft;
  const canSend = draft.trim().length > 0 && !stale && !pending;

  async function onSend() {
    if (!canSend) return;
    const userEntry: Entry = { role: "user", real: draft, masked: preview, unrestored: [] };
    const next: Turn[] = [...turns, { role: "user", masked: preview }];
    setPending(true);
    setLeak(null);
    setNotice(null);
    try {
      const r = await send(next);
      if (isReply(r)) {
        const { text, unrestored } = masker.restore(r.reply);
        const aiEntry: Entry = { role: "assistant", real: text, masked: r.reply, unrestored, model: r.model, route: r.route };
        setEntries((prev) => [...prev, userEntry, aiEntry]);
        setDraft("");
      } else if (isLeak(r)) {
        setLeak({ text: r.turn === turns.length ? preview : "", leaks: r.leaks });
      } else if (r.error === "rate_limited") {
        setNotice("Free model limit reached, try again later.");
      } else {
        setNotice("The model did not answer. Your message is kept; try again.");
      }
    } finally {
      setPending(false);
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
        pending={pending}
        notice={notice}
        onNewChat={onNewChat}
      />
      <SeenPanel entries={entries} preview={preview} stale={stale} leak={leak} onMaskAlso={onMaskAlso} />
      <ChainPanel turns={turns} maskedCount={maskedCount} policy={policy} modelVerified={masker.verified} />
    </main>
  );
}
