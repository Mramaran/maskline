import type { Leak } from "../../shared/leakCheck";
import type { ReceiptError } from "../../api/_receipt";
import type { Turn } from "./transcript";

export type RouteInfo = { task: string | null; difficulty: number | null; classifier: "jev" | "default" | "file" };
export type ChatReply = { reply: string; model?: string; route?: RouteInfo };
export type ChatLeak = { error: "leak"; turn: number; leaks: Leak[] };
export type ChatReceiptError = { error: ReceiptError };
export type ChatResult = ChatReply | ChatLeak | ChatReceiptError | { error: string };
export type PublicConfig = { serviceAddress: string; priceUqor: string; chatReady: boolean; filesReady: boolean; maxChars: number; maxTotalChars: number };

export async function getConfig(): Promise<PublicConfig | null> {
  try {
    const res = await fetch("/api/config");
    if (!res.ok) return null;
    const j = (await res.json()) as Partial<PublicConfig>;
    return typeof j.serviceAddress === "string" &&
      typeof j.priceUqor === "string" &&
      typeof j.chatReady === "boolean" &&
      typeof j.filesReady === "boolean" &&
      typeof j.maxChars === "number" &&
      typeof j.maxTotalChars === "number"
      ? (j as PublicConfig)
      : null;
  } catch {
    return null;
  }
}

/** Posts masked turns only, with the paid receipt. The caller must never pass real values. */
export async function sendChat(turns: Turn[], txHash: string): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turns, txHash }),
    });
  } catch {
    return { error: "network" };
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { error: `http_${res.status}` };
  }
  const j = json as Partial<ChatReply & ChatLeak> & { error?: unknown };
  if (res.ok && typeof j.reply === "string") return j as ChatReply;
  if (j.error === "leak" && Array.isArray(j.leaks)) return j as ChatLeak;
  return { error: typeof j.error === "string" ? j.error : `http_${res.status}` };
}

export const isReply = (r: ChatResult): r is ChatReply => "reply" in r;
export const isLeak = (r: ChatResult): r is ChatLeak => "error" in r && r.error === "leak";
