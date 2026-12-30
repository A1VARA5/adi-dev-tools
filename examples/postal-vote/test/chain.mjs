// A local chain with the contract on it, plus ADI's finality call. Nothing here touches ADI.
import { network } from "hardhat";
import { BrowserProvider, ContractFactory } from "ethers";
import { ABI, BYTECODE } from "../public/contract.js";
import { addressOf, createData, newKeys } from "../public/vote.js";

export async function chain() {
  const { provider } = await network.connect();
  const eth = new BrowserProvider(provider, undefined, { cacheTimeout: -1 });
  const people = await Promise.all((await eth.listAccounts()).slice(0, 5).map((a) => eth.getSigner(a.address)));
  const c = await new ContractFactory(ABI, BYTECODE, people[0]).deploy();
  await c.waitForDeployment();
  const contract = await c.getAddress(), chainId = Number(await provider.request({ method: "eth_chainId", params: [] }));
  const s = { proven: 0, broken: {}, sent: [] };
  const ask = async (method, params = []) => {
    if (method === "eth_sendRawTransaction") s.sent.push(params[0]);
    if (s.broken[method]) return s.broken[method](() => provider.request({ method, params }));
    if (method === "zks_getFinalityStatus") return { lastExecutedBlock: s.proven };
    return provider.request({ method, params });
  };
  const now = async () => (await eth.getBlock("latest")).timestamp;
  const later = async (sec) => { await provider.request({ method: "evm_increaseTime", params: [sec] }); await provider.request({ method: "evm_mine", params: [] }); };
  async function start({ n = 3, question = "Where do we eat?", options = ["Soup", "Pizza"], days = 1, keys = newKeys(n), closes, value = 10n ** 17n * BigInt(keys.length) } = {}) {
    const data = createData({ question, options, closes: closes ?? (await now()) + days * 86400, keys });
    const receipt = await (await people[1].sendTransaction({ to: contract, data, value })).wait();
    return { keys, voters: keys.map(addressOf), receipt };
  }
  return Object.assign(s, { eth, people, c, contract, chainId, ask, now, later, start });
}
