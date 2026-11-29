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

test("a private value wins over an amount", async () => {
  const text = "Amount: 98450 12345\n\nAmount: 12345678\n\nBalance: +91984501\n\n2026-10-07 PAN ABCPK1234F 1216.00";
  const { maskedText } = await maskFile(await createMasker({}), { name: "f.txt", text });
  for (const v of ["98450", "12345678", "ABCPK1234F"]) expect(maskedText).not.toContain(v);
}, TIMEOUT);
