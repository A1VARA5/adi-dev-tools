import { test } from "node:test";
import assert from "node:assert/strict";
import { getADISigner } from "../dist/index.js";

const me = "0x" + "11".repeat(20);
async function on(chainId, ...args) {
  globalThis.window = { ethereum: { request: async ({ method }) => (method === "eth_chainId" ? "0x" + chainId.toString(16) : [me]) } };
  try { return (await getADISigner(...args)).address; } finally { delete globalThis.window; }
}

test("gives a signer on ADI", async () => {
  for (const id of [36900, 99999]) assert.equal(BigInt(await on(id)), BigInt(me));
  assert.equal(BigInt(await on(36900, "mainnet")), BigInt(me));
});
test("a wallet on Ethereum gets no signer, or it would pay real ETH", async () => {
  await assert.rejects(on(1), /chain 1, not on ADI/);
  await assert.rejects(on(1, "testnet"), /chain 1/);
});
test("mainnet isn't testnet", async () => {
  await assert.rejects(on(36900, "testnet"), /99999/);
  await assert.rejects(on(99999, "mainnet"), /36900/);
});
