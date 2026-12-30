import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEther, ZeroHash } from "ethers";
import { chain, deploy, example, refused, send, template } from "../chain.mjs";

test("voting: one wallet, one vote, and only the owner closes it", async () => {
  const { people: [owner, a, b] } = await chain();
  const v = await deploy(template("MyPoll", "contracts/Templates.sol"), owner, "Lunch", ["Pizza", "Soup"]);
  await send(v, a, "vote", 1);
  assert.equal(await refused(v, a, "vote", 0), "AlreadyVoted");
  assert.equal(await refused(v, b, "vote", 2), "InvalidProposal");
  assert.deepEqual([...(await v.winningProposal())], [1n, "Soup", 1n]);
  assert.equal(await refused(v, a, "closeVoting"), "Unauthorized");
  await send(v, owner, "closeVoting");
  assert.equal(await refused(v, b, "vote", 0), "VotingNotActive");
});

test("faucet: wait your turn, and only the owner takes the rest", async () => {
  const { people: [owner, a], later } = await chain();
  const f = await deploy(template("ADIFaucet"), owner, parseEther("1"), 86_400);
  assert.equal(await refused(f, a, "drip"), "InsufficientFaucetBalance");
  await (await owner.sendTransaction({ to: await f.getAddress(), value: parseEther("5") })).wait();
  await send(f, a, "drip");
  assert.equal(await refused(f, a, "drip"), "CooldownActive");
  await later(86_401);
  assert.equal(await refused(f, a, "drip"), "");
  assert.equal(await refused(f, a, "withdraw"), "Unauthorized");
});

test("faucet: a second wallet gets a second drip, so don't fill it with real money", async () => {
  const { people: [owner, a, b] } = await chain();
  const f = await deploy(template("ADIFaucet"), owner, 1, 86_400);
  await (await owner.sendTransaction({ to: await f.getAddress(), value: 2 })).wait();
  await send(f, a, "drip"); await send(f, b, "drip");
  assert.equal(await f.runner.provider.getBalance(await f.getAddress()), 0n);
});

test("paymaster: it pays for nobody until you say who", async () => {
  const { people: [owner, entryPoint, user] } = await chain();
  const p = await deploy(template("ADIPaymaster"), owner, entryPoint.address);
  const op = { sender: user.address, nonce: 0, initCode: "0x", callData: "0x", accountGasLimits: ZeroHash, preVerificationGas: 0, gasFees: ZeroHash, paymasterAndData: "0x", signature: "0x" };
  const ask = (who = entryPoint) => refused(p, who, "validatePaymasterUserOp", op, ZeroHash, 0);
  assert.equal(await ask(), "SenderNotAllowed");
  assert.equal(await refused(p, user, "allowSender", user.address, true), "Unauthorized");
  await send(p, owner, "allowSender", user.address, true);
  assert.equal(await ask(), "");
  assert.equal(await ask(user), "NotEntryPoint");
});

test("paymaster: ADI sent straight to it goes into its deposit, it doesn't get stuck", async () => {
  const { people: [owner] } = await chain();
  const e = await deploy(template("FakeEntryPoint", "contracts/Templates.sol"), owner);
  const p = await deploy(template("ADIPaymaster"), owner, await e.getAddress());
  await (await owner.sendTransaction({ to: await p.getAddress(), value: 7 })).wait();
  assert.equal(await e.deposits(await p.getAddress()), 7n);
});

test("the wiki only names functions that exist", () => {
  const wiki = readFileSync(new URL("../../../wiki/Contracts-Reference.md", import.meta.url), "utf8");
  for (const [, name, text] of wiki.matchAll(/### (ADI\w+)\.sol\r?\n([^]*?)(?=\n###|\n---)/g)) {
    const abi = template(name).abi, args = (x) => x.inputs.map((i) => i.type).join();
    const wrote = (list) => list.split(",").filter((s) => s.trim()).map((s) => s.trim().split(/\s+/)[0].replace("payable", "")).join();
    for (const [, f, list] of text.matchAll(/(?:function (\w+)|constructor)\(([^)]*)\)/g)) assert.ok(abi.some((x) => (f ? x.name === f : x.type === "constructor") && args(x) === wrote(list)), `${name}.${f ?? "constructor"}(${list})`);
  }
});

test("token: only the owner prints more, and nobody spends what isn't theirs", async () => {
  const { people: [owner, a, b] } = await chain();
  const t = await deploy(template("ADIToken"), owner, "Test", "TST", 100);
  assert.equal(await refused(t, a, "mint", a.address, 1), "Unauthorized");
  assert.equal(await refused(t, a, "transferFrom", owner.address, a.address, 1), "InsufficientAllowance");
  await send(t, owner, "approve", a.address, 5);
  await send(t, a, "transferFrom", owner.address, b.address, 5);
  assert.equal(await refused(t, a, "transferFrom", owner.address, b.address, 1), "InsufficientAllowance");
  assert.equal(await refused(t, b, "transfer", a.address, 6), "InsufficientBalance");
  await send(t, b, "burn", 5);
  assert.equal(await t.totalSupply(), parseEther("100") - 5n);
});

const NFTS = { ADINFT: () => template("ADINFT"), "nft-mint example": () => example("examples/nft-mint/src/NFT.sol", "NFT") };
for (const [name, get] of Object.entries(NFTS)) {
  const setup = async () => {
    const { people: [owner, a, b, c] } = await chain();
    const n = await deploy(get(), owner, "Cats", "CAT", "https://example.com/", 3, 0);
    await send(n, a, "mint"); await send(n, b, "mint");
    return { n, owner, a, b, c };
  };
  test(`${name}: you can't move an NFT "from" somebody who doesn't have it`, async () => {
    const { n, a, b } = await setup();
    assert.notEqual(await refused(n, a, "transferFrom", b.address, a.address, 1), "", "a owns number 1, b doesn't");
    assert.deepEqual([await n.balanceOf(a.address), await n.balanceOf(b.address)], [1n, 1n]);
  });
  test(`${name}: strangers can't take one, and the old owner's permission is gone after a sale`, async () => {
    const { n, owner, a, b, c } = await setup();
    assert.equal(await refused(n, b, "transferFrom", a.address, b.address, 1), "NotOwnerNorApproved");
    await send(n, a, "approve", b.address, 1);
    await send(n, b, "transferFrom", a.address, c.address, 1);
    assert.equal(await refused(n, b, "transferFrom", c.address, b.address, 1), "NotOwnerNorApproved");
    for (const [f, ...args] of [["mintTo", b.address, 1], ["withdraw"], ["setMintPrice", 1]]) assert.equal(await refused(n, b, f, ...args), "Unauthorized");
    await send(n, owner, "mintTo", c.address, 1);
    assert.equal(await refused(n, b, "mint"), "MaxSupplyReached");
  });
  test(`${name}: a safe transfer doesn't lose it in a contract that can't hold NFTs`, async () => {
    const { n, a, c } = await setup(), at = await n.getAddress(), safe = "safeTransferFrom(address,address,uint256)";
    assert.equal(await refused(n, a, safe, a.address, at, 1), "ReceiverCantHoldNFTs");
    assert.equal(await refused(n, a, safe, a.address, c.address, 1), "");
    assert.equal(await refused(n, a, "safeTransferFrom(address,address,uint256,bytes)", a.address, c.address, 1, "0x"), "");
  });
  test(`${name}: wallets and explorers can see that it's an NFT`, async () => {
    const { n } = await setup();
    assert.deepEqual(await Promise.all(["0x01ffc9a7", "0x80ac58cd", "0x5b5e139f", "0xffffffff"].map((i) => n.supportsInterface(i))), [true, true, true, false]);
  });
}

test("the starter's voting counts right and stops a second vote", async () => {
  const { people: [owner, a] } = await chain();
  const v = await deploy(example("packages/create-adi-app/templates/hardhat/contracts/Voting.sol", "Voting"), owner, "Lunch", ["Pizza", "Soup"]);
  await send(v, a, "vote", 1);
  assert.equal(await refused(v, a, "vote", 0), "AlreadyVoted");
  assert.deepEqual([...(await v.getAllProposals())[1]], [0n, 1n]);
});
