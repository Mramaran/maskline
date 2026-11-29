import { expect, test } from "vitest";
import { findLeaks } from "./leakCheck";

test("clean masked text has no leaks", () => {
  expect(findLeaks("Hi [PERSON_1], card [FINANCIAL_1], ref [ID_NUMBER_123456789012]")).toEqual([]);
});
test("finds an email", () => { expect(findLeaks("mail kim@example.com now")[0]).toMatchObject({ kind: "email", start: 5, end: 20 }); });
test("finds a Luhn-valid card with spaces", () => { expect(findLeaks("4111 1111 1111 1111")[0].kind).toBe("card"); });
test("a 16-digit number failing Luhn is digits, not card", () => { expect(findLeaks("4111111111111112")[0].kind).toBe("digits"); });
test("short numbers are fine", () => { expect(findLeaks("order 123456, 3 items, 2026")).toEqual([]); });

// ---- private formats (all values are made up) ----

const hits = (text: string) => findLeaks(text).map((l) => text.slice(l.start, l.end));

test.each<[string, string]>([
  ["pan", "ABCPK1234F"],
  ["pan", "abcpk1234f"],
  ["pan", "ABCPK 1234 F"],
  ["pan", "abcpk 1234 f"],
  ["pan", "ABCPK-1234-F"],
  ["pan", "ABCDE1234F"],
  ["pan", "PANABCPK1234F"],
  ["pan", "29ABCPK1234F1Z5"],
  ["phone", "98450 12345"],
  ["phone", "98450-12345"],
  ["phone", "98450.12345"],
  ["phone", "98450 12345"],
  ["phone", "98450‑12345"],
  ["phone", "984-501-2345"],
  ["phone", "9845 012 345"],
  ["phone", "9845 012345"],
  ["phone", "98 4501 2345"],
  ["phone", "+91 98450 12345"],
  ["phone", "+91-9845012345"],
  ["phone", "0091 98450 12345"],
  ["phone", "(+91) 98450 12345"],
  ["phone", "098450-12345"],
  ["phone", "044-2345 6789"],
  ["phone", "+1 415 555 2671"],
  ["phone", "+44 (0)20 7946 0958"],
  ["grouped", "2345 6789 0124"],
  ["grouped", "2345-6789-0124"],
  ["grouped", "4111 1111 1111 1112"],
  ["upi", "priyaraman@okhdfcbank"],
  ["upi", "98450@ybl"],
  ["ifsc", "HDFC0001234"],
  ["id", "ABC1234567"],
  ["id", "M1234567"],
  ["id", "M 1234567"],
  ["dob", "14/08/1991"],
  ["dob", "14-08-1991"],
  ["dob", "14.08.1991"],
  ["dob", "08/14/1991"],
  ["dob", "1991-08-14"],
  ["dob", "14 Aug 1991"],
  ["dob", "14th August, 1991"],
  ["dob", "August 14, 1991"],
  ["dob", "1 jan 2015"],
  ["digits", "12345678"],
  ["digits", "1234567"],
])("finds the whole %s value: %s", (kind, value) => {
  expect(findLeaks(`Ref ${value}, thanks`)).toEqual([{ kind, start: 4, end: 4 + value.length }]);
  expect(hits(value)).toEqual([value]);
  expect(hits(`Reference: ${value}\nAmount: 350.00`)).toEqual([value]);
});

test.each([
  "2026-10-07 Book Corner 350.00",
  "07-10-2026 984.00",
  "07/10/2026 Rent 9000.00 18749.50",
  "2026-10-07 942.00 18,749.50",
  "07 Oct 2026 UPI 98450.50 12345.00",
  "Amount: 4,50,000",
  "Balance: 99450.50",
  "Amount (INR): 1,234,567.89",
  "It costs 1200 a month and 2500 a year.",
  "Application LN-2026-88431, 36 months at 10.5%",
  "Compare 2025 and 2026",
  "14 Lake View Road, Chennai 600040",
  "order 123456, 3 items",
  "Balance: 12345678.90",
  "2026-10-07 UPI 1234567.50",
  "Pi is 3.14159265",
  "Statement for 01 Oct 2026 to 31/10/2026",
  "Due on 2016-01-01",
  "[PERSON_1] paid [ID_NUMBER_12] to [PHONE_3]",
])("ordinary text is not private: %s", (text) => {
  expect(hits(text)).toEqual([]);
});

test("an amount after a private value is not part of it", () => {
  expect(hits("2026-10-07 PAN ABCPK1234F 1216.00")).toEqual(["ABCPK1234F"]);
  expect(hits("2026-10-07 98450 12345 1216.00")).toEqual(["98450 12345"]);
  expect(hits("2026-10-07 2345 6789 0124 1216.00 18749.50")).toEqual(["2345 6789 0124"]);
});

test("values that overlap are reported as one", () => {
  expect(hits("9845012345@ybl")).toEqual(["9845012345@ybl"]);
  expect(hits("abcpk1234f@example.com")).toEqual(["abcpk1234f@example.com"]);
});

test("long text without spaces does not hang", () => {
  const started = Date.now();
  for (const unit of ["A", "1", "a1", "9 ", "1-", "+1 ", "ABCPK1234", "a.", "98450 "]) findLeaks(unit.repeat(Math.ceil(60_000 / unit.length)));
  expect(Date.now() - started).toBeLessThan(2000);
});

test("a reference and the amount after it are never read as one card", () => {
  expect(hits("2026-10-02 UPI ref 412300007919 257.00")).toEqual(["412300007919"]);
  expect(hits("2026-10-05 UPI ref 412300253408 4504.00")).toEqual(["412300253408"]);
});

test.each(["98450 12345", "2345 6789 0124", "4111 1111 1111 1111", "+1 415 555 2671", "M 1234567", "12345678", "14/08/1991", "ABCPK1234F"])(
  "a comma next to the value does not hide it from the check: %s",
  (value) => {
    expect(hits(`350,${value},350`)).toEqual([value]);
    expect(hits(`350,${value},350.00`)).toEqual([value]);
  },
);
