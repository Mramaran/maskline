/** A file the page will not send. The message is shown to the user as is and never holds a value from the file. */
export class FileRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileRefused";
  }
}

/** UTF-16 when a UTF-16 byte-order mark is present; else UTF-8 (mark dropped); else Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const SEPARATORS = [",", ";", "\t"] as const;

/** Of comma, semicolon and tab, the one found most often outside quotes in the first non-empty line; comma on a tie. */
export function detectSeparator(text: string): "," | ";" | "\t" {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  const counts = new Map<string, number>(SEPARATORS.map((s) => [s, 0]));
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
  }
  let best: "," | ";" | "\t" = ",";
  for (const s of SEPARATORS) if (counts.get(s)! > counts.get(best)!) best = s;
  return best;
}

/** RFC 4180: quoted fields may hold separators, doubled quotes and line breaks. An unclosed quote is refused. */
export function parseCsv(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === "") quoted = true;
    else if (ch === separator) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else field += ch;
    i++;
  }
  if (quoted) throw new FileRefused("This CSV file has a quote that is never closed, so it cannot be read reliably. Fix it or save it again from the spreadsheet. Nothing was sent.");
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const clean = (cell: string | undefined) => (cell ?? "").replace(/\s*[\r\n]+\s*/g, " ").trim();
const filled = (row: string[]) => row.reduce((n, c) => n + (clean(c) !== "" ? 1 : 0), 0);

/** The first row with at least 2 non-empty cells and at least half as many as the widest row; -1 if none. */
export function headerRowIndex(rows: string[][]): number {
  const widest = rows.reduce((m, r) => Math.max(m, filled(r)), 0);
  return rows.findIndex((r) => {
    const n = filled(r);
    return n >= 2 && n >= widest / 2;
  });
}

/** `A`, `B`, … `Z`, `AA`, … for a zero-based column index. */
export function columnLetter(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** The pieces of a labelled table, so a long sheet can be written row by row and stopped early. */
export function tableParts(rows: string[][]): { head: string; names: string[]; dataStart: number } {
  const header = headerRowIndex(rows);
  if (header < 0) return { head: "", names: [], dataStart: 0 };
  const preamble = rows
    .slice(0, header)
    .map((r) => r.map(clean).filter((c) => c !== "").join(" | "))
    .filter((l) => l !== "");
  const names = rows[header].map((c, i) => clean(c) || `Column ${columnLetter(i)}`);
  const head = [...preamble.map((l, i) => (i === preamble.length - 1 ? l + "\n" : l)), `Columns: ${names.join(" | ")}`].join("\n");
  return { head, names, dataStart: header + 1 };
}

/** One data row as `Header: value` lines, one per non-empty cell; "" for an empty row. */
export function renderRow(row: string[], names: string[]): string {
  const lines: string[] = [];
  row.forEach((c, i) => {
    const v = clean(c);
    if (v !== "") lines.push(`${names[i] ?? `Column ${columnLetter(i)}`}: ${v}`);
  });
  return lines.join("\n");
}

/** A table written "labelled": preamble lines, a `Columns:` line, then one block of `Header: value` lines per row. */
export function renderTable(rows: string[][]): string {
  const { head, names, dataStart } = tableParts(rows);
  const blocks = rows
    .slice(dataStart)
    .map((r) => renderRow(r, names))
    .filter((b) => b !== "");
  return [head, ...blocks].filter((b) => b !== "").join("\n\n");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A spreadsheet cell's shown value as text: formula results, never formulas; dates as YYYY-MM-DD; errors as "". */
export function cellText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return Number.isInteger(value) ? value.toFixed(0) : String(value);
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const day = `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
    const timed = value.getUTCHours() || value.getUTCMinutes() || value.getUTCSeconds();
    return timed ? `${day} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}` : day;
  }
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("error" in v) return "";
    if (Array.isArray(v.richText)) return v.richText.map((r) => (r && typeof r === "object" ? cellText((r as { text?: unknown }).text) : "")).join("");
    if ("formula" in v || "sharedFormula" in v) return cellText(v.result);
    if ("text" in v) return cellText(v.text);
  }
  return "";
}
