import { expect, test } from "vitest";
import { tightenSpans } from "./tightenSpans";

const span = (text: string, value: string, label = "PERSON") => {
  const start = text.indexOf(value);
  return { start, end: start + value.length, label, source: "model" as const };
};
const values = (text: string, spans: { start: number; end: number }[]) => spans.map((s) => text.slice(s.start, s.end));

test("drops a preposition the model took in front of a value", () => {
  const t = "Call Arjun Mehta at arjun@acme.io";
  expect(values(t, tightenSpans(t, [span(t, "Arjun Mehta"), span(t, "at arjun@acme.io", "EMAIL")]))).toEqual(["Arjun Mehta", "arjun@acme.io"]);
});
test("drops a sentence-opening verb, whatever its case", () => {
  const t = "Meet Arjun Mehta at noon";
  expect(values(t, tightenSpans(t, [span(t, "Meet Arjun Mehta")]))).toEqual(["Arjun Mehta"]);
});
test("drops edge words at the end too, and several in a row", () => {
  const t = "send it to the Priya Raman and";
  expect(values(t, tightenSpans(t, [span(t, "to the Priya Raman and")]))).toEqual(["Priya Raman"]);
});
test("keeps words inside a value and never empties a span", () => {
  const t = "Bank of America and at";
  expect(values(t, tightenSpans(t, [span(t, "Bank of America", "ORG"), span(t, "at", "USERNAME")]))).toEqual(["Bank of America", "at"]);
});
test("leaves exact spans and non-model spans alone", () => {
  const t = "at Kim Minsu";
  const exact = span(t, "Kim Minsu");
  const block = { ...span(t, "at Kim Minsu"), source: "block" as const };
  expect(tightenSpans(t, [exact])[0]).toBe(exact);
  expect(tightenSpans(t, [block])[0]).toBe(block);
});
