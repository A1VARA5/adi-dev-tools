import { test } from "node:test";
import assert from "node:assert/strict";
import { start, send } from "./chain.mjs";

test("counts up from the number you set", async () => {
  const { deploy } = await start();
  const counter = await deploy("Counter");
  assert.equal(await counter.number(), 0n);
  await send(counter.setNumber(41));
  await send(counter.increment());
  assert.equal(await counter.number(), 42n);
});

test("anybody can change it, so don't use it for anything important", async () => {
  const { deploy, people: [, stranger] } = await start();
  const counter = await deploy("Counter");
  await send(counter.connect(stranger).setNumber(7));
  assert.equal(await counter.number(), 7n);
});
