import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, ZeroAddress, getAddress } from "ethers";
import { parseDelegation, getDelegate, checkAuthorizations, isFinal } from "../dist/index.js";

const DELEGATE = getAddress("0x917c0e0cb7f2ff0d0e2785c05e04d26cf5157932");
const DESIGNATOR = "0xef0100" + DELEGATE.slice(2).toLowerCase();
const wallet = Wallet.createRandom();
const other = Wallet.createRandom();
const hex = (n) => "0x" + BigInt(n).toString(16);

async function chain({ from = other.address, txNonce = 5, nonce = 0, count = 0, code = "0x", chainId = 99999, address = DELEGATE, breakIt = false }) {
  const a = await wallet.authorize({ address, nonce, chainId });
  const strip = (h) => "0x" + h.slice(2).replace(/^0+/, ""); // nodes drop leading zeros
  const calls = {
    eth_chainId: () => hex(99999),
    eth_getTransactionByHash: () => ({
      from, nonce: hex(txNonce), blockNumber: "0x64",
      authorizationList: [{ address, nonce: hex(nonce), chainId: hex(chainId), yParity: hex(a.signature.yParity), r: breakIt ? "0x0" : strip(a.signature.r), s: strip(a.signature.s) }],
    }),
    eth_getCode: ([who, block]) => (who === wallet.address && block === "0x64" ? code : "0x"),
    eth_getTransactionCount: ([, block]) => { assert.equal(block, "0x63"); return hex(count); },
  };
  return { send: async (m, p) => calls[m](p) };
}

test("reads the delegate out of a wallet's code", () => {
  assert.equal(parseDelegation(DESIGNATOR), DELEGATE);
  assert.equal(parseDelegation("0x"), null);
  assert.equal(parseDelegation("0x6080604052"), null);
  assert.equal(parseDelegation(DESIGNATOR + "00"), null);
});

test("getDelegate asks for the right block", async () => {
  const rpc = { send: async (m, p) => (assert.deepEqual([m, p], ["eth_getCode", [wallet.address, "0x1"]]), DESIGNATOR) };
  assert.equal(await getDelegate(rpc, wallet.address, "0x1"), DELEGATE);
});

test("applied delegation", async () => {
  const [r] = await checkAuthorizations(await chain({ code: DESIGNATOR }), "0x1");
  assert.deepEqual(r, { authority: wallet.address, delegate: DELEGATE, applied: true });
});

test("skipped: somebody else sent it with an old nonce", async () => {
  const [r] = await checkAuthorizations(await chain({ nonce: 1, count: 3 }), "0x1");
  assert.equal(r.applied, false);
  assert.equal(r.reason, "it was signed with nonce 1, the wallet needed 3");
});

test("skipped: sending it yourself needs your nonce plus one", async () => {
  const [r] = await checkAuthorizations(await chain({ from: wallet.address, txNonce: 0, nonce: 0 }), "0x1");
  assert.equal(r.reason, "it was signed with nonce 0, the wallet needed 1");
});

test("skipped: signed for another chain", async () => {
  const [r] = await checkAuthorizations(await chain({ chainId: 1 }), "0x1");
  assert.match(r.reason, /chain 1, this is 99999/);
});

test("skipped for a reason we can't see: says nothing instead of guessing", async () => {
  const [r] = await checkAuthorizations(await chain({ nonce: 2, count: 2 }), "0x1");
  assert.equal(r.applied, false);
  assert.equal(r.reason, undefined);
});

test("broken signature", async () => {
  const [r] = await checkAuthorizations(await chain({ breakIt: true }), "0x1");
  assert.equal(r.authority, null);
});

test("clearing a delegation counts when the code is gone", async () => {
  assert.equal((await checkAuthorizations(await chain({ address: ZeroAddress, code: "0x" }), "0x1"))[0].applied, true);
  assert.equal((await checkAuthorizations(await chain({ address: ZeroAddress, code: DESIGNATOR }), "0x1"))[0].applied, false);
});

test("only executed is final", async () => {
  const at = (stage) => ({ send: async () => stage && { stage, blockNumber: 1, batchNumber: null } });
  assert.equal(await isFinal(at("executed"), "0x"), true);
  assert.equal(await isFinal(at("committed"), "0x"), false);
  assert.equal(await isFinal(at("pending"), "0x"), false);
  assert.equal(await isFinal(at(null), "0x"), false);
});
