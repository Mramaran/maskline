export type Leak = { kind: "email" | "card" | "digits"; start: number; end: number };

const PLACEHOLDER = /\[[A-Z][A-Z_0-9]*_\d+\]/g;
const EMAIL = /[^\s@[\]]+@[^\s@[\]]+\.[A-Za-z]{2,}/g;
const CARD = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g;
const DIGITS = /\d{9,}/g;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Pattern-shaped personal data left in masked text. Placeholders are never reported. */
export function findLeaks(text: string): Leak[] {
  // Keep offsets: overwrite placeholders with a character no rule matches.
  const plain = text.replace(PLACEHOLDER, (p) => "#".repeat(p.length));
  const candidates: Leak[] = [];
  for (const m of plain.matchAll(EMAIL)) candidates.push({ kind: "email", start: m.index, end: m.index + m[0].length });
  for (const m of plain.matchAll(CARD)) {
    if (luhn(m[0].replace(/[ -]/g, ""))) candidates.push({ kind: "card", start: m.index, end: m.index + m[0].length });
  }
  for (const m of plain.matchAll(DIGITS)) candidates.push({ kind: "digits", start: m.index, end: m.index + m[0].length });

  // Candidates are in priority order (email, card, digits); a later one never overlaps an earlier one.
  const kept: Leak[] = [];
  for (const c of candidates) {
    if (!kept.some((k) => c.start < k.end && k.start < c.end)) kept.push(c);
  }
  return kept.sort((a, b) => a.start - b.start);
}
