import { useEffect, useState } from "react";

export type Mood = "idle" | "masking" | "leak" | "paid";

const COLORS: Record<string, string> = {
  B: "#9c8791",
  L: "#eadbd8",
  K: "#2a1a22",
  W: "#fbf7f4",
  R: "#b4321f",
  G: "#c9a227",
};

const BASE = [
  ".BB........BB.",
  ".BLB......BLB.",
  "..BBBBBBBBBB..",
  ".BBBBBBBBBBBB.",
  ".KKKKKBBKKKKK.",
  "KKKWKKBBKKWKKK",
  ".KKKKKBBKKKKK.",
  ".BLLLLLLLLLLB.",
  "..BLLLKKLLLB..",
  "...BLLLLLLB...",
  "....BBBBBB....",
];

type Pixel = [x: number, y: number, c: string];

const edit = (changes: Pixel[]) => {
  const rows = BASE.map((r) => r.split(""));
  for (const [x, y, c] of changes) rows[y][x] = c;
  return rows.map((r) => r.join(""));
};

const EYES_SHUT: Pixel[] = [[3, 5, "K"], [10, 5, "K"], [2, 6, "L"], [3, 6, "L"], [4, 6, "L"], [9, 6, "L"], [10, 6, "L"], [11, 6, "L"]];

export const SPRITES: Record<Mood | "blink", string[]> = {
  idle: BASE,
  blink: edit(EYES_SHUT),
  masking: edit(EYES_SHUT),
  leak: edit([[3, 4, "W"], [10, 4, "W"], [6, 8, "K"], [7, 8, "K"], [0, 1, "B"], [13, 1, "B"], [13, 0, "R"], [13, 2, "R"], [13, 4, "R"]]),
  paid: edit([[10, 5, "K"], [9, 6, "W"], [10, 6, "W"], [0, 8, "G"], [1, 8, "G"], [0, 9, "G"], [1, 9, "G"]]),
};

const LABEL: Record<Mood, string> = {
  idle: "Buddy, your privacy raccoon",
  masking: "Masking your message",
  leak: "Personal data found that is not masked",
  paid: "Payment recorded on chain",
};

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Pixel raccoon whose face shows what Maskline is doing. Blinks now and then when idle. */
export function Raccoon({ mood, scale = 3 }: { mood: Mood; scale?: number }) {
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    if (mood !== "idle" || reducedMotion()) return;
    let close: ReturnType<typeof setTimeout>;
    const timer = setInterval(() => {
      setBlink(true);
      close = setTimeout(() => setBlink(false), 160);
    }, 4200);
    return () => {
      clearInterval(timer);
      clearTimeout(close);
      setBlink(false);
    };
  }, [mood]);

  const rows = SPRITES[mood === "idle" && blink ? "blink" : mood];
  return (
    <svg
      className={`raccoon mood-${mood}`}
      width={14 * scale}
      height={11 * scale}
      viewBox="0 0 14 11"
      shapeRendering="crispEdges"
      role="img"
      aria-label={LABEL[mood]}
      data-mood={mood}
    >
      {rows.flatMap((row, y) =>
        [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={COLORS[c]} />)),
      )}
    </svg>
  );
}
