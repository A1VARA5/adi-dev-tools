import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { BRIDGE, TOGETHER, rescue, transaction } from "../public/claim.js";

const I = new Interface(["function aggregate3((address target,bool allowFailure,bytes callData)[]) returns ((bool,bytes)[])"]);
const item = (n, tail = "") => ({ tx: "0x" + String(n).repeat(64), to: "0x" + String(n).repeat(40), amount: "1", data: "0x74beea82" + String(n).repeat(64) + tail });

test("one claim goes straight to ADI's bridge contract, and never carries money", () => {
  assert.deepEqual(transaction([item(1)]), { to: BRIDGE, data: item(1).data, value: "0x0" });
});

test("several go in one transaction, all or nothing", () => {
  const items = [item(1), item(2, "abcd"), item(3)], t = transaction(items);
  assert.equal(t.to, TOGETHER);
  assert.equal(t.value, "0x0");
  const [calls] = I.decodeFunctionData("aggregate3", t.data);
  assert.deepEqual(calls.map((c) => c.callData), items.map((i) => i.data));
  assert.ok(calls.every((c) => c.target === BRIDGE && c.allowFailure === false));
  assert.equal(t.data, I.encodeFunctionData("aggregate3", [calls.map((c) => [...c])]), "byte for byte what ethers makes");
});

test("anything that isn't a claim is refused", () => {
  assert.throws(() => transaction([{ ...item(1), data: "0x095ea7b3" + "1".repeat(64) }]));
  assert.throws(() => transaction([item(1), { ...item(2), data: "0x74beea82zz" }]));
  assert.throws(() => transaction([]));
});

/** A pretend wallet. Give it an answer or an error per method. */
const wallet = (more = {}) => {
  const asked = [], say = { eth_requestAccounts: ["0xme"], wallet_switchEthereumChain: null, eth_chainId: "0x1", eth_estimateGas: "0x30d40", eth_sendTransaction: "0xhash", eth_getTransactionReceipt: { status: "0x1" }, ...more };
  return { asked, request: async ({ method, params }) => { asked.push([method, params]); const a = say[method]; if (a instanceof Error) throw a; return typeof a === "function" ? a(params) : a; } };
};
const oops = (message, code) => Object.assign(new Error(message), { code });
const go = (w, items = [item(1), item(2)], list = items) => rescue(items, { wallet: w, reload: async () => list, wait: async () => {}, tell: () => {} });

test("it sends on Ethereum, with a bit of spare gas", async () => {
  const w = wallet(), r = await go(w);
  assert.deepEqual([r.ok, r.hash, r.sent.length], [true, "0xhash", 2]);
  const [t] = w.asked.find(([m]) => m === "eth_sendTransaction")[1];
  assert.deepEqual([t.from, t.to, t.value, Number(t.gas)], ["0xme", TOGETHER, "0x0", 230000]);
});

test("it suggests the tip people really pay, not the wallet's big default", async () => {
  const gwei = (n) => "0x" + Math.round(n * 1e9).toString(16);
  const fees = { baseFeePerGas: [gwei(0.1), gwei(0.1)], reward: [[gwei(0.02)], [gwei(5)], [gwei(0.03)]] };
  const w = wallet({ eth_feeHistory: fees }); await go(w);
  const [t] = w.asked.find(([m]) => m === "eth_sendTransaction")[1];
  assert.deepEqual([Number(t.maxPriorityFeePerGas), Number(t.maxFeePerGas)], [0.03e9, 0.23e9]);
  // No fee history: the wallet decides, it still sends.
  for (const bad of [oops("not supported"), null, { baseFeePerGas: [], reward: [] }]) {
    const x = wallet({ eth_feeHistory: bad }), r = await go(x);
    assert.equal(r.ok, true);
    assert.ok(!("maxFeePerGas" in x.asked.find(([m]) => m === "eth_sendTransaction")[1][0]));
  }
});

test("claims somebody else already did are left out", async () => {
  const w = wallet(), r = await go(w, [item(1), item(2)], [item(2)]);
  assert.deepEqual(r.sent.map((i) => i.tx), [item(2).tx]);
  const none = wallet(), gone = await go(none, [item(1)], []);
  assert.equal(gone.ok, false);
  assert.match(gone.say, /faster/);
  assert.ok(!none.asked.some(([m]) => m === "eth_sendTransaction"));
});

test("when it goes wrong it says what happened, and nothing gets sent", async () => {
  for (const [more, words] of [
    [{ eth_requestAccounts: oops("no", 4001) }, /Nothing was sent/],
    [{ eth_chainId: "0x9024" }, /Ethereum/],
    [{ eth_estimateGas: oops("insufficient funds for gas") }, /ETH/],
    [{ eth_estimateGas: oops("execution reverted") }, /Nothing was sent/],
  ]) {
    const w = wallet(more), r = await go(w);
    assert.equal(r.ok, false);
    assert.match(r.say, words);
    assert.ok(!w.asked.some(([m]) => m === "eth_sendTransaction"));
  }
  assert.match((await go(wallet({ eth_sendTransaction: oops("no", 4001) }))).say, /Nothing was sent/);
  assert.equal((await rescue([item(1)], { wallet: undefined })).ok, false);
});

test("sent isn't the same as done", async () => {
  const bad = await go(wallet({ eth_getTransactionReceipt: { status: "0x0" } }));
  assert.deepEqual([bad.ok, bad.hash], [false, "0xhash"]);
  const slow = await go(wallet({ eth_getTransactionReceipt: null }));
  assert.deepEqual([slow.ok, slow.hash], [false, "0xhash"]);
  assert.match(slow.say, /still waiting/i);
  const lost = await go(wallet({ eth_getTransactionReceipt: oops("disconnected") }));
  assert.equal(lost.hash, "0xhash", "a node error after sending must not say nothing was sent");
  assert.doesNotMatch(lost.say, /Nothing was sent/);
});
