// Runs the whole thing on a local chain: real contract, real server, real signatures.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { ContractFactory, JsonRpcProvider, Wallet, Signature } from "ethers";
import { compile } from "../compile.mjs";
import { start } from "../server.mjs";

const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Hardhat's public test key
const RPC = 18545, PROXY = 18546, WEB = 18547;
const shopAddress = Wallet.createRandom().address;
let node, proxy, server, token, provider, relayer, stage = "pending";
const api = async (method, path, body) => { const r = await fetch(`http://127.0.0.1:${WEB}${path}`, { method, body: body && JSON.stringify(body) }); return { code: r.status, ...(await r.json()) }; };

before(async () => {
  node = spawn(process.execPath, ["node_modules/hardhat/dist/src/cli.js", "node", "--port", String(RPC)], { stdio: "ignore" });
  // A local chain has no Ethereum behind it, so this stands in for ADI's finality method.
  proxy = createServer(async (q, s) => {
    let raw = ""; for await (const c of q) raw += c;
    const answer = async (m) => m.method === "zks_getTransactionFinality" ? { jsonrpc: "2.0", id: m.id, result: { stage, blockNumber: 1, batchNumber: 1 } }
      : (await fetch(`http://127.0.0.1:${RPC}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(m) })).json();
    const b = JSON.parse(raw);
    s.end(JSON.stringify(Array.isArray(b) ? await Promise.all(b.map(answer)) : await answer(b)));
  }).listen(PROXY);
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${RPC}`); break; } catch (e) { if (i > 80) throw e; await new Promise((r) => setTimeout(r, 250)); } }
  provider = new JsonRpcProvider(`http://127.0.0.1:${PROXY}`, undefined, { cacheTimeout: -1, pollingInterval: 100 });
  relayer = new Wallet(KEY, provider);
  const { abi, bytecode } = compile("TestDollar");
  token = await new ContractFactory(abi, bytecode, relayer).deploy();
  await token.waitForDeployment();
  server = await start({ relayer, tokenAddress: await token.getAddress(), shopAddress, port: WEB, perMinute: 1000, testMoney: true, net: { name: "local", chainId: 31337, chainIdHex: "0x7a69", rpcUrl: "", explorerUrl: "" } });
});
after(() => { node?.kill(); proxy?.close(); server?.close(); provider?.destroy(); });

async function buyer(money = true) {
  const w = Wallet.createRandom();
  if (money) assert.equal((await api("POST", "/test-money", { address: w.address })).code, 200);
  return w;
}
const sign = (w, s, change = {}) => w.signTypedData(s.domain, s.types, { ...s.message, ...change });

test("a wallet with zero ADI buys something, and it's only final when Ethereum says so", async () => {
  const w = await buyer();
  const order = await api("POST", "/order", { item: "sticker", from: w.address });
  const paid = await api("POST", "/pay", { id: order.id, from: w.address, signature: await sign(w, order.sign) });
  assert.equal(paid.status, "paid", JSON.stringify(paid));
  assert.equal(await token.balanceOf(shopAddress), 1_000_000n);
  assert.equal(await token.balanceOf(w.address), 4_000_000n);
  assert.equal(await provider.getBalance(w.address), 0n);
  assert.equal(await provider.getTransactionCount(w.address), 0);
  stage = "committed"; assert.equal((await api("GET", `/order?id=${order.id}`)).status, "paid");
  stage = "executed"; assert.equal((await api("GET", `/order?id=${order.id}`)).status, "final");
  stage = "pending";
  const again = await api("POST", "/pay", { id: order.id, from: w.address, signature: await sign(w, order.sign) });
  assert.equal(again.code, 400);
});

test("bad payments are refused and cost the shop nothing", async () => {
  const w = await buyer(), poor = await buyer(false);
  const sent = await provider.getTransactionCount(relayer.address);
  for (const [who, change] of [[w, { value: "1" }], [w, { to: w.address }], [w, { validBefore: 1 }], [poor, {}]]) {
    const o = await api("POST", "/order", { item: "sticker", from: who.address });
    const r = await api("POST", "/pay", { id: o.id, from: who.address, signature: await sign(who, o.sign, change) });
    assert.equal(r.code, 400, JSON.stringify(change));
    assert.equal((await api("GET", `/order?id=${o.id}`)).status, "waiting");
  }
  for (const b of [{ id: "x", from: w.address, signature: "0x" }, { id: "__proto__" }, {}]) assert.equal((await api("POST", "/pay", b)).code, 400);
  assert.equal((await api("POST", "/order", { item: "constructor", from: w.address })).code, 400);
  assert.equal(await provider.getTransactionCount(relayer.address), sent);
});

const deliver = async (s, m, sig) => { const v = Signature.from(sig); return (await token.transferWithAuthorization(m.from, m.to, m.value, m.validAfter, m.validBefore, m.nonce, v.v, v.r, v.s)).wait(); };

test("somebody else delivers the payment first: it still counts", async () => {
  const w = await buyer();
  const o = await api("POST", "/order", { item: "sticker", from: w.address });
  const signature = await sign(w, o.sign);
  await deliver(o.sign, o.sign.message, signature);
  assert.equal((await api("POST", "/pay", { id: o.id, from: w.address, signature })).status, "paid");
});

test("using up the order's nonce with a tiny payment doesn't count", async () => {
  const w = await buyer();
  const o = await api("POST", "/order", { item: "sticker", from: w.address });
  const m = { ...o.sign.message, value: "1" };
  await deliver(o.sign, m, await sign(w, o.sign, { value: "1" }));
  assert.equal((await api("POST", "/pay", { id: o.id, from: w.address, signature: await sign(w, o.sign) })).code, 400);
});

test("ten people at once, and the same order five times at once", async () => {
  const people = await Promise.all(Array.from({ length: 10 }, () => buyer()));
  const start = await token.balanceOf(shopAddress);
  const r = await Promise.all(people.map(async (w) => { const o = await api("POST", "/order", { item: "sticker", from: w.address }); return api("POST", "/pay", { id: o.id, from: w.address, signature: await sign(w, o.sign) }); }));
  assert.ok(r.every((x) => x.status === "paid"), JSON.stringify(r));
  assert.equal((await token.balanceOf(shopAddress)) - start, 10_000_000n);
  const w = people[0], o = await api("POST", "/order", { item: "sticker", from: w.address }), signature = await sign(w, o.sign);
  const five = await Promise.all(Array.from({ length: 5 }, () => api("POST", "/pay", { id: o.id, from: w.address, signature })));
  assert.equal(five.filter((x) => x.status === "paid").length, 1);
});
