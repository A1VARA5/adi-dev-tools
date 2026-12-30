import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Wallet, ZeroAddress, parseEther } from "ethers";
import { chain, deploy, example, refused, send } from "../chain.mjs";

const DAY = 86_400, TEN = parseEther("10");
async function dao(members, percent = 20) {
  const c = await chain(), [owner, ...others] = c.people;
  const d = await deploy(example("examples/simple-dao/src/DAO.sol", "DAO"), owner, "Test DAO", 3 * DAY, percent);
  for (const m of others.slice(0, members - 1)) await send(d, owner, "addMember", m.address);
  await (await others.at(-1).sendTransaction({ to: await d.getAddress(), value: TEN })).wait();
  return { ...c, d, owner, others, thief: Wallet.createRandom().address };
}
/** Votes, waits, and says what happened: 1 passed, 2 rejected. */
async function result({ d, owner, thief, later }, yes, no) {
  await send(d, yes[0] ?? owner, "propose", "give it to me", thief, TEN);
  for (const p of yes) await send(d, p, "vote", 1, true);
  for (const p of no) await send(d, p, "vote", 1, false);
  await later(3 * DAY + 60);
  await send(d, owner, "finalize", 1);
  return Number((await d.getProposal(1))[8]);
}

test("a stranger can't let themselves in, so nobody can bring 100 wallets to the vote", async () => {
  const { d, others } = await dao(3);
  assert.ok(!d.interface.hasFunction("join"));
  assert.equal(await refused(d, others[8], "addMember", others[8].address), "Unauthorized");
  assert.equal(await refused(d, others[8], "propose", "x", others[8].address, 1), "NotMember");
});

test("one member can't empty the treasury while the others are on holiday", async () => {
  const x = await dao(10);
  assert.equal(await result(x, [x.others[0]], []), 2);
  assert.equal(await refused(x.d, x.others[0], "execute", 1), "ProposalNotPassed");
});

test("also not in a small DAO, where 30 percent of 4 people used to round down to 1", async () => {
  const x = await dao(4, 30); // 1.2 people, so 2
  assert.equal(await result(x, [x.others[0]], []), 2);
});

test("saying no can never help a proposal to pass", async () => {
  const quiet = await dao(12), loud = await dao(12); // needs 3 yes
  assert.equal(await result(quiet, quiet.others.slice(0, 2), []), 2);
  assert.equal(await result(loud, loud.others.slice(0, 2), [loud.owner]), 2);
});

test("the number in the deploy script means more than half", () => {
  const script = readFileSync(new URL("../../../examples/simple-dao/script/DAO.s.sol", import.meta.url), "utf8");
  assert.ok(Number(/3 days,[^\n]*\n\s*(\d+)/.exec(script)[1]) > 50);
});

test("enough yes and it pays, once", async () => {
  const x = await dao(10);
  assert.equal(await result(x, x.others.slice(0, 3), [x.owner]), 1);
  await send(x.d, x.others[0], "execute", 1);
  assert.equal(await x.eth.getBalance(x.thief), TEN);
  assert.equal(await refused(x.d, x.others[0], "execute", 1), "ProposalNotPassed");
});

test("a DAO where nobody has to say yes can't be made", async () => {
  await assert.rejects(dao(2, 0));
  await assert.rejects(dao(2, 101));
});

test("a payment to nobody is refused, not marked as paid", async () => {
  const { d, others } = await dao(3);
  assert.equal(await refused(d, others[0], "propose", "x", ZeroAddress, 1), "NoRecipient");
  assert.equal(await refused(d, others[0], "propose", "just a decision", ZeroAddress, 0), "");
});
