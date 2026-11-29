// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { findLeaks } from "../../shared/leakCheck";
import { createMasker } from "./masker";
import { maskFile } from "./maskFile";

// The real masking model, through every step the page uses for a file. All names and numbers are made up.
const TIMEOUT = 120_000;

test("whole-number amounts in a table stay visible", async () => {
  const rows = [120, 257, 394].map((a, i) => `Date: 2026-10-0${i + 1}\nNarration: UPI to Priya Raman ref 412300007919\nAmount: ${a}`);
  const text = ["Account: 501234567890", ...rows].join("\n\n");
  const { maskedText } = await maskFile(await createMasker({}), { name: "s.csv", text });
  expect(maskedText.split("\n").filter((l) => l.startsWith("Amount:"))).toEqual(["Amount: 120", "Amount: 257", "Amount: 394"]);
  for (const hidden of ["Priya Raman", "501234567890", "412300007919"]) expect(maskedText).not.toContain(hidden);
}, TIMEOUT);

test("references joined to amounts stay hidden, and every amount shows", async () => {
  // The made-up PDF statement, as extracted. Over a whole chunk the model joins some references to their amounts.
  const text = readFileSync("test/fixtures/statement-pdf.txt", "utf8");
  const masker = await createMasker({});
  const { maskedText } = await maskFile(masker, { name: "s.pdf", text });
  const lines = maskedText.split("\n");
  const rows = text.split("\n").map((l, i) => ({ l, i })).filter(({ l }) => /^2026-/.test(l));
  expect(rows).toHaveLength(40);
  expect(rows.map(({ i }) => lines[i].split(" ").at(-1))).toEqual(rows.map(({ l }) => l.split(" ").at(-1)));
  for (const ref of text.match(/\d{9,}/g)!) expect(maskedText).not.toContain(ref);
  for (const name of ["Suresh Pillai", "Ravi Kumar", "Priya Raman", "Asha Varadarajan"]) expect(maskedText).not.toContain(name);
  expect(findLeaks(maskedText)).toEqual([]);
  expect(masker.restore(maskedText).text).toBe(text);
}, TIMEOUT);

test("private numbers stay hidden, and nothing hidden before becomes visible", async () => {
  const secrets = ["501234567890", "4111 1111 1111 1111", "98450 12345", "412300063352"];
  const text = "Amount: 501234567890\n\nCard: 4111 1111 1111 1111\n\nPhone: +91 98450 12345\n\nRef: 412300063352";
  const before = (await (await createMasker({})).mask(text)).masked;
  const { maskedText } = await maskFile(await createMasker({}), { name: "s.txt", text });
  for (const s of secrets) if (!before.includes(s)) expect(maskedText).not.toContain(s);
  for (const s of ["501234567890", "4111 1111 1111 1111", "412300063352"]) expect(maskedText).not.toContain(s);
  expect(findLeaks(maskedText)).toEqual([]);
}, TIMEOUT);

test("an amount equal to a hidden value stays hidden, and is restored", async () => {
  const masker = await createMasker({});
  masker.maskAlso("1216.00");
  const { maskedText } = await maskFile(masker, { name: "s.csv", text: "Amount: 1216.00" });
  expect(maskedText).not.toContain("1216.00");
  expect(masker.restore(maskedText).text).toBe("Amount: 1216.00");
}, TIMEOUT);

test("a typed question is masked as before", async () => {
  const text = "Amount: 120";
  expect(await (await createMasker({})).mask(text, {})).toEqual(await (await createMasker({})).mask(text));
}, TIMEOUT);
