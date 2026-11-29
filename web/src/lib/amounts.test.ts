import type { Span } from "@newmean-ai/pii";
import { expect, test } from "vitest";
import { amountRanges, keepAmounts } from "./amounts";

const found = (text: string) => amountRanges(text).map((r) => text.slice(r.start, r.end));
const span = (text: string, value: string, label = "FINANCIAL", source: Span["source"] = "model"): Span => {
  const start = text.indexOf(value);
  return { start, end: start + value.length, label, source };
};

// ---- amountRanges ----

test.each([
  ...["Amount", "Debit", "Credit", "Balance", "Total", "Withdrawal", "Deposit"].map((h) => `${h}: 120`),
  "AMOUNT: 120",
  "Deposits: 120",
  "Amount (INR): 120",
])("labelled amounts: %s", (line) => {
  expect(found(line)).toEqual(["120"]);
});

test.each(["120", "1216.00", "12.5", "-50.00", "+50", "4,50,000", "1,234,567.89", "₹1,200", "$5.00", "INR 4,50,000", "Rs 120", "99999999.99"])(
  "money formats: %s",
  (value) => {
    expect(found(`Amount: ${value}`)).toEqual([value]);
  },
);

test.each([
  "Account balance: 120",
  "Account: 120",
  "Amount paid: 120",
  "Ref: 120",
  "Amount (XYZ): 120",
  "Amount: 123456789",
  "Amount: 123,456,789",
  "Amount: 1.234",
  "Amount: 10.5%",
  "Amount: 12 34",
  "Amount: 1234-5678",
  "Amount: ,120",
  "Amount: 120 paid",
  "My Amount: 120",
  "Amount: 0042",
  "Balance: 00123456",
  "Credit: 00,123",
  "Amount: 12345678",
  "Deposit: 9845012",
  "Credit: +91984501",
])("not an amount: %s", (line) => {
  expect(found(line)).toEqual([]);
});

test.each(["2026-10-07", "07/10/2026", "07-10-2026", "07 Oct 2026"])("dated rows: %s", (date) => {
  expect(found(`${date} UPI to X ref 412300063352 1216.00`)).toEqual(["1216.00"]);
  expect(found(`${date} UPI to X ref 412300063352 1216.00 18,749.50`)).toEqual(["1216.00", "18,749.50"]);
});

test.each([
  "UPI to X 1216.00",
  "2026-10-07 paid 1216",
  "2026-10-07 paid 1216.5",
  "2026-10-07 paid 1216.000",
  "2026-10-07 paid 1216.00 ok",
  "2026-10-07 ref412300063352.00",
  "2026-10-07 ref 412300063352.00",
  "Paid 2026-10-07 1216.00",
  "32/13/2026 paid 1216.00",
  "2026-10-07 code 0042.00",
  "2026-10-07 UPI 1 234.56",
  "2026-10-07 UPI 12 345 678.00",
  "2026-10-07 UPI 1 234.56 5 000.00",
])("not a dated row: %s", (line) => {
  expect(found(line)).toEqual([]);
});

test.each(["0", "0.00", "0.50"])("zero is still an amount: %s", (value) => {
  expect(found(`Amount: ${value}`)).toEqual([value]);
});

test("a three-digit amount after a word, a long number or another amount still counts", () => {
  expect(found("2026-10-07 UPI to X 942.00")).toEqual(["942.00"]);
  expect(found("2026-10-07 ref 412300063352 942.00")).toEqual(["942.00"]);
  expect(found("2026-10-07 UPI 250.00 100.00")).toEqual(["250.00", "100.00"]);
  expect(found("2026-10-07 UPI 12 1216.00")).toEqual(["1216.00"]);
});

test("three numbers at the end: only the last two", () => {
  expect(found("2026-10-07 x 1.00 2.00 3.00")).toEqual(["2.00", "3.00"]);
});

test("line endings and trailing spaces do not matter", () => {
  expect(found("Amount: 120  \r\n2026-10-07 x 5.00 \r\n")).toEqual(["120", "5.00"]);
});

test("a very long line does not hang", () => {
  const started = Date.now();
  expect(found(`Amount: ${"1,".repeat(25_000)}x`)).toEqual([]);
  expect(found(`2026-10-07 ${" 1.00 x".repeat(8_000)}`)).toEqual([]);
  expect(found(`Amount${" ".repeat(50_000)}x: 1`)).toEqual([]);
  expect(Date.now() - started).toBeLessThan(1000);
});

// ---- keepAmounts ----

test("lifts an amount the model hid", () => {
  expect(keepAmounts("Amount: 120", [span("Amount: 120", "120")])).toEqual([]);
});

test.each(["412300063352 1216.00", "412300063352 1216"])("keeps a joined reference masked: %s", (joined) => {
  const t = "2026-10-09 UPI to X ref 412300063352 1216.00";
  expect(keepAmounts(t, [span(t, joined)])).toEqual([span(t, "412300063352")]);
});

test("cuts around both amounts", () => {
  const t = "2026-10-09 ref 412300063352 1216.00 18,749.50";
  expect(keepAmounts(t, [span(t, "412300063352 1216.00 18,749.50")])).toEqual([span(t, "412300063352")]);
});

test("drops a part with no letters or digits", () => {
  expect(keepAmounts("Amount: 120", [span("Amount: 120", ": 120")])).toEqual([]);
});

test.each<[string, Span["source"]]>([
  ["PERSON", "model"],
  ["FINANCIAL", "regex"],
  ["FINANCIAL", "model+regex"],
  ["FINANCIAL", "vault"],
  ["FINANCIAL", "table"],
  ["FINANCIAL", "block"],
])("leaves other spans alone: %s from %s", (label, source) => {
  const s = span("Amount: 120", "120", label, source);
  expect(keepAmounts("Amount: 120", [s])).toEqual([s]);
});

test.each(["Account: 120", "Amount: 412300063352"])("leaves a financial value that is not an amount alone: %s", (t) => {
  const s = span(t, t.split(": ")[1]);
  expect(keepAmounts(t, [s])).toEqual([s]);
});
