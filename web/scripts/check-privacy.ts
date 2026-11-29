// Local check: are private values hidden in long files and typed questions? All values are made up.
// Runs the page's own masking with the real model. Sends nothing.
// Run from web/: pnpm exec tsx scripts/check-privacy.ts
import { findLeaks } from "../shared/leakCheck";
import { createMasker } from "../src/lib/masker";
import { maskFile } from "../src/lib/maskFile";

let seed = 4242; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const L = (n = 1) => Array.from({ length: n }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[rnd(26)]).join("");
const D = (n: number) => Array.from({ length: n }, () => rnd(10)).join("");
const pan = () => `${L(3)}P${L()}${D(4)}${L()}`;
const mobs = [(d: string) => d, (d: string) => `${d.slice(0, 5)} ${d.slice(5)}`, (d: string) => `+91 ${d.slice(0, 5)} ${d.slice(5)}`, (d: string) => `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`, (d: string) => `0${d.slice(0, 5)}-${d.slice(5)}`];
const first = ["Asha", "Vikram", "Meena", "Karthik", "Divya", "Ravi", "Lakshmi", "Suresh", "Anitha", "Farhan"], lastN = ["Raman", "Mehta", "Iyer", "Nair", "Reddy", "Kumar", "Rao", "Pillai", "Khan", "Bose"];
const gen: Record<string, [string, (i: number) => string]> = {
  PAN: ["PAN", pan], "PAN lower": ["PAN", () => pan().toLowerCase()], "PAN spaced": ["PAN", () => { const p = pan(); return `${p.slice(0, 5)} ${p.slice(5, 9)} ${p.slice(9)}`; }],
  Mobile: ["Mobile", (i) => mobs[i % 5](`${6 + rnd(4)}${D(9)}`)],
  Aadhaar: ["Aadhaar", (i) => { const a = `${2 + rnd(8)}${D(11)}`; return i % 3 === 0 ? a : `${a.slice(0, 4)}${i % 3 === 1 ? " " : "-"}${a.slice(4, 8)}${i % 3 === 1 ? " " : "-"}${a.slice(8)}`; }],
  "Account 9-14": ["Account no", () => `${1 + rnd(9)}${D(8 + rnd(6))}`],
  Card: ["Card", () => `4${D(3)} ${D(4)} ${D(4)} ${D(4)}`],
  Email: ["Email", (i) => `${first[i % 10].toLowerCase()}.${L(3).toLowerCase()}@example.com`],
  "UPI ID": ["UPI ID", (i) => (i % 2 ? `${first[i % 10].toLowerCase()}${D(2)}@okhdfcbank` : `${6 + rnd(4)}${D(9)}@ybl`)],
  Passport: ["Passport", () => `${L()}${1 + rnd(9)}${D(6)}`], "Voter ID": ["Voter ID", () => `${L(3)}${D(7)}`],
  GSTIN: ["GSTIN", () => `${10 + rnd(27)}${pan()}${1 + rnd(9)}Z${L()}`], IFSC: ["IFSC", () => `${L(4)}0${D(6)}`],
  "Account 8": ["Account no", () => `${1 + rnd(9)}${D(7)}`],
  "Date of birth": ["Date of birth", () => `${String(1 + rnd(28)).padStart(2, "0")}/${String(1 + rnd(12)).padStart(2, "0")}/${1960 + rnd(45)}`],
  "(model only) Name": ["Name", (i) => `${first[i % 10]} ${lastN[(i * 3 + rnd(10)) % 10]}`],
  "(model only) Address": ["Address", (i) => `${1 + rnd(99)} ${["Lake View", "Mount", "Gandhi", "Park"][i % 4]} Road, ${["Chennai", "Pune", "Kochi"][i % 3]}`],
};
const flat = (t: string) => t.replace(/\[[A-Z][A-Z_0-9]*_\d+\]/g, "|").replace(/[^A-Za-z0-9@|]/g, "").toLowerCase();
function seen(line: string, v: string): "full" | "part" | "" {
  const o = flat(line), x = flat(v); if (o.includes(x)) return "full";
  const need = Math.max(4, Math.ceil(x.length / 2));
  for (let i = 0; i + need <= x.length; i++) if (o.includes(x.slice(i, i + need))) return "part";
  return "";
}
const date = (i: number) => `2026-10-${String((i % 28) + 1).padStart(2, "0")}`;
const m = await createMasker({}); const N = 20;
let restoreBad = 0, leaksLeft = 0, missed = 0;
for (const [kind, [label, make]] of Object.entries(gen)) {
  const line: string[] = [];
  const files: Record<string, (v: string, i: number) => string> = {
    "own heading": (v, i) => `Date: ${date(i)}\n${label}: ${v}\nAmount: ${100 + i * 7}`,
    "Reference": (v, i) => `Date: ${date(i)}\nReference: ${v}\nAmount: ${100 + i * 7}`,
    "Details": (v, i) => `Date: ${date(i)}\nDetails: ${v}\nAmount: ${100 + i * 7}`,
    "pdf row": (v, i) => `${date(i)} NEFT ${v} ${500 + i * 13}.00`,
    "Amount": (v, i) => `Date: ${date(i)}\nAmount: ${v}`,
  };
  for (const [ctx, f] of Object.entries(files)) {
    m.reset();
    const vals = Array.from({ length: N }, (_, i) => make(i));
    const rows = vals.map(f); const sep = ctx === "pdf row" ? "\n" : "\n\n";
    const text = (ctx === "pdf row" ? "Sample Bank Ltd\nDate Narration Amount\n" : "Columns: Date | Value | Amount\n\n") + rows.join(sep);
    const out = (await maskFile(m, { name: "f.csv", text })).maskedText ;
    if (m.restore(out).text !== text) restoreBad++;
    leaksLeft += findLeaks(out).length;
    const before = text.split("\n"), after = out.split("\n");
    const r = vals.map((v) => { const i = before.findIndex((l) => l.includes(v)); return seen(after[i] ?? "", v); });
    const full = r.filter((x) => x === "full").length, part = r.filter((x) => x === "part").length;
    if (full || part) line.push(`${ctx}: full ${full} part ${part}`);
  }
  let qf = 0, qp = 0;
  for (let i = 0; i < N; i++) {
    const v = make(i); m.reset();
    const text = i % 2 ? `What is the status of reference ${v}? I paid 500.` : `Please check ${v} for me`;
    const out = (await m.mask(text)).masked; if (m.restore(out).text !== text) restoreBad++;
    leaksLeft += findLeaks(out).length;
    const s = seen(out, v); if (s === "full") qf++; else if (s === "part") qp++;
  }
  if (qf || qp) line.push(`typed: full ${qf} part ${qp}`);
  if (line.length && !kind.startsWith("(model only)")) missed++;
  console.log(`${kind}: ${line.length ? line.join(" | ") : "all hidden"} (5 files x ${N}, typed x ${N})`);
}
console.log("restore problems", restoreBad, "| leak check hits left", leaksLeft);
// Names and addresses have no format to check, so they are reported but do not fail the run.
process.exit(missed || restoreBad || leaksLeft ? 1 : 0);
