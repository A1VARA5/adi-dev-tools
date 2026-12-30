import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { scaffoldProject } = require("../dist/scaffold.js");
const { questionsFor } = require("../dist/prompts.js");
const { version } = require("../package.json");
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, encoding: "utf8" });

for (const template of ["hardhat", "foundry"]) test(`${template}: git never picks up the private key file`, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "adi-"));
  const outputDir = path.join(dir, "app");
  try {
    await scaffoldProject({ projectName: "app", template, includeVotingExample: true, network: "both", outputDir });
    assert.ok(existsSync(path.join(outputDir, ".env")));
    writeFileSync(path.join(outputDir, ".env"), "TESTNET_PRIVATE_KEY=secret");
    git(outputDir, "init", "-q");
    git(outputDir, "add", ".");
    const files = git(outputDir, "ls-files").split("\n");
    assert.ok(!files.includes(".env"), ".env is in git");
    assert.ok(files.includes(".env.example"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("says its real version", () => {
  assert.equal(execFileSync(process.execPath, ["bin/create-adi-app.js", "--version"], { encoding: "utf8" }).trim(), version);
});

test("--testnet-only skips the network question", () => {
  const names = (o) => questionsFor(o).map((q) => q.name);
  assert.ok(names({ projectName: "a", template: "hardhat" }).includes("network"));
  assert.ok(!names({ projectName: "a", template: "hardhat", testnetOnly: true }).includes("network"));
});

const make = async (template, options, use) => {
  const dir = mkdtempSync(path.join(tmpdir(), "adi-")), outputDir = path.join(dir, "app");
  try {
    await scaffoldProject({ projectName: "app", template, includeVotingExample: true, network: "both", outputDir, ...options });
    await use(outputDir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

for (const template of ["hardhat", "foundry"]) test(`${template}: comes with the notes about what's different on ADI`, () => make(template, {}, (dir) => {
  assert.match(readFileSync(path.join(dir, "ADI-NOTES.md"), "utf8"), /prevrandao/);
}));

test("no voting example means no voting files at all", async () => {
  for (const template of ["hardhat", "foundry"]) await make(template, { includeVotingExample: false }, (dir) => {
    const left = readdirSync(dir, { recursive: true }).filter((f) => /voting/i.test(f));
    assert.deepEqual(left, []);
  });
});

test("the hardhat starter works on Windows too, and has tests to run", () => make("hardhat", {}, (dir) => {
  const { scripts } = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  for (const [name, s] of Object.entries(scripts)) assert.doesNotMatch(s, /^\w+=/, `${name} starts with a bash variable`);
  for (const f of ["Counter", "Voting"]) assert.ok(existsSync(path.join(dir, "test", `${f}.test.mjs`)));
}));

const plan = (args, env = {}) => {
  const r = spawnSync(process.execPath, ["templates/hardhat/deploy.mjs", ...args, "--plan"], { encoding: "utf8", env: { ...process.env, CONTRACT: "", NETWORK: "", ...env } });
  return { ...r, plan: r.status === 0 ? JSON.parse(r.stdout) : null };
};
test("deploy: you say what and where in plain words", () => {
  assert.deepEqual(plan([]).plan, { contract: "Counter", network: "testnet", chainId: 99999 });
  assert.deepEqual(plan(["Voting"]).plan, { contract: "Voting", network: "testnet", chainId: 99999 });
  assert.deepEqual(plan(["mainnet", "Voting"]).plan, { contract: "Voting", network: "mainnet", chainId: 36900 });
  assert.deepEqual(plan([], { CONTRACT: "Voting", NETWORK: "mainnet" }).plan, { contract: "Voting", network: "mainnet", chainId: 36900 }, "the old way still works");
});
test("deploy: a typo in the network stops it", () => {
  const r = plan([], { NETWORK: "mainet" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /testnet or mainnet/);
});
