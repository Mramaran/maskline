// @vitest-environment node
import { describe, expect, test, vi } from "vitest";
import { docx, pdfWithoutText, pdfWithText, xlsx } from "../../test/fixtures/documents";
import { extractFile, MAX_FILE_BYTES, PasswordNeeded } from "./extract";
import { FileRefused } from "./tables";

const f = (name: string, bytes: Uint8Array) => new File([bytes as BlobPart], name);
const enc = (s: string) => new TextEncoder().encode(s);

/** Awaits a refusal and checks its message ends "Nothing was sent." and holds no value from the file. */
async function refused(p: Promise<unknown>): Promise<string> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(FileRefused);
  const msg = (err as Error).message;
  expect(msg).toMatch(/Nothing was sent\.$/);
  expect(msg).not.toMatch(/Ravi|Priya|hello|name \d/);
  return msg;
}

describe("pdf", () => {
  test("pages are joined with markers", async () => {
    const r = await extractFile(f("s.pdf", await pdfWithText(["Ravi Kumar 500", "second page"])));
    expect(r.type).toBe("pdf");
    expect(r.text).toBe("--- page 1 ---\nRavi Kumar 500\n\n--- page 2 ---\nsecond page");
    expect(r.detail).toBe("2 pages");
    expect(r.warnings).toEqual([]);
  });

  test("a PDF with no text on any page is refused as a scan", async () => {
    expect(await refused(extractFile(f("scan.pdf", await pdfWithoutText())))).toMatch(/scan/);
  });

  test("an empty page among others is left out and warned about", async () => {
    const r = await extractFile(f("m.pdf", await pdfWithText(["a", ""])));
    expect(r.text).toBe("--- page 1 ---\na");
    expect(r.warnings).toEqual(["1 of 2 pages has no text and was left out"]);
  });

  test("a locked PDF asks for its password, and says when the password was wrong", async () => {
    const locked = (code: number) => () => Promise.reject(Object.assign(new Error("locked"), { name: "PasswordException", code }));
    const bytes = await pdfWithText(["x"]);
    const first = await extractFile(f("l.pdf", bytes), {}, { loadPdf: locked(1) }).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(PasswordNeeded);
    expect((first as PasswordNeeded).wrong).toBe(false);
    const again = await extractFile(f("l.pdf", bytes), { password: "pw" }, { loadPdf: locked(2) }).catch((e: unknown) => e);
    expect(again).toBeInstanceOf(PasswordNeeded);
    expect((again as PasswordNeeded).wrong).toBe(true);
  });

  test("the password is handed to the PDF reader", async () => {
    const loadPdf = vi.fn(async () => ["page text"]);
    const r = await extractFile(f("l.pdf", await pdfWithText(["x"])), { password: "pw" }, { loadPdf });
    expect(loadPdf).toHaveBeenCalledWith(expect.any(Uint8Array), "pw");
    expect(r.text).toBe("--- page 1 ---\npage text");
  });
});

test("content that does not match the extension is refused", async () => {
  await refused(extractFile(f("x.pdf", enc("hello"))));
  await refused(extractFile(f("x.docx", enc("hello"))));
  await refused(extractFile(f("x.xlsx", enc("hello"))));
});

test("docx paragraphs", async () => {
  const r = await extractFile(f("l.docx", await docx(["Dear Priya", "Regards"])));
  expect(r.text).toBe("Dear Priya\n\nRegards");
  expect(r.type).toBe("docx");
  await refused(extractFile(f("empty.docx", await docx([]))));
});

test("xlsx: sheet markers, labelled rows, formula result, date; empty sheets skipped", async () => {
  const x = await extractFile(
    f("b.xlsx", await xlsx({ Oct: [["Date", "Amount"], [new Date(Date.UTC(2026, 9, 1)), { formula: "1+1", result: 2 }]], Empty: [] })),
  );
  expect(x.text).toBe("--- sheet 1: Oct ---\nColumns: Date | Amount\n\nDate: 2026-10-01\nAmount: 2");
  expect(x.detail).toBe("1 sheet, 1 row");
  await refused(extractFile(f("e.xlsx", await xlsx({ Empty: [] }))));
});

test("csv with semicolons, and plain text", async () => {
  expect((await extractFile(f("c.csv", enc("a;b\n1;2")))).text).toBe("Columns: a | b\n\na: 1\nb: 2");
  expect((await extractFile(f("n.txt", enc("hello")))).text).toBe("hello");
  expect((await extractFile(f("n.md", enc("# hi  \r\n\r\n\r\n\r\nthere\n")))).text).toBe("# hi\n\nthere");
  await refused(extractFile(f("bad.csv", enc('a,"open'))));
});

test("refusals name what to do", async () => {
  expect(await refused(extractFile(f("p.png", new Uint8Array(4))))).toMatch(/image/);
  expect(await refused(extractFile(f("old.xls", new Uint8Array(4))))).toMatch(/save it as \.xlsx/);
  expect(await refused(extractFile(f("old.doc", new Uint8Array(4))))).toMatch(/save it as \.docx/);
  expect(await refused(extractFile(f("a.zip", new Uint8Array(4))))).toMatch(/\.pdf, \.docx, \.xlsx, \.csv, \.txt, \.md/);
  await refused(extractFile(f("e.txt", new Uint8Array(0))));
  await refused(extractFile(f("blank.txt", enc("  \n\n "))));
});

test("Review Focus 4: a file over 10 MB is refused from its size; its bytes are never read", async () => {
  const big = f("big.pdf", new Uint8Array(8));
  Object.defineProperty(big, "size", { value: MAX_FILE_BYTES + 1 });
  const read = vi.spyOn(big, "arrayBuffer");
  expect(await refused(extractFile(big))).toMatch(/10 MB/);
  expect(read).not.toHaveBeenCalled();
});

test("too much text is refused, never cut", async () => {
  expect(await refused(extractFile(f("long.txt", enc("x".repeat(50_001)))))).toMatch(/50,000 characters/);
  expect((await extractFile(f("ok.txt", enc("x".repeat(50_000))))).text).toHaveLength(50_000);
});

test("Review Focus 5: a huge sheet is refused without writing all of its text", async () => {
  const rows = [["A", "B"], ...Array.from({ length: 30_000 }, (_, i) => [`name ${i}`, String(i)])];
  const file = f("huge.xlsx", await xlsx({ S: rows }));
  const written: number[] = [];
  const msg = await refused(extractFile(file, {}, { onRowsWritten: (n) => written.push(n) }));
  expect(msg).toMatch(/50,000 characters/);
  // 30,000 rows make about 600,000 characters; reading stops in the batch that passes 50,000.
  expect(written.at(-1)!).toBeLessThan(5_000);
}, 30_000);

test("Final review: a UTF-16 CSV without a byte-order mark is refused, not sent with NULs between its characters", async () => {
  const s = "Name,Account\nRavi Kumar,123456789012";
  const le = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) le[i * 2] = s.charCodeAt(i);
  await refused(extractFile(f("u16.csv", le)));
  await refused(extractFile(f("u16.md", le)));
});
