import { readFileSync } from "node:fs";
import solc from "solc";

const at = (path) => new URL(path.startsWith("@") || path.startsWith("poseidon") ? `./node_modules/${path}` : `./contracts/${path}`, import.meta.url);
// Solidity puts a fingerprint of the source into the bytecode, and Git on Windows changes the line endings of our file.
const source = (path) => (path === "PostalVote.sol" ? readFileSync(at(path), "utf8").replaceAll("\r\n", "\n") : readFileSync(at(path), "utf8"));
const POSEIDON = "poseidon-solidity/PoseidonT3.sol";

/** Compiles our contract and Semaphore's three, which are used exactly as they come. */
export function compile() {
  const names = { PostalVote: "PostalVote.sol", Semaphore: "@semaphore-protocol/contracts/Semaphore.sol", SemaphoreVerifier: "@semaphore-protocol/contracts/base/SemaphoreVerifier.sol", PoseidonT3: POSEIDON };
  const out = JSON.parse(solc.compile(JSON.stringify({
    language: "Solidity",
    sources: Object.fromEntries(Object.values(names).map((f) => [f, { content: source(f) }])),
    settings: { evmVersion: "shanghai", optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode", "evm.deployedBytecode.object"] } } },
  }), { import: (f) => { try { return { contents: source(f) }; } catch (e) { return { error: e.message }; } } }));
  const errors = (out.errors ?? []).filter((e) => e.severity === "error");
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join("\n"));
  return Object.fromEntries(Object.entries(names).map(([name, f]) => {
    const { abi, evm } = out.contracts[f][name];
    return [name, { abi, bytecode: "0x" + evm.bytecode.object, links: evm.bytecode.linkReferences, size: evm.deployedBytecode.object.length / 2 }];
  }));
}
