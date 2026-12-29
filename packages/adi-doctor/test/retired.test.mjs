import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { goneValues, valuesIn } from "../../../tools/check-retired.mjs";

const A = "0x" + "aa".repeat(20), B = "0x" + "bb".repeat(20);

test("finds addresses and ADI hosts in the docs, nothing else", () => {
  assert.deepEqual([...valuesIn(`| Bridge | \`${A.toUpperCase().replace("0X", "0x")}\` | https://rpc.adifoundation.ai/x https://example.com ${A}bbbb`)].sort(), [A, "rpc.adifoundation.ai"]);
});

test("gone means it was there once and isn't now", () => {
  const docs = [["1", "2025-01-01", new Set([A, B])], ["2", "2025-02-01", new Set([B])], ["3", "2025-03-01", new Set([A, B])], ["4", "2025-04-01", new Set([A])]];
  assert.deepEqual(goneValues(docs), [{ value: B, commit: "4", since: "2025-04-01" }], "A came back, so it isn't gone");
});

test("the list itself is clean", () => {
  const { retired, leftAlone } = JSON.parse(readFileSync(new URL("../retired.json", import.meta.url), "utf8"));
  const values = retired.map((r) => r.value);
  assert.equal(new Set(values).size, values.length);
  for (const r of retired) {
    assert.equal(r.value, r.value.toLowerCase());
    assert.ok(r.why && r.proof?.type, r.value);
    assert.ok(!values.includes(r.now), `${r.value} sends people to another old one`);
    assert.ok(!(r.value in leftAlone), r.value);
  }
});
