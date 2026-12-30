import { test } from "node:test";
import assert from "node:assert/strict";
import { start, send } from "./chain.mjs";

const poll = async () => {
  const { deploy, people } = await start();
  return { voting: await deploy("Voting", "Lunch", ["Pizza", "Soup"]), people };
};
// staticCall tries it without sending, so you see the error the contract gives.
const refused = (why, call) => assert.rejects(call, (e) => e.revert?.name === why);

test("a vote counts", async () => {
  const { voting, people: [, ana] } = await poll();
  await send(voting.connect(ana).vote(1));
  assert.deepEqual([...(await voting.getAllProposals()).voteCounts], [0n, 1n]);
});

test("nobody votes twice", async () => {
  const { voting, people: [, ana] } = await poll();
  await send(voting.connect(ana).vote(1));
  await refused("AlreadyVoted", voting.connect(ana).vote.staticCall(0));
});

test("you can't vote for something that isn't there", async () => {
  const { voting } = await poll();
  await refused("InvalidProposal", voting.vote.staticCall(2));
});

test("only the owner closes it, and then it's closed", async () => {
  const { voting, people: [, ana] } = await poll();
  await refused("Unauthorized", voting.connect(ana).closeVoting.staticCall());
  await send(voting.closeVoting());
  await refused("VotingNotActive", voting.connect(ana).vote.staticCall(0));
});
