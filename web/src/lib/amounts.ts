import type { Span } from "@newmean-ai/pii";

// Amounts in an attached file that the AI may see, so it can do sums (docs/design-visible-amounts.md).
// This shows more to the AI, so the rules are narrow on purpose: if it is not clearly an amount, it stays masked.

type Range = { start: number; end: number };

const HEADING = /^(?:amount|debit|credit|balance|total|withdrawal|deposit)s?(?: ?\((?:inr|rs|usd|eur|gbp)\))?$/i;
/** Longer than any heading or amount above, so a long line is turned down before a pattern reads it. */
const MAX_HEADING = 30;
const MAX_MONEY = 24;

const WHOLE = /^[-+]?(?:(?:[₹$€£]|INR|Rs) ?)?[-+]?(\d{1,8}|\d{1,3}(?:,\d{2,3}){1,3})(\.\d{1,2})?$/i;
const MAX_WHOLE_DIGITS = 8;

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH = "(?:0?[1-9]|1[0-2])";
const DATED = new RegExp(`^(?:\\d{4}-${MONTH}-${DAY}|${DAY}/${MONTH}/\\d{4}|${DAY}-${MONTH}-\\d{4}|${DAY} (?:${MONTHS}) \\d{4})(?=\\s)`, "i");
/** An amount, and maybe the balance after it. */
const MAX_ROW_AMOUNTS = 2;

/** `decimals`: exactly this many; without it, up to two. */
function isMoney(value: string, decimals?: number): boolean {
  if (value.length > MAX_MONEY) return false;
  const m = WHOLE.exec(value);
  if (!m || m[1].replace(/,/g, "").length > MAX_WHOLE_DIGITS) return false;
  // "0042" is a PIN or an account number, not an amount. "0.50" is an amount.
  if (/^0[\d,]/.test(m[1])) return false;
  // A long plain number may be an account number: an amount this large needs commas or decimals.
  if (!m[2] && /^\d{7,}$/.test(m[1])) return false;
  return decimals === undefined || (m[2] ?? ".").length - 1 === decimals;
}

/** A `Heading: value` line whose whole value is money. */
function labelled(line: string): Range[] {
  const colon = line.indexOf(": ");
  if (colon < 0 || colon > MAX_HEADING || !HEADING.test(line.slice(0, colon))) return [];
  const value = line.slice(colon + 2).trim();
  if (!isMoney(value)) return [];
  const start = line.indexOf(value, colon + 2);
  return [{ start, end: start + value.length }];
}

/** True when `line[start, end)` is the end of a number written with spaces, such as "1 234.56": part of it would be a wrong amount. */
function endsSpacedNumber(line: string, start: number, end: number): boolean {
  return /^\d{3}\./.test(line.slice(start, end)) && /(?:^|\s)\d{1,3}\s+$/.test(line.slice(Math.max(0, start - 8), start));
}

/** The one or two amounts at the end of a line that starts with a date. */
function datedRow(line: string): Range[] {
  const date = DATED.exec(line);
  if (!date) return [];
  const out: Range[] = [];
  let end = line.trimEnd().length;
  while (out.length < MAX_ROW_AMOUNTS) {
    let start = end;
    while (start > date[0].length && end - start <= MAX_MONEY && !/\s/.test(line[start - 1])) start--;
    if (start <= date[0].length || !/\s/.test(line[start - 1]) || !isMoney(line.slice(start, end), 2)) break;
    if (endsSpacedNumber(line, start, end)) break;
    out.unshift({ start, end });
    end = start;
    while (end > 0 && /\s/.test(line[end - 1])) end--;
  }
  return out;
}

/** Where the amounts are, in order and never overlapping. */
export function amountRanges(text: string): Range[] {
  const out: Range[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const found = labelled(line);
    for (const r of found.length > 0 ? found : datedRow(line)) out.push({ start: at + r.start, end: at + r.end });
    at += line.length + 1;
  }
  return out;
}

/** `text[start, end)` without spaces at its ends; null if it has no letters or digits. */
function part(text: string, start: number, end: number): Range | null {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return /[\p{L}\p{N}]/u.test(text.slice(start, end)) ? { start, end } : null;
}

/**
 * Cuts amounts out of the values the model alone called FINANCIAL. Whatever else such a value covers, such as a
 * reference number joined to the amount, stays masked. Other labels and sources are never touched.
 */
export function keepAmounts<S extends Span>(text: string, spans: readonly S[]): S[] {
  const amounts = amountRanges(text);
  return spans.flatMap((s) => {
    if (s.source !== "model" || s.label !== "FINANCIAL") return [s];
    const inside = amounts.filter((a) => a.start < s.end && s.start < a.end);
    if (inside.length === 0) return [s];
    const edges = [s.start, ...inside.flatMap((a) => [a.start, a.end]), s.end];
    const parts: S[] = [];
    for (let i = 0; i < edges.length; i += 2) {
      const p = part(text, edges[i], edges[i + 1]);
      if (p) parts.push({ ...s, ...p });
    }
    return parts;
  });
}
