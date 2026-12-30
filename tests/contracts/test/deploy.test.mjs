// The starter's deploy script against a node that behaves badly. Nothing here touches ADI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { Transaction } from "ethers";

const here = fileURLToPath(new URL("..", import.meta.url));
const source = readFileSync(new URL("../../../packages/create-adi-app/templates/hardhat/deploy.mjs", import.meta.url), "utf8");

/** node: "ok", "drops" (takes the transaction, never answers), "loses" (same, and it never shows up) or "reverts" */
async function run(mode, args = [], env = {}) {
  const sent = [];
  const answers = {
    eth_chainId: () => "0x1869f", eth_blockNumber: () => "0x5", eth_getTransactionCount: () => "0x0", eth_estimateGas: () => "0x186a0", eth_gasPrice: () => "0x3b9aca00", eth_maxPriorityFeePerGas: () => "0x1",
    eth_getBalance: () => "0xde0b6b3a7640000", eth_getBlockByNumber: () => ({ number: "0x5", hash: "0x" + "11".repeat(32), parentHash: "0x" + "22".repeat(32), timestamp: "0x1", nonce: "0x0000000000000000", difficulty: "0x0", gasLimit: "0x5f5e100", gasUsed: "0x0", miner: "0x" + "00".repeat(20), extraData: "0x", baseFeePerGas: "0x3b9aca00", transactions: [] }),
    eth_getTransactionReceipt: ([hash]) => (mode === "loses" ? null : { transactionHash: hash, transactionIndex: "0x0", blockNumber: "0x5", blockHash: "0x" + "11".repeat(32), from: "0x" + "33".repeat(20), to: null, contractAddress: null, cumulativeGasUsed: "0x1", gasUsed: "0x1", effectiveGasPrice: "0x1", logs: [], logsBloom: "0x" + "00".repeat(256), type: "0x2", status: mode === "reverts" ? "0x0" : "0x1" }),
  };
  const server = createServer(async (q, s) => {
    let raw = ""; for await (const c of q) raw += c;
    const body = JSON.parse(raw), out = [];
    for (const { id, method, params } of [].concat(body)) {
      if (method === "eth_sendRawTransaction") { sent.push(Transaction.from(params[0])); if (mode === "drops" || mode === "loses") return q.socket.destroy(); }
      out.push({ jsonrpc: "2.0", id, result: method === "eth_sendRawTransaction" ? sent.at(-1).hash : answers[method]?.(params) ?? null });
    }
    s.setHeader("content-type", "application/json"); s.end(JSON.stringify(Array.isArray(body) ? out : out[0]));
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const dir = mkdtempSync(here + "tmp-");
  try {
    writeFileSync(`${dir}/deploy.mjs`, source.replaceAll(/"https:\/\/rpc\.[^"]+"/g, `"http://127.0.0.1:${server.address().port}"`).replace("WAIT = 120_000", "WAIT = 2_000"));
    writeFileSync(`${dir}/.env`, `TESTNET_PRIVATE_KEY=ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80\r\n${env.file ?? ""}`);
    for (const c of ["Counter", "Voting"]) { mkdirSync(`${dir}/artifacts/contracts/${c}.sol`, { recursive: true }); writeFileSync(`${dir}/artifacts/contracts/${c}.sol/${c}.json`, JSON.stringify({ abi: [], bytecode: "0x00" })); }
    const child = spawn(process.execPath, ["deploy.mjs", ...args], { cwd: dir, env: { ...process.env, CONTRACT: undefined, NETWORK: undefined, ...env.set } });
    let text = ""; child.stdout.on("data", (d) => (text += d)); child.stderr.on("data", (d) => (text += d));
    const code = await new Promise((r) => child.on("close", r));
    return { code, text, sent };
  } finally { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); }
}

test("it deploys once, with room in the gas and no tip", async () => {
  const { code, text, sent } = await run("ok");
  assert.equal(code, 0, text);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].type, sent[0].gasLimit, sent[0].maxPriorityFeePerGas, sent[0].chainId], [2, 120_000n, 0n, 99999n]);
  assert.match(text, /deployed to: 0x/);
});
test("the node takes it and the answer gets lost: it looks for it instead of failing", async () => {
  const { code, text, sent } = await run("drops");
  assert.equal(code, 0, text);
  assert.equal(sent.length, 1);
});
test("it never shows up: you get the hash and 'don't deploy again'", async () => {
  const { code, text, sent } = await run("loses");
  assert.equal(code, 1);
  assert.match(text, /I don't know if it worked/);
  assert.ok(text.includes(sent[0].hash));
});
test("it's in a block but it failed", async () => {
  const { code, text } = await run("reverts");
  assert.equal(code, 1);
  assert.match(text, /Nothing got deployed/);
});
test("plan never sends anything, also when npm eats the two dashes", async () => {
  for (const [args, set] of [[["--plan"]], [["Voting", "plan"]], [["Voting"], { npm_config_plan: "true" }]]) {
    const { code, sent } = await run("ok", args, { set });
    assert.deepEqual([code, sent.length], [0, 0], args.join(" "));
  }
});
test("CONTRACT in .env still counts", async () => {
  assert.match((await run("ok", ["--plan"], { file: "CONTRACT=Voting\r\n" })).text, /"Voting"/);
});
