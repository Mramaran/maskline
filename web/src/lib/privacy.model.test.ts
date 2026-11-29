// @vitest-environment node
import { expect, test } from "vitest";
import { findLeaks } from "../../shared/leakCheck";
import { createMasker } from "./masker";
import { maskFile } from "./maskFile";

// The real masking model on long lists, where it was seen missing PANs. All values are made up.
const TIMEOUT = 300_000;
let seed = 11;
const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const letter = () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[rnd(26)];
const digits = (n: number) => Array.from({ length: n }, () => rnd(10)).join("");
const pan = () => `${letter()}${letter()}${letter()}P${letter()}${digits(4)}${letter()}`;
const mobile = () => `${6 + rnd(4)}${digits(4)} ${digits(5)}`;
const list = (make: () => string) => Array.from({ length: 20 }, make);

test("PANs and mobiles in a long file are hidden under any heading, and restored", async () => {
  const masker = await createMasker({});
  for (const heading of ["Reference", "Details", "Code", "PAN", "Tax ID"]) {
    masker.reset();
    const pans = list(pan);
    const mobiles = list(mobile);
    const rows = pans.map((p, i) => `Date: 2026-10-${String(i + 1).padStart(2, "0")}\n${heading}: ${p}\nContact: ${mobiles[i]}\nAmount: ${100 + i * 7}`);
    const text = [`Columns: Date | ${heading} | Contact | Amount`, ...rows].join("\n\n");
    const { maskedText } = await maskFile(masker, { name: "f.csv", text });
    expect([...pans, ...mobiles].filter((v) => maskedText.includes(v)), heading).toEqual([]);
    expect(findLeaks(maskedText)).toEqual([]);
    expect(masker.restore(maskedText).text).toBe(text);
  }
}, TIMEOUT);

test("PANs and mobiles in typed questions are hidden", async () => {
  const masker = await createMasker({});
  for (const v of [...list(pan), ...list(mobile)]) {
    masker.reset();
    const text = `What is the status of reference ${v}? I paid 500 for it.`;
    const { masked } = await masker.mask(text);
    expect(masked).not.toContain(v);
    expect(findLeaks(masked)).toEqual([]);
    expect(masker.restore(masked).text).toBe(text);
  }
}, TIMEOUT);

test("short account numbers and dates of birth are hidden in files and questions", async () => {
  const masker = await createMasker({});
  const accounts = list(() => `${1 + rnd(9)}${digits(7)}`);
  const births = list(() => `${String(1 + rnd(28)).padStart(2, "0")}/${String(1 + rnd(12)).padStart(2, "0")}/${1960 + rnd(50)}`);
  for (const heading of ["Account no", "Reference", "Amount"]) {
    masker.reset();
    const text = accounts.map((a, i) => `${heading}: ${a}\nDetails: ${births[i]}`).join("\n\n");
    const { maskedText } = await maskFile(masker, { name: "f.csv", text });
    expect([...accounts, ...births].filter((v) => maskedText.includes(v)), heading).toEqual([]);
    expect(masker.restore(maskedText).text).toBe(text);
  }
  for (const v of [...accounts, ...births]) {
    masker.reset();
    expect((await masker.mask(`Please check ${v} for me`)).masked).not.toContain(v);
  }
}, TIMEOUT);

test("unusual ways of writing private values are hidden in files and questions, and restored", async () => {
  const odd = [
    "3730  472046  39505", "3747\u00a0517299\u00a000957", "16\u201306\u20131950", "15/Aug/1990", "09Mar2004", "50100 123456",
    "5010 0123 456", "7677 4959 69", "92654 | 25592", "50,12,34,567", "2345/6789/0124", "ABCPK/1234/F", "abcpk 1234 a",
    "PJLO53715I", "MH03LT5242", "HIRPP\u200b3272J", "62347\u200d5381726", "ABCPK\u00ad1234F", "\uff27\uff39\uff25\uff30\uff21\uff19\uff15\uff13\uff13\uff2f",
    "\u096f\u096e\u096a\u096b\u0966\u0967\u0968\u0969\u096a\u096b",
  ];
  const masker = await createMasker({});
  const files = {
    Details: (v: string, i: number) => `Date: 2026-10-${String(i + 1).padStart(2, "0")}\nDetails: ${v}\nAmount: ${100 + i * 7}`,
    row: (v: string, i: number) => `2026-10-${String(i + 1).padStart(2, "0")} POS ${v} STORE ${500 + i}.00`,
  };
  for (const [name, write] of Object.entries(files)) {
    masker.reset();
    const text = odd.map(write).join(name === "row" ? "\n" : "\n\n");
    const { maskedText } = await maskFile(masker, { name: "f.csv", text });
    expect(odd.filter((v) => maskedText.includes(v)), name).toEqual([]);
    expect(findLeaks(maskedText)).toEqual([]);
    expect(masker.restore(maskedText).text).toBe(text);
  }
  for (const v of odd) {
    masker.reset();
    const text = `Please check ${v} for me`;
    const { masked } = await masker.mask(text);
    expect(masked).not.toContain(v);
    expect(findLeaks(masked)).toEqual([]);
    expect(masker.restore(masked).text).toBe(text);
  }
}, TIMEOUT);

test("a private value wins over an amount", async () => {
  const text = "Amount: 98450 12345\n\nAmount: 12345678\n\nBalance: +91984501\n\n2026-10-07 PAN ABCPK1234F 1216.00";
  const { maskedText } = await maskFile(await createMasker({}), { name: "f.txt", text });
  for (const v of ["98450", "12345678", "ABCPK1234F"]) expect(maskedText).not.toContain(v);
}, TIMEOUT);
