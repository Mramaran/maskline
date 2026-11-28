export type Role = "user" | "assistant";
export type Turn = { role: Role; masked: string };
export type ReceiptMemo = { hash: string; policy: number; turns: number; masked: number };

export function canonicalTranscript(turns: Turn[]): string {
  return JSON.stringify(turns.map((t) => [t.role, t.masked]));
}

export async function transcriptHash(turns: Turn[]): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalTranscript(turns));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function buildMemo(m: ReceiptMemo): string {
  return `maskline:v1:${m.hash}:p${m.policy}:n${m.turns}:m${m.masked}`;
}

export type MemoVersion = 1 | 2;

export function buildMemoV2(m: ReceiptMemo): string {
  return `maskline:v2:${m.hash}:p${m.policy}:n${m.turns}:m${m.masked}`;
}

const NUM = "(0|[1-9][0-9]*)";
const MEMO = new RegExp(`^maskline:v([12]):([0-9a-f]{64}):p${NUM}:n${NUM}:m${NUM}$`);

/** Parses v1 and v2 receipt memos. */
export function parseAnyMemo(memo: string): (ReceiptMemo & { version: MemoVersion }) | null {
  const m = MEMO.exec(memo);
  if (!m) return null;
  const [policy, turns, masked] = [m[3], m[4], m[5]].map(Number);
  if (![policy, turns, masked].every(Number.isSafeInteger)) return null;
  return { hash: m[2], policy, turns, masked, version: Number(m[1]) as MemoVersion };
}

/** v1 memos only (one receipt per conversation). */
export function parseMemo(memo: string): ReceiptMemo | null {
  const p = parseAnyMemo(memo);
  if (!p || p.version !== 1) return null;
  const { version: _v, ...rest } = p;
  return rest;
}
