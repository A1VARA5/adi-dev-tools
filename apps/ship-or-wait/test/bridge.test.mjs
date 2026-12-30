import test from "node:test";
import assert from "node:assert/strict";
import { bridgeNow, patient } from "../lib/bridge.mjs";

const NOW = Date.parse("2026-12-29T12:00:00Z"), HEAD = 1_000_000, T = (min) => "0x" + (NOW / 1000 - min * 60).toString(16);
const hash = (n) => "0x" + String(n).padStart(64, "0"), who = (n) => "0x" + String(n).repeat(40);
const E18 = 10n ** 18n;
/** d: { ok, gas, used, min, other, token, waiting }. Newest first. */
function fake(deposits, { proven = 40, eth, adi } = {}) {
  const block = (i) => HEAD - 1 - i;
  const logs = deposits.map((_, i) => ({ blockNumber: "0x" + block(i).toString(16), transactionHash: hash(900 + i), data: "0x" + "0".repeat(64) + hash(i + 1).slice(2) }));
  const at = (h) => { const i = Number(h.slice(2)) - 1; return [deposits[i], i]; };
  const run = (table) => async (...calls) => calls.map(([m, p]) => { const r = table[m](...p); if (r instanceof Error) throw r; return r; });
  return {
    old: run({ eth_getLogs: ({ fromBlock, toBlock }) => eth ?? logs.filter((l) => Number(l.blockNumber) >= Number(fromBlock) && Number(l.blockNumber) <= Number(toBlock)) }),
    eth: run({ eth_blockNumber: () => "0x" + HEAD.toString(16), eth_getBlockByNumber: (b) => ({ timestamp: T(deposits[HEAD - 1 - Number(b)].min ?? 60) }) }),
    adi: run({
      eth_getTransactionByHash: (h) => { const [d] = at(h); return d.waiting ? null : { to: d.token ? "0x0000000000000000000000000000000000010003" : who(1), refundRecipient: d.other ? who(2) : who(1), value: "0x" + (5n * E18).toString(16), gas: "0x" + (d.gas ?? 300000).toString(16) }; },
      eth_getTransactionReceipt: (h) => { const [d] = at(h); return d.waiting ? null : { status: d.ok ? "0x1" : "0x0", gasUsed: "0x" + (d.used ?? 300000).toString(16) }; },
      zks_getFinalityStatus: () => adi ?? { lastExecutedBlock: 77 },
      eth_getBlockByNumber: () => ({ timestamp: T(proven) }),
    }),
  };
}
const ask = (d, o) => bridgeNow(fake(d, o), NOW);
const good = { ok: true, gas: 1000000, used: 381600 }, bad = { ok: false };

test("every new deposit failing is failing, with the count and when it last worked", async () => {
  const r = await ask([{ ...bad, min: 10 }, { ...bad, min: 20, other: true }, { ...good, min: 3000 }]);
  assert.equal(r.deposits.state, "failing");
  assert.equal(r.deposits.inARow, 2);
  assert.equal(r.deposits.lastWorked, new Date(NOW - 3000 * 60000).toISOString());
  assert.deepEqual(r.deposits.list[1], { tx: hash(2), ethereum: hash(901), at: new Date(NOW - 20 * 60000).toISOString(), result: "failed", amount: "5", gas: 300000, used: 300000, otherWallet: true });
});
test("one that worked in the middle of failures doesn't make it fine", async () => {
  assert.equal((await ask([good, bad, bad])).deposits.state, "mixed");
  assert.equal((await ask([good, good, good, { ...bad, min: 5 * 1440 }])).deposits.state, "mixed", "nobody got through with 300,000 since");
});
test("working", async () => {
  const r = await ask([good, good]);
  assert.deepEqual([r.deposits.state, r.deposits.inARow, r.withdrawals.state, r.withdrawals.minutes], ["working", 2, "working", 40]);
});
test("nobody used it is not the same as working", async () => {
  const r = await ask([]);
  assert.deepEqual([r.deposits.state, r.deposits.inARow, r.deposits.lastWorked], ["quiet", 0, null]);
});
test("a new one is waiting, an old one that never arrived is stuck", async () => {
  const fresh = await ask([{ waiting: true, min: 5 }, good, good]);
  assert.deepEqual([fresh.deposits.state, fresh.deposits.list[0].result], ["working", "waiting"]);
  const old = await ask([{ waiting: true, min: 45 }, good, good]);
  assert.deepEqual([old.deposits.state, old.deposits.list[0].result], ["stuck", "stuck"]);
});
test("tokens have no ADI amount", async () => assert.equal((await ask([{ ...good, token: true }])).deposits.list[0].amount, null));
test("proofs that stopped hold up withdrawals", async () => assert.equal((await ask([good], { proven: 400 })).withdrawals.state, "late"));
test("no answer is an error, never 'quiet'", async () => {
  await assert.rejects(ask([good], { eth: new Error("down") }));
  await assert.rejects(ask([good], { adi: new Error("down") }));
});
test("a node that hangs gets asked again, and gives up with an error", async () => {
  let n = 0;
  assert.equal(await patient(async () => { if (++n < 3) throw new Error("hangs"); return "ok"; }, 5), "ok");
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(patient(async () => { n++; throw new Error("down"); }, 5), /down/);
  assert.equal(n, 5);
});
test("people who picked their own gas don't prove that ADI's page is fixed", async () => {
  const today = { ...bad, min: 600 };
  assert.equal((await ask([good, good, good, today])).deposits.state, "mixed", "1,000,000 works, 300,000 failed today");
  assert.equal((await ask([good, good, { ok: true, gas: 300000, used: 250000 }, today])).deposits.state, "working", "300,000 works again");
  assert.equal((await ask([{ ok: true, gas: 300000, used: 250000 }, { ...bad, min: 13 * 1440 }])).deposits.state, "working", "that failure is old, and the same gas works now");
  assert.equal((await ask([good, good, good, { ...bad, gas: 1000000, min: 600 }])).deposits.state, "working", "the same gas works since then");
});
