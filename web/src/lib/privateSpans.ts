import type { Label, Span } from "@newmean-ai/pii";
import { findLeaks, type Leak } from "../../shared/leakCheck";

const LABELS: Record<Leak["kind"], Label> = {
  email: "EMAIL",
  upi: "FINANCIAL",
  card: "FINANCIAL",
  pan: "ID_NUMBER",
  phone: "PHONE",
  ifsc: "FINANCIAL",
  id: "ID_NUMBER",
  dob: "DATE_OF_BIRTH",
  grouped: "ID_NUMBER",
  digits: "FINANCIAL",
};

/**
 * Adds every private value with a known format, whole, whatever the model found. A span that overlaps one becomes part
 * of it, so nothing that was covered is uncovered. Runs after `keepAmounts`, so a private value always wins over an amount.
 */
export function addPrivateSpans(text: string, spans: readonly Span[]): Span[] {
  let out = [...spans];
  for (const leak of findLeaks(text)) {
    let { start, end } = leak;
    for (;;) {
      const touching = out.filter((s) => s.start < end && start < s.end);
      if (touching.length === 0) break;
      out = out.filter((s) => !touching.includes(s));
      start = Math.min(start, ...touching.map((s) => s.start));
      end = Math.max(end, ...touching.map((s) => s.end));
    }
    out.push({ start, end, label: LABELS[leak.kind], source: "regex" });
  }
  return out.sort((a, b) => a.start - b.start);
}
