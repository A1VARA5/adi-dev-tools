// Compiles every contract in the repo. `pnpm check:contracts`
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import solc from "solc";

// Scripts and tests need forge-std, Foundry handles those. Hardhat compiles tests/contracts.
// Postal Vote imports Semaphore from its own node_modules, so its own tests compile it.
const files = execFileSync("git", ["ls-files", "*.sol"], { encoding: "utf8" }).trim().split("\n").filter((f) => !/\.(s|t)\.sol$/.test(f) && !f.startsWith("tests/") && !f.startsWith("examples/postal-vote/"));
let broken = 0;
for (const f of files) {
  const input = { language: "Solidity", sources: { [f]: { content: readFileSync(f, "utf8") } }, settings: { outputSelection: { "*": { "*": ["evm.bytecode.object"] } } } };
  const errors = (JSON.parse(solc.compile(JSON.stringify(input))).errors ?? []).filter((e) => e.severity === "error");
  if (errors.length) broken++;
  console.log(errors.length ? "BROKEN" : "ok    ", f, errors.map((e) => "\n" + e.formattedMessage).join(""));
}
console.log(`${files.length} contracts, ${broken} broken`);
if (!files.length || broken) process.exitCode = 1;
