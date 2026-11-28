import { expect, test } from "vitest";
import { cellText, decodeText, detectSeparator, FileRefused, headerRowIndex, parseCsv, renderTable } from "./tables";

test("finds the header row below bank preamble lines and writes rows labelled", () => {
  const rows = [["HDFC Bank"], ["Statement for Oct 2026"], ["Date", "Narration", "Amount"], ["2026-10-01", "UPI Ravi", "500"], ["", "", ""], ["2026-10-02", "ATM", ""]];
  expect(headerRowIndex(rows)).toBe(2);
  expect(renderTable(rows)).toBe(
    "HDFC Bank\nStatement for Oct 2026\n\nColumns: Date | Narration | Amount\n\n" + "Date: 2026-10-01\nNarration: UPI Ravi\nAmount: 500\n\nDate: 2026-10-02\nNarration: ATM",
  );
});

test("names columns when no row qualifies as a header", () => {
  expect(headerRowIndex([["x"], ["y"]])).toBe(-1);
  expect(renderTable([["x"], ["y"]])).toBe("Column A: x\n\nColumn A: y");
  const wide = [Array.from({ length: 28 }, (_, i) => (i === 27 ? "z" : ""))];
  expect(renderTable(wide)).toBe("Column AB: z");
  expect(renderTable([])).toBe("");
});

test("a line break inside a cell becomes a space", () => {
  expect(renderTable([["a", "b"], ["1", "line\nbreak"]])).toContain("b: line break");
});

test("parses RFC 4180 CSV", () => {
  expect(parseCsv('a,"b,1","c ""q"""\r\n1,"x\ny",3', ",")).toEqual([
    ["a", "b,1", 'c "q"'],
    ["1", "x\ny", "3"],
  ]);
  expect(() => parseCsv('a,"open', ",")).toThrow(FileRefused);
});

test("detects the separator", () => {
  expect(detectSeparator("a;b;c\n1;2;3")).toBe(";");
  expect(detectSeparator('"x,y"\tb\tc')).toBe("\t");
  expect(detectSeparator("single")).toBe(",");
  expect(detectSeparator("\n\na;b")).toBe(";");
});

test("decodes text", () => {
  expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("a");
  expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0x00]))).toBe("a");
  expect(decodeText(new Uint8Array([0xfe, 0xff, 0x00, 0x61]))).toBe("a");
  expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe("café");
});

test("turns spreadsheet cell values into text", () => {
  expect(cellText({ formula: "A1+1", result: 42 })).toBe("42");
  expect(cellText({ sharedFormula: "A1", result: "x" })).toBe("x");
  expect(cellText(new Date(Date.UTC(2026, 9, 1)))).toBe("2026-10-01");
  expect(cellText(new Date(Date.UTC(2026, 9, 1, 14, 5)))).toBe("2026-10-01 14:05");
  expect(cellText(123456789012)).toBe("123456789012");
  expect(cellText(1.5)).toBe("1.5");
  expect(cellText(true)).toBe("TRUE");
  expect(cellText({ error: "#REF!" })).toBe("");
  expect(cellText({ text: "site", hyperlink: "http://x" })).toBe("site");
  expect(cellText({ richText: [{ text: "a" }, { text: "b" }] })).toBe("ab");
  expect(cellText(null)).toBe("");
  expect(cellText(Number.NaN)).toBe("");
});
