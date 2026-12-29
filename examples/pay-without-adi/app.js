import { Wallet } from "./ethers.js";

const $ = (id) => document.getElementById(id);
const api = async (path, body) => {
  let r;
  try { r = await fetch(path, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("The shop isn't answering. Check your connection and try again."); }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const money = (units) => (Number(units) / 10 ** config.decimals).toFixed(2);
const say = (text, tone = "", link) => {
  $("say").className = tone;
  $("say").replaceChildren(text);
  if (link) { const a = document.createElement("a"); a.href = link; a.rel = "noreferrer"; a.textContent = "See it in the explorer"; $("say").append(document.createElement("br"), a); }
};

const config = await api("/config");
let me; // { address, sign }
if (config.testMoney) $("demo").hidden = false;

async function balances() {
  const b = await api(`/balance?address=${me.address}`);
  $("who").textContent = `${me.address.slice(0, 6)}...${me.address.slice(-4)}`;
  $("adi").textContent = b.adi === "0.0" ? "0" : Number(b.adi).toFixed(4);
  $("usd").textContent = money(b.dollars);
  const enough = BigInt(b.dollars) >= BigInt(config.items.sticker.price);
  $("buy").disabled = !enough;
  $("note").textContent = enough ? "You sign, the shop pays the fee." : "This wallet doesn't have a dollar in it.";
}

async function busy(job) {
  const was = $("buy").disabled;
  for (const b of ["demo", "connect", "buy"]) $(b).disabled = true;
  try { await job(); } catch (e) {
    say(e.code === 4001 ? "You said no in your wallet, so nothing happened." : e.message, "bad");
    $("buy").disabled = was;
  } finally { $("demo").disabled = $("connect").disabled = false; }
}

$("demo").onclick = () => busy(async () => {
  say("Making a wallet and putting 5 test dollars in it...");
  // Lives in this tab only and holds play money. Never do this with real money.
  const w = Wallet.createRandom();
  await api("/test-money", { address: w.address });
  me = { address: w.address, sign: (s) => w.signTypedData(s.domain, s.types, s.message) };
  await balances();
  say("Your new wallet has 5 test dollars and no ADI at all.");
});

$("connect").onclick = () => busy(async () => {
  const eth = window.ethereum;
  if (!eth) throw new Error(config.testMoney ? "No wallet found in this browser. The test wallet works without one." : "No wallet found in this browser.");
  const [address] = await eth.request({ method: "eth_requestAccounts" });
  const n = config.network;
  // Wallets only sign for the network they're on.
  await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: n.chainIdHex }] }).catch((e) => {
    if (e.code !== 4902 && e.data?.originalError?.code !== 4902) throw e;
    return eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: n.chainIdHex, chainName: n.name, rpcUrls: [n.rpcUrl], blockExplorerUrls: [n.explorerUrl], nativeCurrency: { name: "ADI", symbol: "ADI", decimals: 18 } }] });
  });
  me = { address, sign: (s) => eth.request({ method: "eth_signTypedData_v4", params: [address, JSON.stringify({
    domain: s.domain, message: s.message, primaryType: "TransferWithAuthorization",
    types: { ...s.types, EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }] },
  })] }) };
  await balances();
  say("Connected.");
});

$("buy").onclick = () => busy(async () => {
  const order = await api("/order", { item: "sticker", from: me.address });
  say("Sign the payment in your wallet...");
  const signature = await me.sign(order.sign);
  say("The shop is sending it and paying the fee...");
  let o = await api("/pay", { id: order.id, from: me.address, signature });
  const link = `${config.network.explorerUrl}/tx/${o.tx}`;
  await balances();
  say("Paid. The shop can thank you now, but shouldn't ship yet, because it's not final on Ethereum.", "", link);
  watch(order.id, link);
});

let watching = 0;
async function watch(id, link) {
  const mine = ++watching;
  while (mine === watching) {
    await new Promise((r) => setTimeout(r, 5000));
    const o = await api(`/order?id=${id}`).catch(() => null); // a blip, ask again in 5 seconds
    if (mine !== watching) return;
    if (o?.status === "final") return say("Final. Nobody can take this payment back, so now the sticker ships.", "ok", link);
    if (o?.status === "failed") return say("The payment didn't stick. Nothing was bought.", "bad", link);
  }
}
