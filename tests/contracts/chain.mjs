// A local chain and a few people on it. Nothing here touches ADI.
import { readFileSync } from "node:fs";
import { network } from "hardhat";
import { BrowserProvider, ContractFactory } from "ethers";
import solc from "solc";

export async function chain() {
  const { provider } = await network.connect();
  const eth = new BrowserProvider(provider, undefined, { cacheTimeout: -1 });
  const people = await Promise.all((await eth.listAccounts()).slice(0, 15).map((a) => eth.getSigner(a.address)));
  const later = async (seconds) => { await provider.request({ method: "evm_increaseTime", params: [seconds] }); await provider.request({ method: "evm_mine", params: [] }); };
  return { eth, people, later };
}

/** Compiles one of our examples straight from its folder. */
export function example(path, name) {
  const input = { language: "Solidity", sources: { x: { content: readFileSync(new URL(`../../${path}`, import.meta.url), "utf8") } }, settings: { evmVersion: "shanghai", optimizer: { enabled: true }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } };
  const out = JSON.parse(solc.compile(JSON.stringify(input))), errors = (out.errors ?? []).filter((e) => e.severity === "error");
  if (errors.length) throw new Error(errors[0].formattedMessage);
  return { abi: out.contracts.x[name].abi, bytecode: "0x" + out.contracts.x[name].evm.bytecode.object };
}
/** Our templates, compiled by Hardhat out of the npm package. */
export const template = (name, file = `@adi-devtools/contracts/src/${name}.sol`) => JSON.parse(readFileSync(new URL(`artifacts/${file}/${name}.json`, import.meta.url), "utf8"));

export async function deploy({ abi, bytecode }, from, ...args) {
  const c = await new ContractFactory(abi, bytecode, from).deploy(...args);
  await c.waitForDeployment();
  return c;
}
export const send = async (c, who, f, ...args) => (await c.connect(who)[f](...args)).wait();
/** The name of the error the contract gives, or "" when it goes through. */
export async function refused(c, who, f, ...args) {
  try { await c.connect(who)[f].staticCall(...args); return ""; } catch (e) { return e.revert?.name ?? e.reason ?? e.shortMessage ?? String(e); }
}
