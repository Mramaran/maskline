import { expect, test } from "vitest";
import tx from "../../test/fixtures/tx-hybrid.json";
import { fetchTx, readReceipt } from "./chain";
import { parseMemo } from "./transcript";

test("reads the fixture", () => {
  const r = readReceipt(tx);
  expect(r.code).toBe(0);
  expect(r.hybrid).toBe("verified");
  expect(parseMemo(r.memo)).not.toBeNull();
  expect(r.pqcSigBytes).toBe(4627);
  expect(r.secpSigBytes).toBe(64);
  expect(r.sender).toMatch(/^qor1/);
  expect(r.height).toBe("10915318");
});
test("a transaction without the event reads as missing", () => {
  const t = structuredClone(tx) as any; t.tx_response.events = [];
  expect(readReceipt(t).hybrid).toBe("missing");
});
test("a transaction without the PQC extension has no PQC signature size", () => {
  const t = structuredClone(tx) as any; t.tx.body.extension_options = [];
  expect(readReceipt(t).pqcSigBytes).toBeNull();
});
test("garbage reads as missing, not a crash", () => {
  expect(readReceipt({})).toMatchObject({ code: -1, memo: "", hybrid: "missing", pqcSigBytes: null });
});
test("fetchTx retries on 404 then succeeds", async () => {
  let n = 0;
  const f = (async () => (++n < 3 ? new Response("", { status: 404 }) : Response.json(tx))) as typeof fetch;
  expect(await fetchTx("0xab", { tries: 5, delayMs: 0, fetch: f })).toEqual(tx);
  expect(n).toBe(3);
});
test("fetchTx gives null after all tries", async () => {
  const f = (async () => new Response("", { status: 404 })) as typeof fetch;
  expect(await fetchTx("ab", { tries: 2, delayMs: 0, fetch: f })).toBeNull();
});
test("fetchTx strips 0x, uppercases, and goes through the REST proxy", async () => {
  let url = "";
  const f = (async (u: unknown) => { url = String(u); return Response.json(tx); }) as typeof fetch;
  await fetchTx("0xab12", { fetch: f });
  expect(url).toBe("/lcd/cosmos/tx/v1beta1/txs/AB12");
});
test("reads payment fields from the fixture", () => {
  const r = readReceipt(tx);
  expect(r.messageCount).toBe(1);
  expect(r.recipient).toBe(r.sender);
  expect(r.amountUqor).toBe(1n);
  expect(r.timestamp).toBe("2026-11-28T14:46:24Z");
});
test("fetchTx can use another REST base", async () => {
  let url = "";
  const f = (async (u: unknown) => { url = String(u); return Response.json(tx); }) as typeof fetch;
  await fetchTx("ab", { fetch: f, rest: "https://api-testnet.qore.host" });
  expect(url).toBe("https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/AB");
});
