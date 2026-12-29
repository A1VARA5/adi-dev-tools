import { test } from "node:test";
import assert from "node:assert/strict";
import { adi, allWithdrawals, whereIsMyAdi } from "../lib/where.mjs";

const H = "0x" + "a".repeat(64), L2 = "0x" + "b".repeat(64), me = "0x" + "11".repeat(20), them = "0x" + "22".repeat(20);
const word = (x) => BigInt(x).toString(16).padStart(64, "0"), hex = (n) => "0x" + BigInt(n).toString(16);
const MSG = "0x0000000000000000000000000000000000008008", NOW = 1_800_000_000_000;
/** Pretend chains: answers by method name, or a function of the params. Null when it isn't given. */
const net = (onAdi = {}, onEth = {}) => {
  const say = (o) => async (...calls) => calls.map(([m, p]) => (typeof o[m] === "function" ? o[m](...p) : o[m] ?? null));
  return { adi: say(onAdi), eth: say({ eth_getCode: "0x", ...onEth }) };
};
// Numbers from two real deposits on 29 December 2026.
const mine = { hash: L2, type: "0x7f", from: me, to: me, value: "0xf9a0f6bbf8f9117", toMint: "0xf9a5475becf7757", refundRecipient: me, gasPrice: "0xefc21ac" };
const failed = { status: "0x0", gasUsed: "0x493e0", logs: [], blockNumber: "0x1" };
const onAdi = (tx, receipt, more) => ({ eth_getTransactionByHash: (h) => (h === tx.hash ? tx : null), eth_getTransactionReceipt: (h) => (h === tx.hash ? receipt : null), eth_getBalance: hex(10n ** 18n), ...more });
const ask = (n, q = L2) => whereIsMyAdi(q, n, NOW);

test("a deposit that says failed: the ADI is in your wallet", async () => {
  const r = await ask(net(onAdi(mine, failed)));
  assert.equal(r.answer, "arrived");
  assert.equal(r.amount, "1.124228500256734423", "to the last digit, same as the real balance after it");
  assert.equal(r.wallet, me);
});

test("a failed deposit to another wallet stays with the sender", async () => {
  const r = await ask(net(onAdi({ ...mine, to: them, value: "0x5178bb61c40d9809", toMint: "0x5179007432a8e749", gasPrice: "0xf73c941" }, { ...failed, gasUsed: "0x448e0" })));
  assert.deepEqual([r.answer, r.wallet, r.amount.slice(0, 14)], ["other_wallet", me, "5.870651291930"]);
  assert.match(r.why, new RegExp(them));
});

test("a smart contract wallet needs help, not a happy answer", async () => {
  const n = net(onAdi(mine, failed), { eth_getCode: "0x6080" });
  assert.equal((await ask(n)).answer, "needs_help");
});

test("deposits that work, tokens too", async () => {
  const good = { ...failed, status: "0x1" };
  assert.equal((await ask(net(onAdi(mine, good)))).answer, "arrived");
  const token = { ...mine, to: "0x0000000000000000000000000000000000010003" };
  const mint = { address: them, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", "0x" + word(0), "0x" + word(me)], data: "0x" + word(5) };
  const r = await ask(net(onAdi(token, { ...good, logs: [mint] })));
  assert.deepEqual([r.answer, r.wallet], ["arrived", me]);
  assert.equal((await ask(net(onAdi(token, failed)))).answer, "needs_help");
});

test("starting from the Ethereum transaction", async () => {
  const log = { address: "0x0583ef2b6416cb7b287406438b940e4d99680c5b", topics: ["0x4531cd5795773d7101c17bdeb9f5ab7f47d7056017506f937083be5d6e77a382"], data: "0x" + word(1) + L2.slice(2) + word(0) };
  const eth = (receipt, more) => ({ eth_getTransactionByHash: { hash: H }, eth_getTransactionReceipt: receipt, ...more });
  const sent = { status: "0x1", blockNumber: "0x1", logs: [log] };
  assert.equal((await ask(net(onAdi(mine, failed), eth(sent)), H)).answer, "arrived");
  const ago = (min) => eth(sent, { eth_getBlockByNumber: { timestamp: hex(NOW / 1000 - min * 60) } });
  assert.equal((await ask(net({}, ago(2)), H)).answer, "on_the_way");
  assert.equal((await ask(net({}, ago(90)), H)).answer, "needs_help");
  assert.equal((await ask(net({}, eth({ ...sent, status: "0x0" })), H)).answer, "not_sent");
  assert.equal((await ask(net({}, eth(null)), H)).answer, "on_the_way");
  assert.equal((await ask(net({}, eth({ ...sent, logs: [] })), H)).answer, "not_bridge");
  const plain = { address: "0x8b1484d57abbe239bb280661377363b03c89caea", topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", "0x" + word(me), "0x" + word(them)], data: "0x" + word(10n ** 18n) };
  assert.match((await ask(net({}, eth({ ...sent, logs: [plain] })), H)).title, /still on Ethereum/);
});

const amount = 7n * 10n ** 18n;
const left = { address: MSG, topics: ["0x3a36e47291f4201faf137fab081d92295bce2d53be2c6ca68ba82c7faa9ce241", "0x" + word(0x800a), "0x" + word(1)], data: "0x" + word(32) + word(56) + "6c0960f9" + me.slice(2) + word(amount) + "0".repeat(16) };
const out = (stage, claimed, proof = { batchNumber: 5, id: 3 }) => net(onAdi({ hash: L2, type: "0x2", from: me, to: them }, { status: "0x1", blockNumber: "0x64", logs: [left], l2ToL1Logs: [{ sender: them }, { sender: MSG }] },
  { zks_getTransactionFinality: { stage }, zks_getFinalityStatus: { lastExecutedBlock: 60 }, zks_getL2ToL1LogProof: (_, i) => (i === 1 ? proof : null), eth_blockNumber: "0x5", eth_getLogs: [{ transactionHash: L2, blockNumber: "0x3", topics: ["0x", "0x", "0x" + word(me)], data: "0x" + word(amount) }] }),
{ eth_call: ({ data }) => "0x" + word(data.startsWith("0x8f31f052") ? (claimed ? 1 : 0) : 0), eth_getBalance: "0x0" });

test("leaving ADI: wait, claim it, or already paid out", async () => {
  assert.equal((await ask(out("committed"))).answer, "proving");
  const r = await ask(out("executed", false));
  assert.deepEqual([r.answer, r.amount, r.wallet], ["claim_it", "7", me]);
  assert.equal((await ask(out("executed", true))).answer, "back_on_ethereum");
  assert.equal((await ask(out("executed", false, null))).answer, "needs_help", "no proof means I don't know, never 'claimed'");
});

test("a wallet: balances, and money nobody claimed", async () => {
  const r = await ask(out("executed", false), me);
  assert.deepEqual([r.answer, r.onAdi, r.unclaimed], ["claim_it", "1", [{ tx: L2, amount: "7" }]]);
  assert.equal((await ask(out("executed", true), me)).answer, "wallet");
  const w = await ask(out("executed", false, null), me);
  assert.deepEqual([w.answer, w.unsure.length], ["wallet", 1]);
});

test("it reads finished blocks once, and keeps what it got when a read fails", async () => {
  const seen = []; let head = 25_000, broken = 10_000;
  const n = { adi: async (...calls) => calls.map(([m, p]) => {
    if (m === "eth_blockNumber") return hex(head);
    const [from, to] = [Number(p[0].fromBlock), Number(p[0].toBlock)];
    assert.ok(to - from < 10_000); seen.push(from);
    if (from === broken) throw new Error("429");
    return [3, 24_900, 26_000].filter((b) => b >= from && b <= to).map((b) => ({ blockNumber: hex(b), transactionHash: "0x" + word(b) }));
  }) };
  const read = async (size = 1) => { seen.length = 0; return (await allWithdrawals(n, size)).map((l) => Number(l.blockNumber)); };
  await assert.rejects(read());
  broken = null;
  assert.deepEqual(await read(), [3, 24_900]);
  assert.deepEqual(seen, [10_000, 20_000], "the first piece was already there");
  head = 31_500;
  assert.deepEqual(await read(), [3, 24_900, 26_000], "new ones show up, nothing twice");
  assert.deepEqual(seen, [20_000, 30_000]);
  await read();
  assert.deepEqual(seen, [30_000]);
});

test("no list of withdrawals: balances yes, but it says what it didn't check", async () => {
  const n = out("executed", false), adiOnly = n.adi;
  n.adi = async (...c) => { if (c.some(([m]) => m === "eth_getLogs")) throw new Error("slow"); return adiOnly(...c); };
  const r = await ask(n, me);
  assert.deepEqual([r.answer, r.onAdi, r.unclaimed], ["wallet", "1", undefined]);
  assert.match(r.why, /couldn't look for ADI you never claimed/);
});

test("when a node is down it says so and nothing else", async () => {
  const down = async () => { throw new Error("429"); };
  for (const q of [L2, me]) for (const n of [{ ...net(), adi: down }, { ...net(), eth: down }]) assert.equal((await ask(n, q)).answer, "unknown");
  assert.equal((await ask(net(), H)).answer, "unknown");
  for (const q of ["", "hello", "0x12", undefined]) assert.equal((await ask(net(), q)).answer, "unknown");
  assert.deepEqual([adi(0), adi(10n ** 19n), adi(1)], ["0", "10", "0.000000000000000001"]);
});
