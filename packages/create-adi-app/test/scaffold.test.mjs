import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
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
