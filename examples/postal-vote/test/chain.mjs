// A local chain with the contracts on it, plus ADI's finality call. Nothing here touches ADI.
import { readFile } from "node:fs/promises";
import { network } from "hardhat";
import { BrowserProvider, Contract } from "ethers";
import { ABI } from "../public/contract.js";
import bytecode from "../public/bytecode.js";
import { CONTRACTS, addressOf, createData, deployData, howManyBoxes, newKeys, newSecret } from "../public/vote.js";

const lib = (f) => readFile(new URL(`../public/lib/${f}`, import.meta.url));
export const files = async () => ({ wasm: new Uint8Array(await lib("semaphore-8.wasm")), zkey: new Uint8Array(await lib("semaphore-8.zkey")) });

export async function chain() {
  const { provider } = await network.connect();
  const eth = new BrowserProvider(provider, undefined, { cacheTimeout: -1 });
  const people = await Promise.all((await eth.listAccounts()).slice(0, 5).map((a) => eth.getSigner(a.address)));
  const at = {}, gas = {};
  for (const name of CONTRACTS) {
    const r = await (await people[0].sendTransaction({ data: deployData(name, bytecode, at) })).wait();
    at[name] = r.contractAddress; gas[name] = r.gasUsed;
  }
  const contract = at.PostalVote, c = new Contract(contract, ABI, people[0]), chainId = Number(await provider.request({ method: "eth_chainId", params: [] }));
  const s = { proven: 0, broken: {}, sent: [], asked: [] };
  const ask = async (method, params = []) => {
    s.asked.push(JSON.stringify([method, params]));
    if (method === "eth_sendRawTransaction") s.sent.push(params[0]);
    if (s.broken[method]) return s.broken[method](() => provider.request({ method, params }));
    if (method === "zks_getFinalityStatus") return { lastExecutedBlock: s.proven };
    return provider.request({ method, params });
  };
  const now = async () => (await eth.getBlock("latest")).timestamp;
  const later = async (sec) => { await provider.request({ method: "evm_increaseTime", params: [sec] }); await provider.request({ method: "evm_mine", params: [] }); };
  async function start({ n = 3, question = "Where do we eat?", options = ["Soup", "Pizza"], keys = newKeys(n), seed = newSecret(), joinBy, closes, stamp = 10n ** 16n, postage = 10n ** 16n, value } = {}) {
    const t = await now(), boxes = BigInt(howManyBoxes(keys.length));
    const data = createData({ question, options, joinBy: joinBy ?? t + 3600, closes: closes ?? t + 86400, keys, seed, stamp, postage });
    const receipt = await (await people[1].sendTransaction({ to: contract, data, value: value ?? BigInt(keys.length) * (stamp + postage) + 2n * boxes * postage })).wait();
    return { keys, seed, voters: keys.map(addressOf), receipt };
  }
  return Object.assign(s, { eth, people, c, contract, chainId, ask, now, later, start, gas });
}
