import test from "node:test";
import assert from "node:assert/strict";
import { decide } from "../watch.mjs";
const s = (deposits, withdrawals = "working") => ({ deposits: { state: deposits, inARow: 3, lastWorked: "2026-12-06T04:10:00Z" }, withdrawals: { state: withdrawals, minutes: 400 } });

test("opens one report, not one every hour", () => {
  assert.equal(decide(s("failing"), false).act, "open");
  assert.equal(decide(s("failing"), true).act, "nothing");
});
test("one failed deposit alone isn't an alarm yet", () => {
  const one = s("failing"); one.deposits.inARow = 1;
  assert.equal(decide(one, false).act, "nothing");
});
test("stuck deposits and late proofs are alarms too", () => {
  assert.equal(decide(s("stuck"), false).act, "open");
  assert.equal(decide(s("working", "late"), false).act, "open");
});
test("closes only when both directions work", () => {
  assert.equal(decide(s("working"), true).act, "close");
  for (const x of [s("quiet"), s("mixed"), s("working", "late")]) assert.equal(decide(x, true).act, "nothing");
  assert.equal(decide(s("working"), false).act, "nothing");
});
test("an answer it doesn't understand throws", () => {
  assert.throws(() => decide({ error: "down" }, false));
  assert.throws(() => decide(s("banana"), false));
});
test("it says where the ADI went, and doesn't say that about other tokens", () => {
  const now = (amount) => ({ ...s("failing"), deposits: { ...s("failing").deposits, list: Array(3).fill({ result: "failed", amount }) } });
  assert.match(decide(now("5"), false).text, /sender's own wallet/);
  assert.doesNotMatch(decide(now(null), false).text, /sender's own wallet/);
});
