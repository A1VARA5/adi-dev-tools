import { test } from "node:test";
import assert from "node:assert/strict";
import { switchToADITestnet, switchToADIMainnet } from "../dist/index.js";

async function run(switchTo, error) {
  const calls = [];
  globalThis.window = { ethereum: { request: async ({ method, params }) => {
    calls.push([method, params[0].chainId]);
    if (method === "wallet_switchEthereumChain") throw error;
  } } };
  try { await switchTo(); return { calls }; } catch (e) { return { calls, threw: e }; } finally { delete globalThis.window; }
}
const nets = [[switchToADITestnet, "0x1869F"], [switchToADIMainnet, "0x9024"]];

test("adds the network when the wallet says 4902", async () => {
  for (const [go, id] of nets) assert.deepEqual((await run(go, { code: 4902 })).calls[1], ["wallet_addEthereumChain", id]);
});

test("adds the network when MetaMask wraps 4902 inside -32603", async () => {
  for (const [go, id] of nets) assert.deepEqual((await run(go, { code: -32603, data: { originalError: { code: 4902 } } })).calls[1], ["wallet_addEthereumChain", id]);
});

test("doesn't nag when the person said no, or something else broke", async () => {
  for (const [go] of nets) for (const error of [{ code: 4001 }, { code: -32603 }]) {
    const r = await run(go, error);
    assert.equal(r.calls.length, 1);
    assert.equal(r.threw, error);
  }
});
