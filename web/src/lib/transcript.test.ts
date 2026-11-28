import { expect, test } from "vitest";
import { buildMemo, canonicalTranscript, parseMemo, transcriptHash, type Turn } from "./transcript";

const turns: Turn[] = [{ role: "user", masked: "Hi, I'm [PERSON_1]" }, { role: "assistant", masked: "Hello [PERSON_1]" }];

test("canonical form is an array of [role, text] pairs", () => {
  expect(canonicalTranscript(turns)).toBe('[["user","Hi, I\'m [PERSON_1]"],["assistant","Hello [PERSON_1]"]]');
});
test("hash is 64 lowercase hex and stable", async () => {
  const h = await transcriptHash(turns);
  expect(h).toMatch(/^[0-9a-f]{64}$/);
  expect(await transcriptHash(structuredClone(turns))).toBe(h);
});
test("hash of the empty transcript is SHA-256 of '[]'", async () => {
  expect(await transcriptHash([])).toBe("4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945");
});
test("non-ASCII text hashes the same after a JSON round trip", async () => {
  const t: Turn[] = [{ role: "user", masked: "வணக்கம் 👋 [PERSON_1]" }];
  expect(await transcriptHash(JSON.parse(JSON.stringify(t)))).toBe(await transcriptHash(t));
});
test("memo round trip and length", () => {
  const m = { hash: "a".repeat(64), policy: 1, turns: 12, masked: 34 };
  const memo = buildMemo(m);
  expect(memo).toBe(`maskline:v1:${"a".repeat(64)}:p1:n12:m34`);
  expect(new TextEncoder().encode(memo).length).toBeLessThanOrEqual(256);
  expect(parseMemo(memo)).toEqual(m);
});
test.each(["", "maskline:v2:x", `maskline:v1:${"A".repeat(64)}:p1:n1:m1`, `maskline:v1:${"a".repeat(63)}:p1:n1:m1`, `maskline:v1:${"a".repeat(64)}:p01:n1:m1`])("parseMemo rejects %s", (s) => {
  expect(parseMemo(s)).toBeNull();
});
