import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { id, toBeHex, zeroPadValue } from "ethers";
import { round, deliver, isGenuine } from "../watch.mjs";

const to = "0x" + "22".repeat(20), from = "0x" + "11".repeat(20), token = "0x" + "33".repeat(20);
const log = (block, n, value = 5) => ({ block, transactionHash: "0x" + n.toString(16).padStart(64, "0"), logIndex: "0x0", blockNumber: toBeHex(block), topics: [id("Transfer(address,address,uint256)"), zeroPadValue(from, 32), zeroPadValue(to, 32)], data: zeroPadValue(toBeHex(value), 32) });
function chain() {
  const c = { sealed: 100, executed: 90, logs: [], widest: 0 };
  c.send = async (m, [f]) => {
    if (m === "zks_getFinalityStatus") return { lastSealedBlock: c.sealed, lastExecutedBlock: c.executed };
    const [a, b] = [Number(f.fromBlock), Number(f.toBlock)];
    c.widest = Math.max(c.widest, b - a + 1);
    return c.logs.filter((l) => l.block >= a && l.block <= b);
  };
  return c;
}
const watcher = (c) => { const w = { token, to, state: {}, seen: [], final: [], onSeen: (p) => w.seen.push(p.tx.at(-1)), onFinal: (p) => { w.final.push(p.tx.at(-1)); } }; w.round = () => round(c, w); return w; };

test("seen first, final only after Ethereum has it, and only once", async () => {
  const c = chain(), w = watcher(c);
  await w.round();
  c.logs.push(log(105, 1)); c.sealed = 110;
  await w.round();
  assert.deepEqual([w.seen, w.final], [["1"], []]);
  c.executed = 104; await w.round();
  assert.deepEqual(w.final, []);
  c.executed = 105; await w.round(); await w.round();
  assert.deepEqual([w.seen, w.final], [["1"], ["1"]]);
});

test("a payment that vanished before it was final is never called final", async () => {
  const c = chain(), w = watcher(c);
  await w.round();
  c.logs.push(log(105, 1)); c.sealed = 110; await w.round();
  c.logs = [log(106, 2)]; c.executed = 110; await w.round();
  assert.deepEqual(w.final, ["2"]);
});

test("if the shop is down it tries again, and nothing gets lost", async () => {
  const c = chain(), w = watcher(c);
  await w.round();
  c.logs.push(log(101, 1), log(102, 2)); c.sealed = c.executed = 110;
  const good = w.onFinal; let down = true;
  w.onFinal = (p) => { if (down && p.tx.endsWith("2")) throw new Error("shop is down"); good(p); };
  await assert.rejects(w.round());
  down = false; await w.round();
  assert.deepEqual([...new Set(w.final)], ["1", "2"]);
});

test("a long break is caught up in pieces the node accepts", async () => {
  const c = chain(), w = watcher(c);
  await w.round();
  c.logs.push(log(20_000, 1), log(39_999, 2)); c.sealed = c.executed = 40_000;
  await w.round();
  assert.deepEqual(w.final, ["1", "2"]);
  assert.ok(c.widest <= 10_000);
});

test("the shop can tell a real webhook from a fake one", async () => {
  const secret = "s".repeat(32); let got;
  const shop = createServer(async (q, s) => { let b = ""; for await (const x of q) b += x; got = { headers: q.headers, body: b }; s.writeHead(got.body.includes('"9"') ? 500 : 200).end(); }).listen(0);
  await new Promise((r) => shop.once("listening", r));
  const url = `http://127.0.0.1:${shop.address().port}`;
  await deliver(url, secret, { id: "a:0", amount: "5" });
  assert.equal(JSON.parse(got.body).event, "payment.final");
  assert.ok(isGenuine(secret, got.headers, got.body));
  assert.ok(!isGenuine(secret, got.headers, got.body.replace('"5"', '"500"')));
  assert.ok(!isGenuine("x".repeat(32), got.headers, got.body));
  assert.ok(!isGenuine(secret, got.headers, got.body, Date.now() / 1000 + 600));
  assert.ok(!isGenuine(secret, {}, got.body));
  await assert.rejects(deliver(url, secret, { id: "9" }), /500/);
  shop.close();
});

test("somebody sending 0 isn't a payment", async () => {
  const c = chain(), w = watcher(c);
  await w.round();
  c.logs.push(log(105, 1, 0), log(105, 2)); c.sealed = c.executed = 110;
  await w.round();
  assert.deepEqual([w.seen, w.final], [["2"], ["2"]]);
});
