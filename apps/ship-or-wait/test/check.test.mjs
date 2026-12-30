import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { call, checkPayment } from "../lib/check.mjs";
import handler from "../api/mcp.js";

const TX = "0x" + "a".repeat(64), me = "0x" + "11".repeat(20), them = "0x" + "22".repeat(20), USDC = "0x9cb8142aEBBcdc60AF7c97Af897A67A8f3CA71C2";
const word = (x) => "0x" + BigInt(x).toString(16).padStart(64, "0");
const move = (from, to, value, address = USDC) => ({ address, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", word(from), word(to)], data: word(value) });
/** A pretend node. `on` says which network knows the transaction. */
const chain = ({ stage = "executed", status = "0x1", logs = [move(them, me, 5_000_000)], value = "0x0", to = USDC, on = "mainnet", block = "0x64", broken } = {}) => (network) => ({
  async send(method, [a]) {
    if (broken) throw new Error("down");
    const here = network === on;
    return { eth_getTransactionByHash: here ? { hash: TX, from: them, to, value, blockNumber: block } : null, eth_getTransactionReceipt: { status, logs, to },
      zks_getTransactionFinality: { stage }, zks_getFinalityStatus: { lastExecutedBlock: 60 }, eth_getBlockByNumber: { timestamp: "0x6a42b100" }, eth_call: word(6) }[method];
  },
});
const ask = (args, c) => checkPayment({ tx: TX, ...args }, chain(c));

test("ship only when it's final, it's mine and it's enough", async () => {
  const paid = { to: me, amount: "5" };
  assert.equal((await ask(paid)).answer, "ship");
  const wait = await ask(paid, { stage: "committed" });
  assert.deepEqual([wait.answer, wait.blocksLeft], ["wait", 40]);
  assert.equal((await ask(paid, { stage: "pending" })).answer, "wait");
  assert.equal((await ask(paid, { block: null })).answer, "wait");
  assert.equal((await ask({ to: me, amount: "5.000001" })).answer, "no");
  assert.equal((await ask({ to: them, amount: "5" })).answer, "no");
});

test("tricks a cheater would try", async () => {
  const paid = { to: me, amount: "5" };
  assert.equal((await ask(paid, { status: "0x0" })).answer, "no", "failed transaction");
  assert.match((await ask(paid, { status: "0x0" })).why, /bridge/, "a failed bridge deposit can still have arrived");
  assert.equal((await ask(paid, { on: "testnet" })).answer, "no", "play money from testnet");
  assert.equal((await ask(paid, { logs: [move(them, me, 5_000_000, "0x" + "66".repeat(20))] })).answer, "no", "a fake token");
  assert.equal((await ask(paid, { logs: [move(them, me, 5_000_000), move(me, them, 4_000_000)] })).answer, "no", "money that went straight back");
  assert.equal((await ask(paid, { logs: [] })).answer, "no", "no payment in it at all");
});

test("it never says ship when it didn't check the money", async () => {
  assert.equal((await ask({})).answer, "final_but_unchecked");
  assert.equal((await ask({ to: me })).answer, "final_but_unchecked");
  assert.equal((await ask({ to: me, amount: "5" }, { broken: true })).answer, "unknown");
  const lost = await checkPayment({ tx: TX }, () => ({ send: async () => null }));
  assert.equal(lost.answer, "unknown", "a node that's behind hasn't seen it either, so that's not a no");
  assert.doesNotMatch(lost.why, /never/);
  for (const bad of [{ tx: "0x12" }, { tx: TX, to: "me" }, { tx: TX, to: me, amount: "-5" }, { tx: TX, to: me, amount: "0" }, { tx: TX, to: me, amount: "5.0000001" }]) assert.equal((await checkPayment(bad, chain())).answer, "unknown", JSON.stringify(bad));
});

test("plain ADI works too", async () => {
  const c = { value: "0x" + (15n * 10n ** 17n).toString(16), to: me, logs: [] };
  assert.equal((await ask({ to: me, amount: "1.5", token: "ADI" }, c)).answer, "ship");
  assert.equal((await ask({ to: me, amount: "1.6", token: "ADI" }, c)).answer, "no");
});

test("another AI can connect to it and use it", async () => {
  const server = createServer(handler).listen(0);
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name), ["check_payment", "where_is_my_adi"]);
  const r = await client.callTool({ name: "check_payment", arguments: { tx: "nonsense" } });
  assert.equal(r.structuredContent.answer, "unknown");
  const w = await client.callTool({ name: "where_is_my_adi", arguments: { query: "nonsense" } });
  assert.equal(w.structuredContent.answer, "unknown");
  await client.close();
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{oops" })).status, 400);
  server.close();
});

test("it says who paid and when, so nobody can show you somebody else's payment", async () => {
  const r = await ask({ to: me, amount: "5" });
  assert.deepEqual([r.from, r.at], [[them], new Date(0x6a42b100 * 1000).toISOString()]);
  assert.match(r.why, /for one order only/);
  assert.doesNotMatch(r.why, /nobody can take it back/, "executed isn't the last word on Ethereum, finalized is");
  const other = "0x" + "33".repeat(20);
  assert.deepEqual((await ask({ to: me, amount: "5" }, { logs: [move(other, me, 5_000_000)] })).from, [other], "the wallet the money came from, not the one that sent the transaction");
});

test("an answer without a result is a broken node, not an empty one", async () => {
  const server = createServer((q, s) => s.end('{"jsonrpc":"2.0","id":1}')).listen(0);
  await new Promise((r) => server.once("listening", r));
  await assert.rejects(call(`http://127.0.0.1:${server.address().port}`, "eth_getTransactionByHash", [TX]), /half an answer/);
  server.close();
});
