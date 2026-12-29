import { test } from "node:test";
import assert from "node:assert/strict";
import { createHardhatRuntimeEnvironment } from "hardhat/hre";
import adi from "../dist/index.js";

const networks = async (user) => (await createHardhatRuntimeEnvironment({ plugins: [adi], networks: user })).config.networks;

test("real Hardhat gets both ADI networks", async () => {
  const n = await networks({});
  assert.equal(await n["adi-testnet"].url.get(), "https://rpc.ab.testnet.adifoundation.ai");
  assert.equal(n["adi-testnet"].chainId, 99999);
  assert.equal(await n["adi-mainnet"].url.get(), "https://rpc.adifoundation.ai");
  assert.equal(n["adi-mainnet"].chainId, 36900);
});

test("keeps your other networks and your key", async () => {
  const n = await networks({ other: { type: "http", url: "http://localhost:1" }, "adi-testnet": { type: "http", url: "http://localhost:2", accounts: ["0x" + "11".repeat(32)] } });
  assert.ok(n.other);
  assert.equal(await n["adi-testnet"].url.get(), "http://localhost:2");
  assert.equal(n["adi-testnet"].accounts.length, 1);
});
