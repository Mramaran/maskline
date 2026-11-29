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
  const leaks = findLeaks(text).map((l): Span => ({ start: l.start, end: l.end, label: LABELS[l.kind], source: "regex" }));
  const own = new Set<Span>(leaks);
  const out: Span[] = [];
  let holdsPrivate = false; // whether the last span in `out` holds a private value
  for (const s of [...spans, ...leaks].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = out.at(-1);
    if (!last || s.start >= last.end || !(holdsPrivate || own.has(s))) {
      out.push(s);
      holdsPrivate = own.has(s);
      continue;
    }
    const leak = holdsPrivate ? last : s;
    const other = holdsPrivate ? s : last;
    const start = last.start;
    const end = Math.max(last.end, s.end);
    let label = leak.label;
    // The library shortens some dates of birth, which would uncover the rest of a span that holds more than the date.
    if (label === "DATE_OF_BIRTH" && end - start > leak.end - leak.start) label = other.label === "DATE_OF_BIRTH" ? "ID_NUMBER" : other.label;
    out[out.length - 1] = { start, end, label, source: "regex" };
    holdsPrivate = true;
  }
  return out;
}
