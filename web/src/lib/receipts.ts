import type { RouteInfo } from "./api";
import type { Turn } from "./transcript";

export const EXPLORER_TX = "https://dashboard.qorechain.io/explorer/tx/";

/** One paid question. `turns` is how many messages its memo commits to. */
export type ReceiptRow = { txHash: string; turns: number; pqcSigBytes: number | null };

/** uqor (10^-6 QOR) as a short QOR amount, e.g. "100000" -> "0.1". */
export function formatQor(uqor: string): string {
  if (!/^[0-9]+$/.test(uqor)) return uqor;
  const n = BigInt(uqor);
  const whole = n / 1000000n;
  const frac = (n % 1000000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export const shortHash = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;

const DIFFICULTY = ["trivial", "easy", "moderate", "hard", "expert"];

export function routeLabel(model: string | undefined, route: RouteInfo | undefined): string {
  const by = model ? `answered by ${model}` : "";
  if (!route) return by;
  const why =
    route.classifier === "file"
      ? "routing: file (APInex)"
      : route.classifier === "jev" && route.task
        ? `routing: jev (${route.task}${route.difficulty ? `, ${DIFFICULTY[route.difficulty - 1] ?? route.difficulty}` : ""})`
        : "routing: default";
  return by ? `${by} · ${why}` : why;
}

export function downloadTranscript(turns: Turn[], receipts: ReceiptRow[]) {
  const file = { version: 2, turns, receipts: receipts.map(({ txHash, turns: n }) => ({ txHash, turns: n })) };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "maskline-transcript.json";
  a.click();
  URL.revokeObjectURL(a.href);
}
