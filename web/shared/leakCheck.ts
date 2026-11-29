// Private values with a recognisable format. The masker hides these before anything else, whatever the model found
// (src/lib/privateSpans.ts). The page and the server then look for them again before anything goes to the AI.
// Hiding private data matters more than keeping ordinary text readable: if a format is unclear, it counts as private.
// Names, addresses and other values without a format depend on the model.
import { plainCopy } from "./plainCopy.js";

/** In order of priority: values that overlap are reported as one, with the first kind in this list. */
const KINDS = ["email", "upi", "card", "pan", "phone", "ifsc", "id", "dob", "grouped", "digits"] as const;
export type Leak = { kind: (typeof KINDS)[number]; start: number; end: number };

const PLACEHOLDER = /\[[A-Z][A-Z_0-9]*_\d+\]/g;

// Every pattern reads the plain copy, where each kind of space is " " and each kind of dash is "-". None crosses a line.
const GAP = "[ -]{1,5}";
const NOT_IN_WORD = "(?<![A-Za-z0-9])";
const WORD_ENDS = "(?![A-Za-z0-9])";
/** Not inside a longer number, and not the decimals of one. A comma may be a separator (350,98450 12345), so it does not count. */
const NUMBER_STARTS = "(?<!\\d)(?<!\\d\\.)";
/** Not the start of a number with one or two decimals, such as 1216.00. */
const NOT_AMOUNT = "(?!\\d|\\.\\d{1,2}(?!\\d))";

const CARDS = new RegExp(`(?<!\\d)\\d(?:[ -]{0,3}\\d){12,18}${NOT_AMOUNT}`, "g");
/** 15- and 14-digit cards. Cards in groups of four are in GROUPED. */
const CARD_GROUPS = new RegExp(`${NUMBER_STARTS}\\d{4}${GAP}\\d{6}${GAP}\\d{4,5}(?!\\d)`, "g");

const TOKEN = /[A-Za-z0-9]{10,}/g;
/** A PAN or a TAN, also inside a longer run such as a GSTIN; the whole run is private. */
const PAN_OR_TAN = /[A-Za-z]{5}\d{4}[A-Za-z]|[A-Za-z]{4}\d{5}[A-Za-z]/;
const SPACED_PAN = new RegExp(`${NOT_IN_WORD}[A-Za-z]{5}[ /_-]{0,5}\\d{4}[ /_-]{0,5}[A-Za-z]${WORD_ENDS}`, "g");
/** In a real PAN the fourth letter is the holder's type. Only checked in lower case, where "spent 2500 k" has the same shape. */
const PAN_TYPE = /^[a-z]{3}[abcfghjlpte]/i;

/** The ways ten digits are grouped in an Indian mobile number. Others are found by SPLIT. */
const GROUPS = [[10], [5, 5], [3, 3, 4], [3, 4, 3], [4, 3, 3], [4, 6], [6, 4], [2, 4, 4], [3, 7], [2, 8], [5, 3, 2], [5, 2, 3], [2, 2, 2, 2, 2]];
const DOTTED = [[5, 5], [3, 3, 4], [4, 3, 3]];
const groups = (sizes: number[][], gap: string) => sizes.map((g) => g.map((n) => `\\d{${n}}`).join(gap));
const MOBILE = [...groups(GROUPS, GAP), ...groups(DOTTED, "\\.")].join("|");
const PHONES = [
  new RegExp(`${NUMBER_STARTS}(?:\\(?(?:\\+|00)?91\\)?[ -]{0,3})?(?:\\(?0\\)?[ -]{0,3})?(?=[6-9])(?:${MOBILE})(?!\\d)`, "g"),
  new RegExp(`${NUMBER_STARTS}\\(?0\\d{2,4}\\)?${GAP}\\d{3,4}[ -]?\\d{4}(?!\\d)`, "g"),
  new RegExp(`(?<!\\d)\\+\\d(?:[ ()-]{0,5}\\d){7,14}${NOT_AMOUNT}`, "g"),
  // Eight digits in two groups could be two years, so this one needs a word for a phone before it.
  new RegExp(`(?<=${NOT_IN_WORD}(?:telephone|landline|contact|phone|call|tel|ph)[ .:#-]{1,5})\\d{4}[ -]{1,3}\\d{4}(?!\\d)`, "gi"),
];

const IFSC = new RegExp(`${NOT_IN_WORD}[A-Za-z]{4}0[A-Za-z0-9]{6}${WORD_ENDS}`, "g");
const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const IDS = [
  // Voter ID (three letters, seven digits) and passport (one letter, seven digits).
  new RegExp(`${NOT_IN_WORD}(?:[A-Za-z]{3}|[A-Za-z])\\d{7}${WORD_ENDS}`, "g"),
  new RegExp(`${NOT_IN_WORD}[A-Z]${GAP}\\d{7}${NOT_AMOUNT}${WORD_ENDS}`, "g"),
  // Vehicle numbers. "ON 07 OCT 2026" has the same shape and is a date.
  new RegExp(`${NOT_IN_WORD}[A-Z]{2}[ -]?\\d{1,2}[ -]?(?!(?:${MONTHS.toUpperCase()})[ -]?\\d)[A-Z]{1,3}[ -]?\\d{4}${WORD_ENDS}`, "g"),
  new RegExp(`${NOT_IN_WORD}[a-z]{2}\\d{1,2}[a-z]{1,3}\\d{4}${WORD_ENDS}`, "gi"),
];

/** A full date from 1900 to 2015 may be a date of birth. Later dates are left to the model: most are transaction dates. */
const YEAR = "(?:19\\d\\d|200\\d|201[0-5])";
const DAY_OR_MONTH = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH_NAME = `(?:${MONTHS})[a-z]{0,6}\\.?`;
/** The same separator twice: "1950.10 12.50" is two amounts. */
const DATE_GAP = "( {0,3}[./-] {0,3}| {1,3})";
const BIRTH_DATES = [
  `${DAY_OR_MONTH}${DATE_GAP}${DAY_OR_MONTH}\\1${YEAR}`,
  `${YEAR}${DATE_GAP}${DAY_OR_MONTH}\\1${DAY_OR_MONTH}`,
  `${DAY_OR_MONTH}(?:st|nd|rd|th)?[ ./,-]{0,5}${MONTH_NAME}[ ./,-]{0,5}${YEAR}`,
  `${NOT_IN_WORD}${MONTH_NAME}[ ./,-]{0,5}${DAY_OR_MONTH}(?:st|nd|rd|th)?[ ./,-]{1,5}${YEAR}`,
].map((p) => new RegExp(`(?<!\\d)${p}(?!\\d)`, "gi"));

/** Aadhaar, account and card numbers in groups of four. A card counts even if its check digit is wrong. */
const GROUPED = new RegExp(`${NUMBER_STARTS}\\d{4}(?:${GAP}\\d{4}){2,9}(?!\\d)`, "g");
/** Dates and amounts with two decimals, left out before SPLIT looks for numbers in pieces. */
const DATE_OR_AMOUNT = new RegExp(
  [
    "(?<!\\d)\\d{1,2}([./-])\\d{1,2}\\1\\d{4}(?!\\d)",
    "(?<!\\d)\\d{4}([./-])\\d{1,2}\\2\\d{1,2}(?!\\d)",
    `(?<!\\d)\\d{1,2}[ -]?${MONTH_NAME},?[ -]?\\d{4}(?!\\d)`,
    "(?<!\\d)\\d[\\d,]{0,15}\\.\\d{2}(?!\\d)",
  ].join("|"),
  "gi",
);
/** Any other number in pieces, such as 50100 123456: at least nine digits in all, with at least one piece of four. */
const SPLIT = /(?<!\d)\d{2,8}(?:[ _/|-]{1,8}\d{2,8}){1,5}(?!\d)/g;
/** Nine or more digits written with commas, the western or the Indian way. An amount this large is not told apart. */
const COMMAS = /(?<!\d)(?:\d{1,3}(?:,\d{3}){2,8}|\d{1,2}(?:,\d{2}){1,8},\d{3})(?!\d)/g;
/**
 * Any long number, and 7 or 8 digits without commas or decimals: it may be an account number. A single ".0" does not
 * count as decimals, because some CSV exports add it to whole numbers.
 */
const DIGITS = [/\d{9,}/g, new RegExp(`${NUMBER_STARTS}\\d{7,8}(?!\\d|\\.(?!0(?!\\d))\\d{1,2}(?!\\d))`, "g")];

/** An address is read outwards from its @, up to the lengths e-mail allows, so long text stays fast. */
const MAX_ADDRESS = 254;
const ADDRESS_CHAR = /[^\s@[\]]/;

function addresses(plain: string): Leak[] {
  const out: Leak[] = [];
  for (let at = plain.indexOf("@"); at >= 0; at = plain.indexOf("@", at + 1)) {
    let start = at;
    while (start > 0 && at - start < MAX_ADDRESS && ADDRESS_CHAR.test(plain[start - 1])) start--;
    let stop = at + 1;
    while (stop < plain.length && stop - at <= MAX_ADDRESS && ADDRESS_CHAR.test(plain[stop])) stop++;
    if (start === at) continue;
    const after = plain.slice(at + 1, stop);
    const domain = /^.+\.[A-Za-z]{2,}/.exec(after);
    if (domain) {
      out.push({ kind: "email", start, end: at + 1 + domain[0].length });
      continue;
    }
    // A UPI ID has no dot after the @. What a placeholder hides is already masked.
    const bank = /^[A-Za-z][A-Za-z0-9]+/.exec(after);
    start += plain.slice(start, at).lastIndexOf("#") + 1;
    if (bank && start < at) out.push({ kind: "upi", start, end: at + 1 + bank[0].length });
  }
  return out;
}

const digitsIn = (value: string) => value.replace(/\D/g, "");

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

function isSpacedPan(value: string, after: string): boolean {
  if (value === value.toUpperCase()) return true;
  // "costs 1200 a month": a lone "a" or "i" before another word is a word itself.
  return PAN_TYPE.test(value) && !(/ [ai]$/.test(value) && /^ [a-z]/.test(after));
}

/** Pattern-shaped personal data in the text, in order and never overlapping. Placeholders are never reported. */
export function findLeaks(text: string): Leak[] {
  // Keep offsets: overwrite placeholders with a character no rule matches.
  const copy = plainCopy(text.replace(PLACEHOLDER, (p) => "#".repeat(p.length)));
  const plain = copy.text;
  const found: Leak[] = addresses(plain);
  const add = (kind: Leak["kind"], patterns: RegExp[], accept: (value: string, after: string) => boolean = () => true, source = plain) => {
    for (const pattern of patterns) {
      for (const m of source.matchAll(pattern)) {
        const end = m.index + m[0].length;
        if (accept(m[0], source.slice(end, end + 2))) found.push({ kind, start: m.index, end });
      }
    }
  };
  add("card", [CARDS], (v) => luhn(digitsIn(v)));
  add("card", [CARD_GROUPS]);
  add("pan", [TOKEN], (v) => PAN_OR_TAN.test(v));
  add("pan", [SPACED_PAN], isSpacedPan);
  add("phone", PHONES);
  add("ifsc", [IFSC]);
  add("id", IDS);
  add("dob", BIRTH_DATES);
  add("grouped", [GROUPED]);
  const inPieces = plain.replace(DATE_OR_AMOUNT, (v) => "#".repeat(v.length));
  add("grouped", [SPLIT], (v) => digitsIn(v).length >= 9 && /\d{4}/.test(v), inPieces);
  add("digits", [COMMAS], (v) => digitsIn(v).length >= 9);
  add("digits", DIGITS);

  // Overlapping values become one, so no part of either is left out.
  const merged: Leak[] = [];
  for (const l of found.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (!last || l.start >= last.end) {
      merged.push({ ...l });
      continue;
    }
    last.end = Math.max(last.end, l.end);
    if (KINDS.indexOf(l.kind) < KINDS.indexOf(last.kind)) last.kind = l.kind;
  }
  return merged.map((l) => ({ kind: l.kind, start: copy.start(l.start), end: copy.end(l.end) }));
}
