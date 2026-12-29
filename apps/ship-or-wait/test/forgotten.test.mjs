import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { forgotten } from "../lib/forgotten.mjs";

const word = (x) => BigInt(x).toString(16).padStart(64, "0"), hash = (n) => "0x" + word(n);
const MSG = "0x0000000000000000000000000000000000008008", OTHER = "0x" + "99".repeat(20);
const who = (n) => "0x" + String(n).repeat(40);
const I = new Interface(["function finalizeDeposit((uint256 chainId,uint256 l2BatchNumber,uint256 l2MessageIndex,address l2Sender,uint16 l2TxNumberInBatch,bytes message,bytes32[] merkleProof))"]);
const message = (to, amount) => "6c0960f9" + to.slice(2) + word(amount);
const sent = (to, amount, from = 0x800a) => ({ address: MSG, topics: ["0x3a36e47291f4201faf137fab081d92295bce2d53be2c6ca68ba82c7faa9ce241", hash(from), hash(1)], data: "0x" + word(32) + word(56) + message(to, amount) + "0".repeat(16) });
const receipt = (...logs) => ({ status: "0x1", blockNumber: "0x5", logs, l2ToL1Logs: [{ sender: OTHER }, ...logs.map(() => ({ sender: MSG, txIndexInL1Batch: "0x7" }))] });

/** txs: number -> { receipt, claimed: [bool per message], proof: false for none }. New ones come from the logs. */
function chain(txs, { fresh = [], broken = [], estimate } = {}) {
  const calls = { proofs: 0 };
  const one = {
    eth_blockNumber: () => "0x64",
    eth_getLogs: () => fresh.map((n) => ({ transactionHash: hash(n) })),
    eth_getTransactionReceipt: (h) => txs[Number(BigInt(h))].receipt,
    zks_getL2ToL1LogProof: (h, i) => { calls.proofs++; const n = Number(BigInt(h)); return txs[n].proof === false ? null : { batchNumber: n, id: i, proof: [hash(5), hash(6)] }; },
    eth_call: ({ data }) => { const [batch, id] = [data.slice(74, 138), data.slice(138, 202)].map((x) => Number(BigInt("0x" + x))); return hash(txs[batch].claimed?.[id - 1] ? 1 : 0); },
    eth_estimateGas: ({ data }) => { if (estimate) return estimate(); if (broken.some((w) => data.includes(w.slice(2)))) throw new Error("execution reverted"); return "0x30d40"; },
    eth_getBlockByNumber: (b) => ({ timestamp: "0x" + (b === "0x5" ? 1772526600 : 0).toString(16) }),
    eth_gasPrice: () => "0x5f5e100",
  };
  const say = async (...list) => list.map(([m, p]) => one[m](...p));
  return { adi: say, eth: say, calls };
}
const start = (...open) => ({ day: "2026-12-29", block: 90, open: open.map(hash) });

test("it lists what nobody claimed, with a claim that pays the right person", async () => {
  const r = await forgotten(chain({ 1: { receipt: receipt(sent(who(1), 7n * 10n ** 18n)) }, 2: { receipt: receipt(sent(who(2), 5n)), claimed: [true] } }), start(1, 2));
  assert.equal(r.items.length, 1);
  const [x] = r.items;
  assert.deepEqual([x.to, x.amount, x.tx, x.left], [who(1), "7", hash(1), "2026-03-03"]);
  const [a] = I.decodeFunctionData("finalizeDeposit", x.data);
  assert.deepEqual([a.chainId, a.l2BatchNumber, a.l2MessageIndex, a.l2TxNumberInBatch], [36900n, 1n, 1n, 7n]);
  assert.equal(BigInt(a.l2Sender), 0x800an);
  assert.equal(a.message, "0x" + message(who(1), 7n * 10n ** 18n));
  assert.deepEqual([...a.merkleProof], [hash(5), hash(6)]);
  assert.equal(x.data, I.encodeFunctionData("finalizeDeposit", [a]), "byte for byte what ethers makes");
  assert.deepEqual([r.total, r.claimedSince, r.since], ["7", 1, "2026-12-29"]);
});

test("new withdrawals show up, and one transaction can hold two", async () => {
  const r = await forgotten(chain({ 1: { receipt: receipt(sent(who(1), 1n)), claimed: [true] }, 3: { receipt: receipt(sent(who(3), 2n), sent(who(4), 3n)), claimed: [true, false] } }, { fresh: [3, 3] }), start(1));
  assert.deepEqual(r.items.map((x) => x.to), [who(4)]);
  assert.equal(r.claimedSince, 1, "only counts the ones that were waiting on the first day");
});

test("no proof yet or another token: not on the list", async () => {
  const r = await forgotten(chain({ 1: { receipt: receipt(sent(who(1), 1n)), proof: false }, 2: { receipt: receipt(sent(who(2), 1n, 0x10003)) } }), start(1, 2));
  assert.equal(r.items.length, 0);
  assert.equal(r.claimedSince, 0, "I don't know isn't the same as claimed");
});

test("a claim Ethereum refuses never gets a button", async () => {
  const r = await forgotten(chain({ 1: { receipt: receipt(sent(who(1), 1n)) }, 2: { receipt: receipt(sent(who(2), 2n)) } }, { broken: [who(2)] }), start(1, 2));
  assert.deepEqual(r.items.map((x) => x.to), [who(1)]);
  assert.equal(r.refused, 1);
});

test("a node that's down throws, it doesn't say nobody's waiting", async () => {
  const n = chain({ 1: { receipt: receipt(sent(who(1), 1n)) } });
  await assert.rejects(forgotten({ ...n, eth: async () => { throw new Error("HTTP 503"); } }, start(1)));
  await assert.rejects(forgotten(chain({ 1: { receipt: receipt(sent(who(1), 1n)) } }, { estimate: () => { throw new Error("HTTP 429"); } }), start(1)), /429/);
});

test("biggest first, and it asks for a proof once", async () => {
  const n = chain({ 1: { receipt: receipt(sent(who(1), 1n)) }, 2: { receipt: receipt(sent(who(2), 9n)) } });
  assert.deepEqual((await forgotten(n, start(1, 2))).items.map((x) => x.to), [who(2), who(1)]);
  await forgotten(n, start(1, 2));
  assert.equal(n.calls.proofs, 2);
});
