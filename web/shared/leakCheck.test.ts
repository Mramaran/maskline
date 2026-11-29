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
  "Application LN-2026, 36 months at 10.5%",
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
  // Unclear where the private value ends, so the amount next to it is hidden too.
  expect(hits("2026-10-07 2345 6789 0124 1216.00 18749.50")).toEqual(["2345 6789 0124 1216"]);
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

// ---- found by the review of the first version: other ways of writing the same values ----

const whole = (value: string) => {
  expect(hits(`Details ${value}`)).toEqual([value]);
  expect(hits(`2026-10-03 POS ${value} STORE 429.00`)).toEqual([value]);
};

test.each([
  // cards
  "3730  472046  39505", "3747 517299 00957", "3782 822463 10005", "4111–1111–1111–1111",
  // dates of birth
  "16–06–1950", "15/Aug/1990", "04.Jun.1998", "12 Apr 1979", "25  Sep  1960", "09Mar2004", "14 08 1991", "14 / 08 / 1991",
  // account numbers, Aadhaar and mobiles
  "50100 123456", "5010 0123 456", "2345/6789/0124", "2345_6789_0124", "7677 4959 69", "98450     12345", "92654 | 25592", "50,12,34,567",
  // PAN, TAN and vehicle numbers
  "ABCPK/1234/F", "ABCPK    1234    F", "PJLO53715I", "MH03LT5242", "MH 03 LT 5242",
])("finds the whole value however it is written: %s", whole);

test.each([
  ["zero-width space", "HIRPP​3272J"],
  ["zero-width joiner", "62347‍5381726"],
  ["word joiner", "98450⁠12345"],
  ["soft hyphen", "ABCPK­1234F"],
  ["byte order mark", "2345 6789﻿ 0124"],
  ["full-width PAN", "ＧＹＥＰＡ９５３３Ｏ"],
  ["full-width mobile", "９８４５０ １２３４５"],
  ["Devanagari mobile", "९८४५०१२३४५"],
  ["Tamil account", "௫௦௧௨௩௪௫௬௭௮"],
  ["full-width @", "kim＠example.com"],
])("invisible and look-alike characters do not hide a value: %s", (_name, value) => whole(value));

test("offsets stay right after characters that change length", () => {
  const text = "ﬁne ½ \u{1F600} ​ ABCPK1234F ok";
  expect(hits(text)).toEqual(["ABCPK1234F"]);
});

test("a value followed by decimals is hidden", () => {
  for (const v of ["4111 1111 1111 1111", "3782 822463 10005", "2345 6789 0123"]) expect(hits(`Paid ${v}.00`)).toEqual([v]);
  expect(hits("Account no: 38961189.0")).toEqual(["38961189"]);
  expect(hits("Old a/c 12345678.0, closed")).toEqual(["12345678"]);
});

test("a lower-case PAN ending in a is found, but not a sentence", () => {
  expect(hits("Details: abcpk 1234 a")).toEqual(["abcpk 1234 a"]);
  expect(hits("2026-10-07 abcpk 1234 a 500.00")).toEqual(["abcpk 1234 a"]);
  expect(hits("It costs 1200 a month")).toEqual([]);
});

test("an 8-digit landline is found after a word for a phone", () => {
  for (const label of ["Phone: ", "Tel. ", "Landline - ", "call "]) expect(hits(`${label}4379 0513`)).toEqual(["4379 0513"]);
  expect(hits("from 2025 2026")).toEqual([]);
});

test.each([
  "2026-10-07 10:30:45 UPI 942.00 18,749.50",
  "07/10/2026 08/10/2026 942.00",
  "01 Oct 2026 - 31 Oct 2026",
  "07 Oct 2026 chq 004521 3271.00 18749.50",
  "Scores 10 20 30 40 50",
  "Amount: 12,34,567",
])("ordinary rows stay readable: %s", (text) => {
  expect(hits(text)).toEqual([]);
});

test("long hostile text is checked quickly", () => {
  for (const unit of ["a@", "@", "#a@", "[A_1]a@", "1 ", "12 ", "1234 ", "1/", "1,", "12,", "1.", "01/", "Jan ", "phone ", "​", " 1", "９", "a1", "AB12"]) {
    const text = unit.repeat(Math.ceil(250_000 / unit.length));
    const started = Date.now();
    findLeaks(text);
    expect(Date.now() - started, JSON.stringify(unit)).toBeLessThan(1000);
  }
}, 60_000);
