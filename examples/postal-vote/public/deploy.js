import config from "./config.js";
import { BYTECODE } from "./contract.js";
import { connect } from "./vote.js";

const ask = connect(config.rpc), go = document.getElementById("go"), out = document.getElementById("out"), id = `0x${config.chainId.toString(16)}`;
go.onclick = async () => {
  go.disabled = true;
  let hash;
  try {
    const w = window.ethereum;
    if (!w) throw new Error("You need a wallet like MetaMask for this.");
    const [from] = await w.request({ method: "eth_requestAccounts" });
    if (Number(await w.request({ method: "eth_chainId" })) !== config.chainId) {
      await w.request({ method: "wallet_addEthereumChain", params: [{ chainId: id, chainName: config.name, rpcUrls: [config.rpc], nativeCurrency: { name: "ADI", symbol: "ADI", decimals: 18 }, blockExplorerUrls: [config.explorer] }] });
      if (Number(await w.request({ method: "eth_chainId" })) !== config.chainId) throw new Error(`Your wallet isn't on ${config.name}, so I sent nothing.`);
    }
    const gas = `0x${((BigInt(await ask("eth_estimateGas", [{ from, data: BYTECODE }])) * 12n) / 10n).toString(16)}`;
    hash = await w.request({ method: "eth_sendTransaction", params: [{ from, data: BYTECODE, gas, chainId: id }] });
  } catch (e) { out.textContent = e.code === 4001 ? "You said no in your wallet, so nothing was sent." : e.message; go.disabled = false; return; }
  out.textContent = `Sent as ${hash}. Waiting for ADI...`;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2_000));
    const r = await ask("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (r) { out.textContent = r.status === "0x1" ? `Done. Put this in config.js: contract: "${r.contractAddress}"` : "It's in a block, but it failed."; return; }
  }
  out.textContent = `I don't know if it worked. Look up ${hash} before you try again.`;
};
