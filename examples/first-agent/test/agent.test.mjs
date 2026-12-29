// Copies ADI's real registry contract onto a local chain, so registering is tested without spending ADI.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { JsonRpcProvider, Wallet, keccak256 } from "ethers";
import { ERC8004_REGISTRIES, getADIProvider } from "@adi-devtools/sdk";
import { servePage } from "../page.mjs";
import { check, count, register, rehearse, toUri, who } from "../agent.mjs";

const template = JSON.parse(readFileSync(new URL("../agent.json", import.meta.url)));
const good = { ...template, name: "Weather bot", image: "https://weather.adi/a.png", services: [{ name: "MCP", endpoint: "https://weather.adi/mcp" }] };
const PORT = 18555, SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
let node, chain, wallet;

before(async () => {
  node = spawn(process.execPath, ["node_modules/hardhat/dist/src/cli.js", "node", "--port", String(PORT)], { stdio: "ignore" });
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${PORT}`); break; } catch (e) { if (i > 80) throw e; await new Promise((r) => setTimeout(r, 250)); } }
  chain = new JsonRpcProvider(`http://127.0.0.1:${PORT}`, undefined, { cacheTimeout: -1, pollingInterval: 100 });
  const adi = getADIProvider("mainnet"), proxy = ERC8004_REGISTRIES.identity;
  const slot = await adi.getStorage(proxy, SLOT), impl = "0x" + slot.slice(26);
  for (const a of [proxy, impl]) await chain.send("hardhat_setCode", [a, await adi.getCode(a)]);
  await chain.send("hardhat_setStorageAt", [proxy, SLOT, slot]);
  wallet = new Wallet("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", chain); // Hardhat's public test key
});
after(() => { node?.kill(); chain?.destroy(); });

test("a good file passes, and each mistake gets caught", () => {
  assert.deepEqual(check(good), { errors: [], notes: [] });
  assert.ok(check(template).errors.some((e) => /example text/.test(e)));
  for (const [change, says] of [[{ type: "agent" }, /type/], [{ name: " " }, /name/], [{ image: "a.png" }, /image/], [{ services: {} }, /list/], [{ services: [{ name: "MCP" }] }, /endpoint/],
    [{ services: [{ name: "MCP", endpoint: "http://weather.adi" }] }, /https/], [{ services: [{ name: "MCP", endpoint: "https://localhost:3000" }] }, /own computer/], [{ apiKey: "x" }, /key or a password/], [{ note: "0x" + "ab".repeat(32) }, /key or a password/]])
    assert.ok(check({ ...good, ...change }).errors.some((e) => says.test(e)), JSON.stringify(change));
  for (const x of [null, [], "x"]) assert.equal(check(x).errors.length, 1);
});

test("rehearse, register, read it back, count it", async () => {
  assert.equal(await who(chain, 0), null);
  assert.equal(await count(chain, 0), 0);
  const plan = await rehearse(chain, toUri(good));
  assert.equal(plan.id, 0n);
  assert.ok(plan.cost > 0n);
  assert.equal(await who(chain, 0), null, "rehearsing must not register anything");
  assert.equal((await register(wallet, toUri(good))).id, plan.id);
  const a = await who(chain, 0);
  assert.equal(a.owner, wallet.address);
  assert.deepEqual(a.file, good);
  assert.equal(await count(chain, 0), 1);
});

test("a stranger's broken or hosted file doesn't break anything", async () => {
  const broken = await register(wallet, "data:application/json;base64,bm90IGpzb24=");
  assert.match((await who(chain, broken.id)).problem, /isn't readable/);
  const hosted = await register(wallet, "https://weather.adi/agent.json");
  assert.match((await who(chain, hosted.id)).problem, /hosted/);
});

test("the page hands the wallet the right transaction and finds the new agent", async () => {
  const { url, server } = await servePage({ provider: chain, uri: toUri(good), file: good, port: 0 });
  const get = async (p) => (await fetch(url + p)).json();
  const plan = await get(`plan?from=${wallet.address}`);
  assert.equal(plan.tx.to, ERC8004_REGISTRIES.identity);
  assert.equal(plan.enough, true);
  assert.equal((await get(`plan?from=${Wallet.createRandom().address}`)).enough, false);
  assert.equal((await get(`result?tx=${keccak256("0x01")}&from=${wallet.address}`)).waiting, true);
  const sent = await (await wallet.sendTransaction({ to: plan.tx.to, data: plan.tx.data })).wait();
  const done = await get(`result?tx=${sent.hash}&from=${wallet.address}`);
  assert.equal(done.id, plan.id);
  assert.deepEqual((await who(chain, done.id)).file, good);
  server.close();
});
