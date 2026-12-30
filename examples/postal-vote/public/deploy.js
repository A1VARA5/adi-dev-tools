import config from "./config.js";
import bytecode from "./bytecode.js";
import { getCreateAddress, id as print } from "./lib/ethers.js";
import { CONTRACTS, connect, deployData } from "./vote.js";

const ask = connect(config.rpc), go = document.getElementById("go"), out = document.getElementById("out"), chainId = `0x${config.chainId.toString(16)}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), KEY = `postal-vote-deploy-${config.chainId}`;
// For each contract: where it is, a fingerprint of what was sent, and every try we never heard back from.
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));
const there = async (address) => (await ask("eth_getCode", [address, "latest"])) !== "0x";
const nonce = async (from, when) => Number(await ask("eth_getTransactionCount", [from, when]));

/** Did one of the tries arrive after all? Gives its address, or null. Tries that surely failed are taken out. */
async function arrived(tries) {
  for (const t of [...tries]) {
    const r = t.hash && (await ask("eth_getTransactionReceipt", [t.hash]));
    if (r?.status === "0x0") tries.splice(tries.indexOf(t), 1);
    else if (await there(r?.contractAddress ?? t.address)) return r?.contractAddress ?? t.address;
  }
  return null;
}

let sure = ""; // the contract you were warned about and want to send again
go.onclick = async () => {
  go.disabled = true;
  try {
    const w = window.ethereum;
    if (!w) throw new Error("You need a wallet like MetaMask for this.");
    out.textContent = "Waiting for your wallet. If no window opens, click the wallet's icon in your browser and unlock it.";
    const [from] = await w.request({ method: "eth_requestAccounts" });
    if (Number(await w.request({ method: "eth_chainId" })) !== config.chainId) {
      await w.request({ method: "wallet_addEthereumChain", params: [{ chainId, chainName: config.name, rpcUrls: [config.rpc], nativeCurrency: { name: "ADI", symbol: "ADI", decimals: 18 }, blockExplorerUrls: [config.explorer] }] });
      if (Number(await w.request({ method: "eth_chainId" })) !== config.chainId) throw new Error(`Your wallet isn't on ${config.name}, so I sent nothing.`);
    }
    const all = saved(), at = {};
    for (const [i, name] of CONTRACTS.entries()) {
      const data = deployData(name, bytecode, at), of = print(data), step = `${i + 1} of ${CONTRACTS.length}, ${name}.`;
      if (all[name]?.of !== of) all[name] = { of, tries: [] }; // the code changed, so the old one doesn't count
      const me = all[name];
      if (me.address && (await there(me.address))) { at[name] = me.address; continue; }
      if (me.tries.length) {
        out.textContent = `Looking if ${name} arrived...`;
        const address = await arrived(me.tries); save(all);
        if (address) { me.address = at[name] = address; me.tries = []; save(all); continue; }
        if (me.tries.length && sure !== name) {
          sure = name; go.textContent = "Yes, send it again";
          const [seen, done] = [await nonce(from, "pending"), await nonce(from, "latest")];
          const what = seen > done ? "your wallet still has something on its way" : "ADI knows of nothing that's waiting from this wallet";
          throw new Error(`I can't find ${name}, and ${what}. If your wallet's activity shows nothing either, it was never sent, so press "Yes, send it again". If it does show it, wait, or you pay a second time.`);
        }
      }
      sure = ""; go.textContent = "Deploy with my wallet";
      const gas = `0x${((BigInt(await ask("eth_estimateGas", [{ from, data }, "pending"])) * 12n) / 10n).toString(16)}`;
      const next = { address: getCreateAddress({ from, nonce: await nonce(from, "pending") }) };
      me.tries.push(next); save(all);
      out.textContent = `${step} Say yes in your wallet...`;
      try { next.hash = await w.request({ method: "eth_sendTransaction", params: [{ from, data, gas, chainId }] }); save(all); } catch (e) {
        if (e.code !== 4001) {
          console.error(e);
          throw new Error(`I don't know if ${name} was sent. Your wallet said: "${e.message ?? e}"${e.code ? ` (${e.code})` : ""}. Press the button and I'll look.`);
        }
        me.tries.pop(); save(all);
        throw new Error("You said no in your wallet. Press the button to go on.");
      }
      out.textContent = `${step} Waiting for ADI...`;
      let r = null;
      for (let n = 0; n < 60 && !r; n++) { await wait(2_000); r = await ask("eth_getTransactionReceipt", [next.hash]).catch(() => null); }
      if (!r) throw new Error(`I don't know if ${name} worked. Press the button in a minute and I'll look.`);
      if (r.status !== "0x1") { me.tries.splice(me.tries.indexOf(next), 1); save(all); throw new Error(`${name} is in a block, but it failed. Press the button to try it again.`); }
      me.address = at[name] = r.contractAddress; me.tries = []; save(all);
    }
    out.textContent = `Done. Put this in config.js: contract: "${at.PostalVote}"`;
  } catch (e) { out.textContent = e.message; go.disabled = false; }
};
