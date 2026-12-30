// A chain on your own computer, so tests are free and fast. It behaves like Ethereum, so read
// ADI-NOTES.md for what's different on ADI, and try the real thing on testnet at the end.
import { readFileSync } from "node:fs";
import { network } from "hardhat";
import { BrowserProvider, ContractFactory } from "ethers";

export async function start() {
  const { provider } = await network.connect();
  const chain = new BrowserProvider(provider, undefined, { cacheTimeout: -1 });
  const people = await Promise.all((await chain.listAccounts()).slice(0, 5).map((a) => chain.getSigner(a.address)));
  const deploy = async (name, ...args) => {
    const { abi, bytecode } = JSON.parse(readFileSync(new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url), "utf8"));
    const contract = await new ContractFactory(abi, bytecode, people[0]).deploy(...args);
    return contract.waitForDeployment();
  };
  return { people, deploy };
}

/** Sends it and waits until it's in a block. */
export const send = async (sent) => (await sent).wait();
