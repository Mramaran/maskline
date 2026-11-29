import type { Span } from "@newmean-ai/pii";
import { expect, test } from "vitest";
import { addPrivateSpans } from "./privateSpans";

const span = (text: string, value: string, label: string, source: Span["source"] = "model"): Span => {
  const start = text.indexOf(value);
  return { start, end: start + value.length, label, source };
};
const values = (text: string, spans: Span[]) => spans.map((s) => [text.slice(s.start, s.end), s.label]);

test.each([
  ["ABCPK1234F", "ID_NUMBER"],
  ["2345 6789 0124", "ID_NUMBER"],
  ["M1234567", "ID_NUMBER"],
  ["98450 12345", "PHONE"],
  ["kim@example.com", "EMAIL"],
  ["priyaraman@okhdfcbank", "FINANCIAL"],
  ["HDFC0001234", "FINANCIAL"],
  ["4111 1111 1111 1111", "FINANCIAL"],
  ["501234567890", "FINANCIAL"],
  ["12345678", "FINANCIAL"],
  ["14/08/1991", "DATE_OF_BIRTH"],
])("adds a value the model missed: %s as %s", (value, label) => {
  const t = `Reference: ${value}`;
  expect(addPrivateSpans(t, [])).toEqual([{ ...span(t, value, label), source: "regex" }]);
});

test("a value the model covered only in part is covered whole", () => {
  const t = "Reference: ABCPK1234F paid";
  expect(values(t, addPrivateSpans(t, [span(t, "ABCPK", "PERSON")]))).toEqual([["ABCPK1234F", "ID_NUMBER"]]);
});

test("a wider model value keeps everything it covered", () => {
  const t = "Paid Ravi Kumar 98450 12345 today";
  expect(values(t, addPrivateSpans(t, [span(t, "Ravi Kumar 98450", "PERSON")]))).toEqual([["Ravi Kumar 98450 12345", "PHONE"]]);
});

test("other spans are left alone, in order", () => {
  const t = "Ravi Kumar, ABCPK1234F, Chennai";
  const found = addPrivateSpans(t, [span(t, "Ravi Kumar", "PERSON"), span(t, "Chennai", "ADDRESS")]);
  expect(values(t, found)).toEqual([["Ravi Kumar", "PERSON"], ["ABCPK1234F", "ID_NUMBER"], ["Chennai", "ADDRESS"]]);
});
