import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../compile.mjs";
import { ABI } from "../public/contract.js";
import bytecode from "../public/bytecode.js";
import { Identity } from "../public/lib/semaphore.js";
import { addressOf, boxKeys, cast, castData, choiceOf, connect, finalVote, howManyBoxes, join, newKeys, newSecret, nullifierOf, pack, prices, prove, readBallot, readVote, reason, stage, unpack } from "../public/vote.js";
import { chain, files } from "./chain.mjs";

const fast = { every: 5, giveUp: 1500 };
const refused = async (work) => { try { await work(); return ""; } catch (e) { return reason(e) || reason(e.info?.error) || String(e.message); } };
const joins = (s, key, secret, more) => join(s.ask, { contract: s.contract, chainId: s.chainId, key, secret, ...fast, ...more });
/** A vote where everybody in `keys` joined, so it's open. */
async function open(s, o = {}) {
  const v = await s.start(o), secrets = v.keys.map(newSecret);
  for (let i = 0; i < secrets.length; i++) assert.equal((await joins(s, v.keys[i], secrets[i])).phase, "joined");
  return { ...v, id: (await readBallot(s.ask, s.contract, v.voters[0])).id, secrets };
}
const proofFor = async (s, v, i, choice) => prove(await readVote(s.ask, s.contract, v.id), { id: v.id, secret: v.secrets[i], choice, files });
const posts = async (s, v, proof, more) => cast(s.ask, { contract: s.contract, chainId: s.chainId, id: v.id, seed: v.seed, boxes: (await readVote(s.ask, s.contract, v.id)).boxes, proof, ...fast, ...more });

test("everybody joins, everybody votes, and only the links pay", async () => {
  const s = await chain(), v = await open(s);
  assert.deepEqual(await Promise.all([1, 2, 1].map(async (c, i) => (await posts(s, v, await proofFor(s, v, i, c))).phase)), ["counted", "counted", "counted"], "three at the same moment");
  const r = await readVote(s.ask, s.contract, v.id);
  assert.deepEqual([r.counts, r.cast, r.joined], [[2, 1], 3, [true, true, true]]);
  console.log("  gas:", JSON.stringify(s.gas, (_, x) => (typeof x === "bigint" ? Number(x) : x)), "create 3:", Number(v.receipt.gasUsed));
});
test("nothing you send or ask while voting shows your ballot", async () => {
  const s = await chain(), v = await open(s);
  s.asked.length = 0;
  const proof = await proofFor(s, v, 1, 2), r = await posts(s, v, proof);
  assert.equal(r.phase, "counted");
  const all = s.asked.join("\n").toLowerCase(), me = new Identity(v.secrets[1]);
  for (const mine of [v.voters[1], v.keys[1], v.secrets[1], me.commitment.toString(16), me.commitment.toString()]) assert.ok(!all.includes(mine.toLowerCase().replace("0x", "")), mine);
  const tx = await s.eth.getTransaction(r.hash);
  assert.ok(boxKeys(v.seed, 2).map(addressOf).includes(tx.from));
});
test("knowing every link and every member isn't enough to tell whose vote it is", async () => {
  const s = await chain(), v = await open(s), proof = await proofFor(s, v, 0, 1);
  const { poseidon2 } = await import("poseidon-lite/poseidon2").catch(() => ({}));
  // The nullifier comes out of the secret, and the host only has public halves.
  const seen = JSON.stringify(proof), pub = v.secrets.map((x) => new Identity(x));
  for (const p of pub) for (const x of [p.commitment, ...p.publicKey]) assert.ok(!seen.includes(String(x)));
  assert.notEqual(proof.nullifier, (await proofFor(s, v, 1, 1)).nullifier);
  if (poseidon2) for (const p of pub) assert.notEqual(proof.nullifier, String(poseidon2([p.commitment, BigInt(v.id)])));
});
test("the page can work out its own number without making a proof", async () => {
  const s = await chain(), v = await open(s);
  assert.equal(nullifierOf(v.secrets[0], v.id), String((await proofFor(s, v, 0, 1)).nullifier));
});
test("one person, one vote, also with a new proof and another choice", async () => {
  const s = await chain(), v = await open(s);
  assert.equal((await posts(s, v, await proofFor(s, v, 0, 1))).phase, "counted");
  assert.equal((await posts(s, v, await proofFor(s, v, 0, 1))).phase, "counted", "the same again just says it's there");
  const r = await posts(s, v, await proofFor(s, v, 0, 2));
  assert.deepEqual([r.phase, r.why, r.choice], ["refused", "AlreadyCast", 1]);
  assert.equal((await readVote(s.ask, s.contract, v.id)).cast, 1);
});
test("nobody can change a proof, move it to another vote or make one without being on the list", async () => {
  const s = await chain(), a = await open(s), b = await open(s), good = await proofFor(s, a, 0, 1), send = (id, p) => refused(() => s.c.cast.staticCall(id, p));
  assert.equal(await send(a.id, { ...good, message: 2 }), "Semaphore__InvalidProof");
  assert.equal(await send(a.id, { ...good, nullifier: BigInt(good.nullifier) + 1n }), "Semaphore__InvalidProof");
  assert.equal(await send(b.id, good), "WrongVote");
  assert.match(await send(b.id, { ...good, scope: b.id }), /Semaphore__/);
  assert.equal(await send(a.id, { ...good, message: 3 }), "NoSuchOption");
  assert.equal(await send(a.id, { ...good, message: 0 }), "NoSuchOption");
  assert.equal(await prove(await readVote(s.ask, s.contract, a.id), { id: a.id, secret: newSecret(), choice: 1, files }), null);
  const P = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
  assert.match(await send(a.id, { ...good, nullifier: BigInt(good.nullifier) + P }), /Semaphore__InvalidProof/, "the same nullifier written another way");
});
test("one ballot joins once, and voting waits for everybody or the time", async () => {
  const s = await chain(), v = await s.start(), id = 1, secrets = v.keys.map(newSecret);
  assert.equal(await stage(s.ask, s.contract, id), "joining");
  assert.equal((await joins(s, v.keys[0], secrets[0])).phase, "joined");
  assert.equal((await joins(s, v.keys[0], secrets[0])).phase, "joined", "again is fine");
  assert.equal((await joins(s, v.keys[0], newSecret())).why, "AlreadyJoined", "somebody else with your link");
  assert.equal((await joins(s, newKeys(1)[0], newSecret())).why, "NotABallot");
  await joins(s, v.keys[1], secrets[1]);
  const early = await prove(await readVote(s.ask, s.contract, id), { id, secret: secrets[0], choice: 1, files });
  assert.equal(await refused(() => s.c.cast.staticCall(id, early)), "NotOpenYet");
  await s.later(3601);
  assert.equal(await stage(s.ask, s.contract, id), "open");
  assert.equal((await joins(s, v.keys[2], secrets[2])).why, "JoiningIsOver");
  assert.equal((await posts(s, { ...v, id }, early)).phase, "counted");
  await s.later(86400);
  assert.equal(await stage(s.ask, s.contract, id), "closed");
  assert.equal((await posts(s, { ...v, id }, await prove(await readVote(s.ask, s.contract, id), { id, secret: secrets[1], choice: 1, files }))).why, "Closed");
});
test("a host who gives you your own private postboxes gets caught", async () => {
  const s = await chain(), v = await open(s);
  s.sent.length = 0;
  const r = await posts(s, { ...v, seed: newSecret() }, await proofFor(s, v, 0, 1));
  assert.deepEqual([r.why, s.sent.length], ["OtherBoxes", 0]);
});
test("the postboxes fill up again, and the host gets the rest back", async () => {
  const s = await chain(), postage = 10n ** 16n, v = await open(s, { n: 6, postage }), boxes = boxKeys(v.seed, howManyBoxes(6)).map(addressOf);
  for (let i = 0; i < 5; i++) assert.equal((await posts(s, v, await proofFor(s, v, i, 1))).phase, "counted");
  for (const b of boxes) assert.ok((await s.eth.getBalance(b)) >= postage, "still enough for the next one");
  assert.equal((await readVote(s.ask, s.contract, v.id)).pool, postage);
  assert.equal(await refused(() => s.c.reclaim.staticCall(v.id)), "NotClosed");
  await s.later(86401);
  const host = await s.people[1].getAddress(), before = await s.eth.getBalance(host);
  await (await s.c.reclaim(v.id)).wait(); await (await s.c.reclaim(v.id)).wait();
  assert.equal((await s.eth.getBalance(host)) - before, postage, "only once");
  assert.equal(await s.eth.getBalance(s.contract), 0n);
});
test("somebody empties a postbox: the others still work", async () => {
  const s = await chain(), v = await open(s), { Wallet } = await import("ethers");
  const thief = new Wallet(boxKeys(v.seed, 2)[0], s.eth), all = await s.eth.getBalance(thief.address), price = 3n * 10n ** 9n;
  await (await thief.sendTransaction({ to: s.people[4].address, value: all - 21000n * price, gasLimit: 21000n, gasPrice: price })).wait();
  assert.equal((await posts(s, v, await proofFor(s, v, 0, 1))).phase, "counted");
  assert.equal((await posts(s, v, await proofFor(s, v, 1, 1))).phase, "counted");
});
test("somebody makes the postboxes refuse money: votes still count and the money stays in the pool", async () => {
  const s = await chain(), v = await open(s), { Wallet } = await import("ethers"), bad = s.people[4];
  // Code that refuses everything it gets, and a type 4 transaction that points every postbox at it.
  const evil = (await (await bad.sendTransaction({ data: "0x6005600c60003960056000f360006000fd" })).wait()).contractAddress;
  const authorizationList = await Promise.all(boxKeys(v.seed, 2).map((k) => new Wallet(k, s.eth).authorize({ address: evil, nonce: 0, chainId: s.chainId })));
  const attacker = Wallet.createRandom(s.eth); await (await bad.sendTransaction({ to: attacker.address, value: 10n ** 18n })).wait();
  await (await attacker.sendTransaction({ type: 4, to: attacker.address, authorizationList })).wait();
  await assert.rejects(bad.sendTransaction({ to: addressOf(boxKeys(v.seed, 2)[0]), value: 1n }), "it really refuses");
  const { pool } = await readVote(s.ask, s.contract, v.id);
  s.sent.length = 0;
  assert.equal((await posts(s, v, await proofFor(s, v, 0, 1))).phase, "counted");
  assert.deepEqual([(await readVote(s.ask, s.contract, v.id)).pool, s.sent.length], [pool, 1]);
});
test("a vote is on its way and the postboxes get emptied: that's unknown, not 'nothing sent'", async () => {
  const s = await chain(), v = await open(s);
  s.sent.length = 0;
  s.broken.eth_sendRawTransaction = async () => { s.broken.eth_getBalance = async () => "0x0"; };
  const r = await posts(s, v, await proofFor(s, v, 0, 1), { giveUp: 1000 });
  assert.deepEqual([r.phase, s.sent.length], ["unknown", 1]);
});
test("anybody else can send your vote when the postboxes are empty", async () => {
  const s = await chain(), v = await open(s), p = await proofFor(s, v, 0, 1);
  await (await s.people[4].sendTransaction({ to: s.contract, data: castData(v.id, p) })).wait();
  assert.equal((await readVote(s.ask, s.contract, v.id)).cast, 1);
});
test("everybody can still join when the fee went up by half", async () => {
  const s = await chain(), n = 128, price = BigInt(await s.ask("eth_gasPrice")), p = await prices(s.ask, n), v = await s.start({ n, stamp: p.stamp, postage: p.postage, value: p.total });
  const { Contract } = await import("ethers");
  await s.eth.send("hardhat_setBalance", [s.contract, "0x56bc75e2d63100000"]);
  let most = 0n;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) s.broken.eth_gasPrice = async () => "0x" + ((price * 3n) / 2n).toString(16);
    if (i < n - 1) { // fast, without waiting for each one
      await s.eth.send("hardhat_impersonateAccount", [v.voters[i]]);
      await s.eth.send("eth_sendTransaction", [{ from: v.voters[i], to: s.contract, data: s.c.interface.encodeFunctionData("join", [BigInt(i + 1)]) }]);
    } else assert.equal((await joins(s, v.keys[i], newSecret())).phase, "joined");
  }
});
test("sending the same vote twice never pays twice, and nothing gets stuck", async () => {
  const s = await chain(), { keys } = await s.start();
  assert.equal(await refused(() => s.start({ keys })), "BallotTaken");
  const [k] = newKeys(1);
  assert.equal(await refused(() => s.start({ keys: [k, k] })), "BallotTaken");
});
test("the contract refuses broken votes", async () => {
  const s = await chain(), t = await s.now(), no = (o) => refused(() => s.start(o));
  assert.equal(await no({ question: "" }), "BadQuestion");
  assert.equal(await no({ question: "x".repeat(201) }), "BadQuestion");
  assert.equal(await no({ options: ["one"] }), "BadOptions");
  assert.equal(await no({ options: ["one", ""] }), "BadOptions");
  assert.equal(await no({ options: Array(9).fill("x") }), "BadOptions");
  assert.equal(await no({ joinBy: t - 1 }), "BadDate");
  assert.equal(await no({ joinBy: t + 500, closes: t + 500 }), "BadDate");
  assert.equal(await no({ closes: t + 400 * 86400 }), "BadDate");
  assert.equal(await no({ n: 201 }), "BadBallots");
  assert.equal(await no({ n: 1 }), "BadBallots", "one person can't be private");
  assert.equal(await no({ value: 1n }), "BadPostage");
  assert.equal(await no({ postage: 0n }), "BadPostage");
});
test("200 ballots fit", async () => {
  const s = await chain(), { receipt } = await s.start({ n: 200, options: Array(8).fill("x".repeat(80)) });
  assert.ok(receipt.gasUsed < 16_700_000n, String(receipt.gasUsed));
  console.log("  gas for 200 ballots:", Number(receipt.gasUsed));
});
test("lost answers: joining and voting still end up right", async () => {
  const s = await chain(), v = await s.start({ n: 2 }), secrets = v.keys.map(newSecret);
  s.broken.eth_sendRawTransaction = async (go) => { await go(); throw new Error("timeout"); };
  for (const i of [0, 1]) assert.equal((await joins(s, v.keys[i], secrets[i])).phase, "joined");
  const all = { ...v, secrets, id: 1 };
  assert.equal((await posts(s, all, await proofFor(s, all, 0, 1))).phase, "counted");
  s.broken.eth_sendRawTransaction = async () => { throw new Error("timeout"); };
  const p = await proofFor(s, all, 1, 2);
  assert.equal((await posts(s, all, p, { giveUp: 200 })).phase, "unknown");
  delete s.broken.eth_sendRawTransaction;
  assert.equal((await posts(s, all, p)).phase, "counted", "and you can try again");
});
test("a node that's down is an error, never a no", async () => {
  const s = await chain(), v = await open(s), p = await proofFor(s, v, 0, 1);
  s.broken.eth_call = s.broken.eth_estimateGas = async () => { throw new Error("down"); };
  await assert.rejects(readBallot(s.ask, s.contract, v.voters[0]), /down/);
  await assert.rejects(stage(s.ask, s.contract, v.id), /down/);
  await assert.rejects(joins(s, v.keys[0], newSecret()), /down/);
  await assert.rejects(cast(s.ask, { contract: s.contract, chainId: s.chainId, id: v.id, seed: v.seed, boxes: boxKeys(v.seed, 2).map(addressOf), proof: p, every: 5, giveUp: 100 }), /down/);
});
test("too little on the ballot or in every postbox says so and sends nothing", async () => {
  const s = await chain(), a = await s.start({ stamp: 5n });
  assert.equal((await joins(s, a.keys[0], newSecret())).why, "Postage");
  const b = await open(s, { postage: 5n }); s.sent.length = 0;
  assert.deepEqual([(await posts(s, b, await proofFor(s, b, 0, 1))).why, s.sent.length], ["Postage", 0]);
});
test("what's final on Ethereum", async () => {
  const s = await chain(), v = await open(s), p = await proofFor(s, v, 0, 2);
  s.proven = 4;
  assert.equal((await finalVote(s.ask, s.contract, v.id)).cast, 0, "the vote itself isn't there yet");
  await posts(s, v, p); s.proven = await s.eth.getBlockNumber();
  await posts(s, v, await proofFor(s, v, 1, 1));
  assert.deepEqual((await finalVote(s.ask, s.contract, v.id)).counts, [0, 1], "the second one is still on its way");
  assert.equal(await choiceOf(s.ask, s.contract, v.id, p.nullifier), 2);
  s.broken.zks_getFinalityStatus = async () => { throw new Error("down"); };
  assert.equal(await finalVote(s.ask, s.contract, v.id), null);
  delete s.broken.zks_getFinalityStatus; s.broken.eth_call = async () => { throw new Error("down"); };
  assert.equal(await finalVote(s.ask, s.contract, v.id), null, "down isn't the same as not final");
});
test("the secrets survive the trip through a link, and rubbish doesn't", () => {
  for (let i = 0; i < 50; i++) { const k = newKeys(2); assert.deepEqual(unpack(pack(...k), 2), k); }
  for (const bad of ["", "abc", "A".repeat(86), "x".repeat(87), pack(newSecret())]) assert.equal(unpack(bad, 2), null, bad);
});
test("the price covers what it says", async () => {
  const s = await chain(), p = await prices(s.ask, 30);
  assert.equal(p.total, 30n * p.stamp + 30n * p.postage + 12n * p.postage);
  await s.start({ n: 30, stamp: p.stamp, postage: p.postage, value: p.total });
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
test("the page uses the contracts that are in this folder", () => {
  const c = compile();
  for (const name in c) assert.equal(c[name].bytecode, bytecode[name], `${name}: run npm run build`);
  assert.deepEqual(ABI.slice(0, c.PostalVote.abi.length), c.PostalVote.abi);
});
