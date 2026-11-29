import { findLeaks } from "../../shared/leakCheck";
import { expect, test, vi } from "vitest";
import type { Masker } from "./masker";
import { chunkText, maskFile, remaskFile } from "./maskFile";
import { FileRefused } from "./tables";

/**
 * A masker that replaces the names it knows. It "learns" `learn.name` on its `learn.call`-th call to `mask`,
 * as the model may first catch a name late in a long file. `remask` uses only what it already knows.
 */
function fakeMasker(opts: { names?: string[]; learn?: { call: number; name: string }; maskAlsoWorks?: boolean } = {}) {
  const known = [...(opts.names ?? [])];
  const manual = new Map<string, string>();
  let calls = 0;
  const apply = (text: string) => {
    let out = text;
    known.forEach((n, i) => (out = out.split(n).join(`[PERSON_${i + 1}]`)));
    for (const [v, tag] of manual) out = out.split(v).join(tag);
    return out;
  };
  const masker = {
    mask: vi.fn(async (text: string) => {
      calls++;
      if (opts.learn && opts.learn.call === calls) known.push(opts.learn.name);
      const masked = apply(text);
      return { masked, count: 0 };
    }),
    remask: vi.fn((text: string) => apply(text)),
    maskAlso: vi.fn((value: string) => {
      if (opts.maskAlsoWorks === false) return;
      if (!manual.has(value)) manual.set(value, `[CUSTOM_${manual.size + 1}]`);
    }),
    restore: (text: string) => ({ text, unrestored: [] }),
    modelSha256: "0".repeat(64),
    verified: true,
    reset: () => {},
  };
  return masker satisfies Masker;
}

test("chunkText splits at line breaks only and loses nothing", () => {
  expect(chunkText("a\nb\nc", 3).join("")).toBe("a\nb\nc");
  expect(chunkText("a\nb\nc", 3).every((c) => c.endsWith("\n") || c === "c")).toBe(true);
  expect(chunkText("x".repeat(5000), 2000)).toHaveLength(1);
  const long = Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n");
  const chunks = chunkText(long, 2000);
  expect(chunks.join("")).toBe(long);
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.every((c) => c.length <= 2000)).toBe(true);
});

const lines = (n: number, fill: (i: number) => string) => Array.from({ length: n }, (_, i) => fill(i)).join("\n");

test("one model pass per chunk, progress ends at 100", async () => {
  const m = fakeMasker({ names: ["Ravi"] });
  const text = lines(100, (i) => `Ravi row ${i} ${"y".repeat(50)}`);
  const progress: number[] = [];
  const r = await maskFile(m, { name: "s.pdf", text }, { onProgress: (p) => progress.push(p) });
  const chunks = chunkText(text);
  expect(m.mask).toHaveBeenCalledTimes(chunks.length + 1);
  expect(progress.at(-1)).toBe(100);
  expect(progress).toHaveLength(chunks.length);
  expect(r.maskedText).not.toContain("Ravi");
  expect(r.maskedText.split("\n")).toHaveLength(100);
});

test("a name first caught in chunk 3 is also masked in chunks 1 and 2", async () => {
  // call 1 masks the file name, calls 2.. the chunks: call 4 is chunk 3
  const m = fakeMasker({ learn: { call: 4, name: "Ravi" } });
  const text = lines(200, (i) => `Ravi paid ${i} ${"z".repeat(40)}`);
  expect(chunkText(text).length).toBeGreaterThanOrEqual(3);
  const r = await maskFile(m, { name: "s.pdf", text });
  expect(r.maskedText).not.toContain("Ravi");
});

test("leftover leaks are masked automatically in the text and the name", async () => {
  const m = fakeMasker();
  const r = await maskFile(m, { name: "statement_123456789012.pdf", text: "ref 123456789012 and a@b.io" });
  expect(findLeaks(r.maskedText)).toEqual([]);
  expect(findLeaks(r.maskedName)).toEqual([]);
  expect(r.maskedName).not.toContain("123456789012");
  expect(r.autoMasked).toBe(2);
  expect(m.maskAlso).toHaveBeenCalledWith("123456789012");
  expect(m.maskAlso).toHaveBeenCalledWith("a@b.io");
});

test("cancel stops before the next chunk", async () => {
  const m = fakeMasker();
  const text = lines(200, (i) => `row ${i} ${"z".repeat(40)}`);
  const ctl = new AbortController();
  const run = maskFile(m, { name: "s.pdf", text }, { signal: ctl.signal, onProgress: () => ctl.abort() });
  await expect(run).rejects.toMatchObject({ name: "AbortError" });
  // the file name, then chunk 1; no chunk after it
  expect(m.mask).toHaveBeenCalledTimes(2);
});

test("refused when leaks cannot be masked", async () => {
  const m = fakeMasker({ maskAlsoWorks: false });
  await expect(maskFile(m, { name: "s.txt", text: "ref 123456789012" })).rejects.toBeInstanceOf(FileRefused);
});

test("remaskFile applies a value masked by hand without running the model", async () => {
  const m = fakeMasker();
  const first = await maskFile(m, { name: "s.txt", text: "lives in Chennai" });
  m.mask.mockClear();
  m.maskAlso("Chennai");
  const again = remaskFile(m, first);
  expect(again.maskedText).not.toContain("Chennai");
  expect(m.mask).not.toHaveBeenCalled();
});

test("amounts are kept in the file's text, not in its name", async () => {
  const masker = fakeMasker();
  await maskFile(masker, { name: "s.csv", text: `${"a".repeat(1500)}\n${"b".repeat(1500)}\n` });
  const calls = vi.mocked(masker.mask).mock.calls as unknown[][];
  expect(calls[0]).toEqual(["s.csv"]);
  expect(calls).toHaveLength(3);
  expect(calls.slice(1).map((c) => c[1])).toEqual([{ keepAmounts: true }, { keepAmounts: true }]);
});
