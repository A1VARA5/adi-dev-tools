import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEther } from "ethers";
import { compile } from "../compile.mjs";
import { ABI, BYTECODE } from "../public/contract.js";
import { cast, connect, finalPapers, keyToText, newKeys, readBallot, readVote, reason, textToKey } from "../public/vote.js";
import { chain } from "./chain.mjs";

const fast = { every: 5, giveUp: 400 };
const refused = async (work) => { try { await work(); return ""; } catch (e) { return reason(e) || reason(e.info?.error) || String(e.message); } };
const vote = (s, key, choice, more = {}) => cast(s.ask, { contract: s.contract, chainId: s.chainId, key, choice, ...fast, ...more });

test("a voter with nothing but the link votes, and the postage pays for it", async () => {
  const s = await chain(), { keys } = await s.start({ n: 3 });
  const r = await vote(s, keys[1], 2);
  assert.equal(r.phase, "counted", r.why);
  const v = await readVote(s.ask, s.contract, 1);
  assert.deepEqual([v.papers, v.counts, v.back, v.options], [[0, 2, 0], [0, 1], 1, ["Soup", "Pizza"]]);
  assert.deepEqual([...(await s.c.counts(1))], [0n, 1n], "the contract counts the same");
});
test("one ballot, one vote, also when two people have the same link", async () => {
  const s = await chain(), { keys } = await s.start();
  const both = await Promise.all([vote(s, keys[0], 1), vote(s, keys[0], 2)]);
  assert.ok(both.every((r) => r.phase !== "unknown"));
  assert.equal((await readVote(s.ask, s.contract, 1)).back, 1);
  assert.deepEqual([(await vote(s, keys[0], 2)).why], ["AlreadyCast"]);
});
test("strangers, late votes and made up options are refused", async () => {
  const s = await chain(), { keys } = await s.start();
  assert.equal((await vote(s, newKeys(1)[0], 1)).why, "NotABallot");
  assert.equal((await vote(s, keys[0], 3)).why, "NoSuchOption");
  assert.equal((await vote(s, keys[0], 0)).why, "NoSuchOption");
  await s.later(2 * 86400);
  assert.equal((await vote(s, keys[0], 1)).why, "Closed");
});
test("a ballot can't vote in somebody else's vote", async () => {
  const s = await chain(), a = await s.start(); await s.start();
  await vote(s, a.keys[0], 1);
  assert.deepEqual([(await readVote(s.ask, s.contract, 1)).back, (await readVote(s.ask, s.contract, 2)).back], [1, 0]);
});
test("sending the same vote twice never pays twice", async () => {
  const s = await chain(), { keys } = await s.start();
  assert.equal(await refused(() => s.start({ keys })), "BallotTaken");
  const k = newKeys(1);
  assert.equal(await refused(() => s.start({ keys: [k[0], k[0]] })), "BallotTaken");
  assert.equal(await s.eth.getBalance(s.contract), 0n, "nothing stays in the contract");
});
test("the contract refuses broken votes", async () => {
  const s = await chain(), now = await s.now();
  const no = (o) => refused(() => s.start(o));
  assert.equal(await no({ question: "" }), "BadQuestion");
  assert.equal(await no({ question: "x".repeat(201) }), "BadQuestion");
  assert.equal(await no({ options: ["one"] }), "BadOptions");
  assert.equal(await no({ options: ["one", ""] }), "BadOptions");
  assert.equal(await no({ options: Array(9).fill("x") }), "BadOptions");
  assert.equal(await no({ closes: now - 1 }), "BadDate");
  assert.equal(await no({ days: 400 }), "BadDate");
  assert.equal(await no({ n: 201 }), "BadBallots");
  assert.equal(await no({ value: 0n }), "BadPostage");
  assert.equal(await no({ n: 3, value: 10n }), "BadPostage", "a rest would get stuck");
});
test("200 ballots fit", async () => {
  const s = await chain(), { receipt } = await s.start({ n: 200, options: Array(8).fill("x".repeat(80)) });
  assert.ok(receipt.gasUsed < 16_000_000n, String(receipt.gasUsed));
  console.log("  gas for 200 ballots:", receipt.gasUsed, " for one:", (await s.start({ n: 1 })).receipt.gasUsed);
});
test("not enough postage says so before it sends anything", async () => {
  const s = await chain(), { keys } = await s.start({ value: 3n });
  const r = await vote(s, keys[0], 1);
  assert.deepEqual([r.phase, r.why, s.sent.length], ["refused", "Postage", 0]);
});
test("the node takes the vote and the answer gets lost: it still says counted", async () => {
  const s = await chain(), { keys } = await s.start();
  s.broken.eth_sendRawTransaction = async (go) => { await go(); throw new Error("timeout"); };
  assert.equal((await vote(s, keys[0], 1)).phase, "counted");
});
test("the vote never arrives: unknown, with the hash", async () => {
  const s = await chain(), { keys } = await s.start();
  s.broken.eth_sendRawTransaction = async () => { throw new Error("timeout"); };
  let hash; const r = await vote(s, keys[0], 1, { onHash: (h) => (hash = h) });
  assert.deepEqual([r.phase, r.hash], ["unknown", hash]);
  delete s.broken.eth_sendRawTransaction;
  assert.equal((await vote(s, keys[0], 2)).phase, "counted", "and you can try again");
});
test("a node that's down is an error, never 'not a ballot'", async () => {
  const s = await chain(), { voters, keys } = await s.start();
  s.broken.eth_call = s.broken.eth_estimateGas = async () => { throw new Error("down"); };
  await assert.rejects(readBallot(s.ask, s.contract, voters[0]), /down/);
  await assert.rejects(vote(s, keys[0], 1), /down/);
});
test("which ballots are final on Ethereum", async () => {
  const s = await chain(), before = await s.eth.getBlockNumber(), { keys } = await s.start();
  s.proven = before;
  assert.deepEqual(await finalPapers(s.ask, s.contract, 1), [], "the vote itself isn't there yet");
  await vote(s, keys[0], 2);
  s.proven = await s.eth.getBlockNumber();
  await vote(s, keys[1], 1);
  assert.deepEqual(await finalPapers(s.ask, s.contract, 1), [2, 0, 0], "the second one is still on its way");
  s.broken.zks_getFinalityStatus = async () => { throw new Error("down"); };
  assert.equal(await finalPapers(s.ask, s.contract, 1), null);
  delete s.broken.zks_getFinalityStatus; s.broken.eth_call = async () => { throw new Error("down"); };
  assert.equal(await finalPapers(s.ask, s.contract, 1), null, "down isn't the same as not final");
});
test("the key survives the trip through a link, and rubbish doesn't", () => {
  for (const k of newKeys(50)) assert.equal(textToKey(keyToText(k)), k);
  for (const bad of ["", "abc", "A".repeat(43), "-".repeat(42), "x".repeat(44)]) assert.equal(textToKey(bad), null, bad);
});
test("calls made together travel in one request", async () => {
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = async (_, { body }) => { n++; return Response.json(JSON.parse(body).map((q) => (q.method === "bad" ? { id: q.id, error: { code: 3, message: "no", data: "0x12345678" } } : { id: q.id, result: q.method }))); };
  try {
    const ask = connect("http://x"), [a, b, c] = await Promise.allSettled([ask("one"), ask("two"), ask("bad")]);
    assert.deepEqual([n, a.value, b.value, c.reason.data], [1, "one", "two", "0x12345678"]);
    globalThis.fetch = async () => new Response("blocked", { status: 429 });
    await assert.rejects(ask("one"));
  } finally { globalThis.fetch = real; }
});
test("the page uses the contract that's in this folder", () => {
  const { abi, bytecode } = compile("PostalVote");
  assert.equal(bytecode, BYTECODE, "run npm run build");
  assert.deepEqual(abi, ABI);
});
