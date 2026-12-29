// Everything that touches the wallet is in this file. It can only call ADI's bridge contract, and it never sends money.
export const BRIDGE = "0x5E5a72077dFB354Dfe61200b8f31fa491F9B9Cea"; // ADI's L1 Nullifier on Ethereum, it pays withdrawals out
export const TOGETHER = "0xcA11bde05977b3631167028862bE2a173976CA11"; // Multicall3, runs several calls in one transaction

const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const CLAIM = /^0x74beea82([0-9a-f]{2})+$/i; // finalizeDeposit, nothing else

export function transaction(items) {
  if (!items.length || !items.every((i) => CLAIM.test(i.data))) throw new Error("That isn't a claim");
  if (items.length === 1) return { to: BRIDGE, data: items[0].data, value: "0x0" };
  // aggregate3 with allowFailure off: if one claim can't go through, none of them do and the wallet shows it before you sign.
  const calls = items.map(({ data }) => {
    const bytes = data.slice(2), full = bytes.padEnd(Math.ceil(bytes.length / 64) * 64, "0");
    return word(BRIDGE) + word(0) + word(96) + word(bytes.length / 2) + full;
  });
  let at = calls.length * 32;
  const places = calls.map((c) => { const here = word(at); at += c.length / 2; return here; });
  return { to: TOGETHER, data: "0x82ad56cb" + word(32) + word(calls.length) + places.join("") + calls.join(""), value: "0x0" };
}

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const saidNo = (e) => e?.code === 4001 || /user (rejected|denied)/i.test(e?.message);
const text = (e) => `${e?.message ?? ""} ${e?.data?.message ?? ""}`;

/** What people really paid lately. Some wallets add a far bigger tip by themselves. Empty when the node won't say, then the wallet decides. */
async function fees(wallet) {
  try {
    const h = await wallet.request({ method: "eth_feeHistory", params: ["0xa", "latest", [50]] });
    const tips = h.reward.map(([t]) => Number(t)).sort((a, b) => a - b), tip = tips[Math.floor(tips.length / 2)], base = Number(h.baseFeePerGas.at(-1));
    if (!(tip >= 0 && base > 0)) return {};
    return { maxPriorityFeePerGas: "0x" + tip.toString(16), maxFeePerGas: "0x" + (base * 2 + tip).toString(16) };
  } catch { return {}; }
}

/** Asks the wallet to send these claims. Always answers { ok, say, hash?, sent }, it doesn't throw. */
export async function rescue(items, { wallet, reload, tell = () => {}, wait = pause }) {
  const no = (say, more = {}) => ({ ok: false, say, sent: [], ...more });
  if (!wallet) return no("I can't see a wallet in this browser. On a phone, open this page inside your wallet app.");
  let from, sent, hash;
  try {
    tell("Your wallet is asking you to connect.");
    [from] = await wallet.request({ method: "eth_requestAccounts" });
    await wallet.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1" }] });
    if (Number(await wallet.request({ method: "eth_chainId" })) !== 1) return no("Your wallet has to be on Ethereum for this. Nothing was sent.");
    tell("Checking nobody did it already...");
    const now = new Set((await reload()).map((i) => i.data));
    sent = items.filter((i) => now.has(i.data));
    if (!sent.length) return no("Somebody was faster, it's already been paid out. Nothing was sent.");
    const tx = { from, ...transaction(sent) };
    const gas = Number(await wallet.request({ method: "eth_estimateGas", params: [tx] }));
    tell("Look at it in your wallet. It should send 0 ETH, you only pay the fee.");
    hash = await wallet.request({ method: "eth_sendTransaction", params: [{ ...tx, ...(await fees(wallet)), gas: "0x" + Math.ceil(gas * 1.15).toString(16) }] });
  } catch (e) {
    if (saidNo(e)) return no("You said no in the wallet. Nothing was sent.");
    if (/insufficient funds/i.test(text(e))) return no("That wallet doesn't have enough ETH on Ethereum for the fee. Nothing was sent.");
    if (/revert/i.test(text(e))) return no("Ethereum wouldn't accept it right now. Nothing was sent, reload the page and try again.");
    return no("Something went wrong before I got an answer. Look in your wallet before you try again.");
  }
  tell("Sent. Waiting for Ethereum, that's usually under a minute.", hash);
  for (let i = 0; i < 60; i++) {
    // The node can hiccup here. The transaction is out, so keep asking.
    const r = await wallet.request({ method: "eth_getTransactionReceipt", params: [hash] }).catch(() => null);
    if (r) return Number(r.status) === 1 ? { ok: true, say: "Done.", hash, sent } : no("Ethereum took it, but it failed. You paid the fee and nobody's ADI moved.", { hash });
    await wait(4000);
  }
  return no("It's sent, but Ethereum is still waiting. Don't send it again, check the link.", { hash });
}
