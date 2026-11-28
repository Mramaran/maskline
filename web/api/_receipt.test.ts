import { expect, test } from "vitest";
import fixture from "../test/fixtures/tx-hybrid.json";
import { buildMemo, buildMemoV2, transcriptHash, type Turn } from "../src/lib/transcript";
import { checkReceipt } from "./_receipt";

const SERVICE = "qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d";
const cfg = { serviceAddress: SERVICE, priceUqor: 100000n, maxAgeMs: 900000 };
const turns: Turn[] = [{ role: "user", masked: "Hi [PERSON_1]" }];
const now = Date.parse("2026-11-28T14:50:00Z");
async function paid(over: (t: any) => void = () => {}) {
  const t = structuredClone(fixture) as any;
  t.tx.body.messages[0].to_address = SERVICE;
  t.tx.body.messages[0].amount = [{ denom: "uqor", amount: "100000" }];
  t.tx.body.memo = buildMemoV2({ hash: await transcriptHash(turns), policy: 1, turns: 1, masked: 1 });
  over(t); return t;
}
test("a paid, hybrid, matching receipt passes", async () => { expect((await checkReceipt(await paid(), turns, cfg, now)).ok).toBe(true); });
test("null is receipt_not_found", async () => { expect(await checkReceipt(null, turns, cfg, now)).toEqual({ ok: false, error: "receipt_not_found" }); });
test("code != 0 is tx_failed", async () => { expect(await checkReceipt(await paid(t => { t.tx_response.code = 5; }), turns, cfg, now)).toMatchObject({ error: "tx_failed" }); });
test("no hybrid event is not_hybrid", async () => { expect(await checkReceipt(await paid(t => { t.tx_response.events = []; }), turns, cfg, now)).toMatchObject({ error: "not_hybrid" }); });
test("wrong recipient is not_paid", async () => { expect(await checkReceipt(await paid(t => { t.tx.body.messages[0].to_address = t.tx.body.messages[0].from_address; }), turns, cfg, now)).toMatchObject({ error: "not_paid" }); });
test("underpaid is not_paid", async () => { expect(await checkReceipt(await paid(t => { t.tx.body.messages[0].amount[0].amount = "99999"; }), turns, cfg, now)).toMatchObject({ error: "not_paid" }); });
test("two messages is not_paid", async () => { expect(await checkReceipt(await paid(t => { t.tx.body.messages.push(t.tx.body.messages[0]); }), turns, cfg, now)).toMatchObject({ error: "not_paid" }); });
test("a non-MsgSend message is not_paid", async () => { expect(await checkReceipt(await paid(t => { t.tx.body.messages[0]["@type"] = "/cosmos.staking.v1beta1.MsgDelegate"; }), turns, cfg, now)).toMatchObject({ error: "not_paid" }); });
test("a different conversation is memo_mismatch", async () => { expect(await checkReceipt(await paid(), [{ role: "user", masked: "Hi [PERSON_2]" }], cfg, now)).toMatchObject({ error: "memo_mismatch" }); });
test("a v1 memo is memo_mismatch", async () => { expect(await checkReceipt(await paid(t => { t.tx.body.memo = buildMemo({ hash: "a".repeat(64), policy: 1, turns: 1, masked: 1 }); }), turns, cfg, now)).toMatchObject({ error: "memo_mismatch" }); });
test("older than 15 minutes is receipt_expired", async () => { expect(await checkReceipt(await paid(), turns, cfg, Date.parse("2026-11-28T15:01:25Z"))).toMatchObject({ error: "receipt_expired" }); });

// Real paid v2 transaction from the first end-to-end run (2F21B050…8AA4, 2026-11-28).
import paidV2 from "../test/fixtures/tx-paid-v2.json";
test("the real paid transaction passes payment and hybrid checks; only another conversation fails it", async () => {
  const at = Date.parse((paidV2 as any).tx_response.timestamp);
  const r = await checkReceipt(paidV2, [{ role: "user", masked: "not the real conversation" }], cfg, at + 60_000);
  expect(r).toEqual({ ok: false, error: "memo_mismatch" });
  const underpriced = await checkReceipt(paidV2, [{ role: "user", masked: "x" }], { ...cfg, priceUqor: 100001n }, at);
  expect(underpriced).toEqual({ ok: false, error: "not_paid" });
});
