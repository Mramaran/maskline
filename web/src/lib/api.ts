import type { Leak } from "../../shared/leakCheck";
import type { Turn } from "./transcript";

export type RouteInfo = { task: string | null; difficulty: number | null; classifier: "jev" | "default" };
export type ChatReply = { reply: string; model?: string; route?: RouteInfo };
export type ChatLeak = { error: "leak"; turn: number; leaks: Leak[] };
export type ChatResult = ChatReply | ChatLeak | { error: string };

/** Posts masked turns only. The caller must never pass real values. */
export async function sendChat(turns: Turn[], token?: string): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ turns }),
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
