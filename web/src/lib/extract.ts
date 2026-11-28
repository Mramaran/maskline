import { cellText, decodeText, detectSeparator, FileRefused, parseCsv, renderRow, tableParts } from "./tables";

export const FILE_ACCEPT = ".pdf,.docx,.xlsx,.csv,.txt,.md";
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILE_CHARS = 50_000;

export type FileType = "pdf" | "docx" | "xlsx" | "csv" | "txt" | "md";
export type Extracted = { type: FileType; text: string; detail: string; warnings: string[] };

/** The PDF is locked. `wrong` is true when a password was given and rejected. */
export class PasswordNeeded extends Error {
  constructor(readonly wrong: boolean) {
    super(wrong ? "That password did not open this PDF." : "This PDF is locked with a password.");
    this.name = "PasswordNeeded";
  }
}

const SENT = "Nothing was sent.";
const TYPES: readonly FileType[] = ["pdf", "docx", "xlsx", "csv", "txt", "md"];
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "bmp", "tif", "tiff", "svg"]);
const OLD_OFFICE: Record<string, string> = { doc: ".docx", xls: ".xlsx", ppt: ".pdf", pptx: ".pdf", rtf: ".docx", odt: ".docx", ods: ".xlsx" };
const ROW_BATCH = 500;

const refuse = (text: string): never => {
  throw new FileRefused(`${text} ${SENT}`);
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const tooLong = (maxChars: number) =>
  refuse(`This file has more than ${maxChars.toLocaleString("en-US")} characters of text, which is more than one question can carry. Split it or attach a shorter part.`);

/** `\r\n` to `\n`, trailing spaces removed, runs of blank lines collapsed, trimmed. */
const tidy = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t ]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Reads a PDF's pages as text. The password, if any, is used here only and not kept. */
export async function loadPdfDefault(bytes: Uint8Array, password?: string): Promise<string[]> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes, password === undefined ? {} : { password });
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    return text;
  } finally {
    // Frees pdf.js memory for this document.
    await pdf.loadingTask.destroy();
  }
}

type Deps = {
  loadPdf?: typeof loadPdfDefault;
  /** Test hook: called with the number of table rows written so far, after each batch. */
  onRowsWritten?: (rows: number) => void;
};

/** Writes tables labelled, batch by batch, and refuses as soon as the text passes `maxChars`. */
class TableWriter {
  parts: string[] = [];
  length = 0;
  rows = 0;
  constructor(
    private maxChars: number,
    private onRowsWritten?: (rows: number) => void,
  ) {}

  private push(block: string) {
    this.parts.push(block);
    this.length += block.length + 2;
  }

  /** Adds one table; returns the number of data rows written. */
  table(rows: string[][], marker?: string): number {
    const { head, names, dataStart } = tableParts(rows);
    if (marker) this.push(head ? `${marker}\n${head}` : marker);
    else if (head) this.push(head);
    let written = 0;
    for (let start = dataStart; start < rows.length; start += ROW_BATCH) {
      for (const row of rows.slice(start, start + ROW_BATCH)) {
        const block = renderRow(row, names);
        if (block === "") continue;
        if (marker && !head && written === 0) {
          // No header row: the first row sits directly under the sheet marker.
          this.parts[this.parts.length - 1] += `\n${block}`;
          this.length += block.length + 1;
        } else this.push(block);
        written++;
      }
      this.rows += Math.min(ROW_BATCH, rows.length - start);
      this.onRowsWritten?.(this.rows);
      if (this.length > this.maxChars) tooLong(this.maxChars);
    }
    return written;
  }

  text = () => this.parts.join("\n\n");
}

const hasContent = (rows: string[][]) => rows.some((r) => r.some((c) => c.trim() !== ""));

async function readPdf(bytes: Uint8Array, password: string | undefined, loadPdf: typeof loadPdfDefault) {
  let pages: string[];
  try {
    pages = await loadPdf(bytes, password);
  } catch (e) {
    const err = e as { name?: string; code?: number };
    if (err?.name === "PasswordException") throw new PasswordNeeded(err.code === 2);
    return refuse("This PDF could not be read. It may be damaged. Try saving it again as PDF.");
  }
  const kept: string[] = [];
  pages.forEach((page, i) => {
    const text = tidy(page);
    if (text) kept.push(`--- page ${i + 1} ---\n${text}`);
  });
  if (kept.length === 0) refuse("This PDF has no text layer; it looks like a scan or a photo. Only PDFs with selectable text can be read. If you can, download the statement again as a PDF with text, or as .csv or .xlsx.");
  const empty = pages.length - kept.length;
  const warnings = empty > 0 ? [`${empty} of ${pages.length} pages ${empty === 1 ? "has" : "have"} no text and ${empty === 1 ? "was" : "were"} left out`] : [];
  return { text: kept.join("\n\n"), detail: plural(pages.length, "page"), warnings };
}

async function readDocx(bytes: Uint8Array) {
  const mod = await import("mammoth");
  const mammoth = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  let value: string;
  try {
    // The browser build reads `arrayBuffer`, the Node build `buffer`.
    ({ value } = await mammoth.extractRawText({ arrayBuffer: buffer, buffer } as unknown as { arrayBuffer: ArrayBuffer }));
  } catch {
    return refuse("This Word file could not be read. It may be damaged or not really a .docx. Try saving it again as .docx.");
  }
  const text = tidy(value);
  if (!text) refuse("This Word file has no text.");
  return { text, detail: plural(text.split(/\s+/).length, "word"), warnings: [] };
}

async function readXlsx(bytes: Uint8Array, maxChars: number, deps: Deps) {
  const mod = await import("exceljs");
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    return refuse("This spreadsheet could not be read. It may be damaged or locked. Try saving it again as .xlsx.");
  }
  const writer = new TableWriter(maxChars, deps.onRowsWritten);
  let sheets = 0;
  let rowsTotal = 0;
  wb.worksheets.forEach((ws, i) => {
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      rows.push(Array.from((row.values as unknown[]).slice(1), (v) => cellText(v)));
    });
    if (!hasContent(rows)) return;
    sheets++;
    rowsTotal += writer.table(rows, `--- sheet ${i + 1}: ${ws.name} ---`);
  });
  if (sheets === 0) refuse("This spreadsheet has no values in any sheet.");
  return { text: writer.text(), detail: `${plural(sheets, "sheet")}, ${plural(rowsTotal, "row")}`, warnings: [] };
}

/** Text with NUL characters is not text: most often UTF-16 without a byte-order mark, which would hide every value. */
function decodeOrRefuse(bytes: Uint8Array, what: string): string {
  const text = decodeText(bytes);
  if (text.includes("\u0000")) refuse(`This file does not look like plain text. Save it again as ${what} in UTF-8, then attach that.`);
  return text;
}

function readCsv(bytes: Uint8Array, maxChars: number, deps: Deps) {
  const text = decodeOrRefuse(bytes, ".csv");
  const rows = parseCsv(text, detectSeparator(text));
  if (!hasContent(rows)) refuse("This CSV file has no values.");
  const writer = new TableWriter(maxChars, deps.onRowsWritten);
  const n = writer.table(rows);
  return { text: writer.text(), detail: plural(n, "row"), warnings: [] };
}

function readPlain(bytes: Uint8Array) {
  const text = decodeOrRefuse(bytes, ".txt");
  return { text, detail: "", warnings: [] };
}

/**
 * Reads a file's text in this browser. Throws `FileRefused` (with a message that holds no value from the file)
 * or `PasswordNeeded`. Nothing is sent anywhere.
 */
export async function extractFile(file: File, opts: { password?: string; maxBytes?: number; maxChars?: number } = {}, deps: Deps = {}): Promise<Extracted> {
  const maxBytes = opts.maxBytes ?? MAX_FILE_BYTES;
  const maxChars = opts.maxChars ?? MAX_FILE_CHARS;
  const dot = file.name.lastIndexOf(".");
  const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  if (IMAGES.has(ext)) refuse("An image cannot be attached: text in images is not read. Attach a PDF with selectable text, or the document itself (.docx, .xlsx, .csv).");
  if (ext in OLD_OFFICE) refuse(`This file type cannot be read here. Open it and save it as ${OLD_OFFICE[ext]}, then attach that.`);
  if (!(TYPES as readonly string[]).includes(ext)) refuse(`This file type cannot be attached. Attach one of: ${FILE_ACCEPT.split(",").join(", ")}.`);
  const type = ext as FileType;
  if (file.size > maxBytes) refuse(`This file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB. Attach a smaller file or part of it.`);
  if (file.size === 0) refuse("This file is empty.");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (type === "pdf" && !starts([0x25, 0x50, 0x44, 0x46, 0x2d])) refuse("This file is named .pdf but is not a PDF.");
  if ((type === "docx" || type === "xlsx") && !starts([0x50, 0x4b])) refuse(`This file is named .${type} but is not a ${type === "docx" ? "Word" : "Excel"} file. Save it again as .${type}.`);

  const read =
    type === "pdf"
      ? await readPdf(bytes, opts.password, deps.loadPdf ?? loadPdfDefault)
      : type === "docx"
        ? await readDocx(bytes)
        : type === "xlsx"
          ? await readXlsx(bytes, maxChars, deps)
          : type === "csv"
            ? readCsv(bytes, maxChars, deps)
            : readPlain(bytes);

  const text = tidy(read.text);
  if (!text) refuse("This file has no text.");
  if (text.length > maxChars) tooLong(maxChars);
  const detail = read.detail || plural(text.split("\n").length, "line");
  return { type, text, detail, warnings: read.warnings };
}
