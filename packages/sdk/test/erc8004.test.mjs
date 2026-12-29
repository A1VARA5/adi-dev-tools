import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface, id } from "ethers";
import * as sdk from "../dist/index.js";

test("the ERC-8004 ABIs encode the calls people need", () => {
  const i = new Interface(sdk.ERC8004_IDENTITY_ABI);
  assert.equal(i.encodeFunctionData("register(string)", ["ipfs://x"]).slice(0, 10), id("register(string)").slice(0, 10));
  assert.ok(i.getFunction("ownerOf"));
  assert.ok(i.getEvent("Registered"));
  const r = new Interface(sdk.ERC8004_REPUTATION_ABI);
  assert.equal(r.getFunction("giveFeedback").inputs.length, 8);
  const v = new Interface(sdk.ERC8004_VALIDATION_ABI);
  assert.ok(v.getFunction("validationRequest") && v.getFunction("getValidationStatus"));
});

test("leaves out what only the registry's owner can call", () => {
  for (const abi of [sdk.ERC8004_IDENTITY_ABI, sdk.ERC8004_REPUTATION_ABI, sdk.ERC8004_VALIDATION_ABI])
    for (const n of ["initialize", "upgradeToAndCall", "transferOwnership", "renounceOwnership"]) assert.ok(!abi.some((x) => x.name === n), n);
});
