import { expect, test } from "vitest";
import { findLeaks } from "./leakCheck";

test("clean masked text has no leaks", () => {
  expect(findLeaks("Hi [PERSON_1], card [FINANCIAL_1], ref [ID_NUMBER_123456789012]")).toEqual([]);
});
test("finds an email", () => { expect(findLeaks("mail kim@example.com now")[0]).toMatchObject({ kind: "email", start: 5, end: 20 }); });
test("finds a Luhn-valid card with spaces", () => { expect(findLeaks("4111 1111 1111 1111")[0].kind).toBe("card"); });
test("a 16-digit number failing Luhn is digits, not card", () => { expect(findLeaks("4111111111111112")[0].kind).toBe("digits"); });
test("short numbers are fine", () => { expect(findLeaks("order 12345678, 3 items, 2026")).toEqual([]); });
