const $ = (id) => document.getElementById(id);
const get = async (path) => { const j = await (await fetch(path)).json(); if (j.error) throw new Error(j.error); return j; };
const say = (text, link) => {
  $("say").replaceChildren(text);
  if (link) { const a = document.createElement("a"); a.href = link; a.textContent = "See it in the explorer"; $("say").append(" ", a); }
};
const agent = await get("agent");
$("name").textContent = agent.name;
$("about").textContent = agent.description;
$("go").disabled = false;

let plan;
async function connect() {
  const eth = window.ethereum;
  if (!eth) throw new Error("No wallet found. Open this page in the browser where MetaMask lives.");
  const [from] = await eth.request({ method: "eth_requestAccounts" });
  await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: agent.chain.chainId }] }).catch((e) => {
    if (e.code !== 4902 && e.data?.originalError?.code !== 4902) throw e;
    return eth.request({ method: "wallet_addEthereumChain", params: [agent.chain] });
  });
  const p = await get(`plan?from=${from}`);
  if (!p.enough) return say(`${from} has ${Number(p.balance).toFixed(4)} ADI and this needs about ${Number(p.cost).toFixed(4)}, plus a bit extra. Pick another wallet or top it up.`);
  plan = p;
  $("go").textContent = `Register as agent ${p.id}`;
  say(`Ready. Wallet ${from}, about ${Number(p.cost).toFixed(4)} ADI. You still confirm it in your wallet.`);
}

async function register() {
  const eth = window.ethereum;
  // The wallet may have moved to another network or account since.
  const [chain, [now]] = await Promise.all([eth.request({ method: "eth_chainId" }), eth.request({ method: "eth_accounts" })]);
  if (Number(chain) !== Number(agent.chain.chainId) || now?.toLowerCase() !== plan.tx.from.toLowerCase()) { plan = null; $("go").textContent = "Connect wallet"; throw new Error("Your wallet changed network or account. Connect again."); }
  say("Confirm it in your wallet...");
  const tx = await eth.request({ method: "eth_sendTransaction", params: [plan.tx] });
  $("go").hidden = true; // sent, so never offer to send it twice
  say("Sent. Waiting for ADI...");
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const r = await get(`result?tx=${tx}&from=${plan.tx.from}`).catch(() => ({ waiting: true }));
    if (r.failed) return say("ADI refused it, so there's no agent.", r.link);
    if (r.id) { $("name").textContent = `You're agent ${r.id}.`; return say(`${agent.name} is on ADI.`, r.link); }
  }
}

$("go").onclick = async () => {
  $("go").disabled = true;
  try { await (plan ? register() : connect()); } catch (e) { say(e.code === 4001 ? "You said no in your wallet, so nothing happened." : e.message); }
  $("go").disabled = false;
};
