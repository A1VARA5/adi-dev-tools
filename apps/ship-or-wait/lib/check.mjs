import { ADI_MAINNET, ADI_TESTNET, L2_CONTRACTS, getFinalityStatus, getTransactionFinality } from "@adi-devtools/sdk";

const NETS = { mainnet: ADI_MAINNET, testnet: ADI_TESTNET };
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();

export async function call(url, method, params) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(8_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  if (!("result" in j)) throw new Error("the node gave half an answer");
  return j.result;
}
export const node = (network) => ({ send: (method, params) => call(NETS[network].rpcUrl, method, params) });

/** "1.5" with 6 decimals is 1500000. Null when it isn't a clean positive number. */
function units(text, decimals) {
  const m = /^(\d{1,30})(?:\.(\d+))?$/.exec(text);
  if (!m || (m[2] ?? "").length > decimals) return null;
  const n = BigInt(m[1] + (m[2] ?? "").padEnd(decimals, "0"));
  return n > 0n ? n : null;
}
function human(n, decimals) {
  const s = (n < 0n ? -n : n).toString().padStart(decimals + 1, "0");
  return (n < 0n ? "-" : "") + (decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}`.replace(/\.?0+$/, "") : s);
}

/**
 * answer: "ship"                 final on Ethereum, and the right address got at least that much
 *         "wait"                 everything's right so far, but it isn't final
 *         "no"                   I saw it, and it failed, went elsewhere, was too little, the wrong token or testnet money
 *         "final_but_unchecked"  final, but nobody told me who should've been paid what
 *         "unknown"              I couldn't check, or the node hasn't seen it. Treat it like "wait"
 */
export async function checkPayment({ tx, to, amount, token, network = "mainnet" }, connect = node) {
  const say = (answer, why, more = {}) => ({ answer, why, network, tx, ...more });
  if (!/^0x[0-9a-f]{64}$/i.test(tx ?? "")) return say("unknown", "That's not a transaction hash. It's 0x and 64 characters.");
  if (!NETS[network]) return say("unknown", "The network is mainnet or testnet.");
  if (to !== undefined && !ADDRESS.test(to)) return say("unknown", "The address that should've been paid isn't a real address.");
  const native = token?.toUpperCase() === "ADI";
  if (!native && token !== undefined && !ADDRESS.test(token)) return say("unknown", 'The token is an address, or "ADI".');
  const contract = native ? null : token ?? (network === "mainnet" ? L2_CONTRACTS.usdc : undefined);
  if (amount !== undefined && !native && !contract) return say("unknown", "There's no USDC on testnet, so tell me which token.");

  try {
    const rpc = connect(network);
    const t = await rpc.send("eth_getTransactionByHash", [tx]);
    if (!t) {
      const other = network === "mainnet" ? await connect("testnet").send("eth_getTransactionByHash", [tx]).catch(() => null) : null;
      return other ? say("no", "That's a testnet transaction, so it's play money.") : say("unknown", `ADI's ${network} node doesn't know that transaction. Maybe it was just sent, maybe it doesn't exist. Don't ship, ask again in a minute.`);
    }
    const explorer = `${NETS[network].explorerUrl}/tx/${tx}`;
    if (!t.blockNumber) return say("wait", "It's sent, but it isn't in a block yet.", { explorer });

    const [receipt, finality, chain, block, places] = await Promise.all([
      rpc.send("eth_getTransactionReceipt", [tx]), getTransactionFinality(rpc, tx), getFinalityStatus(rpc), rpc.send("eth_getBlockByNumber", [t.blockNumber, false]),
      native ? 18 : amount !== undefined && contract ? rpc.send("eth_call", [{ to: contract, data: "0x313ce567" }, "latest"]).then(Number) : null,
    ]);
    if (!receipt || !finality) return say("unknown", "ADI's node gave half an answer. Ask again in a minute.", { explorer });
    const more = { explorer, stage: finality.stage, ...(block?.timestamp && { at: new Date(Number(block.timestamp) * 1000).toISOString() }) };
    if (receipt.status !== "0x1") return say("no", "The transaction failed, so don't count it as a payment. If it came from the bridge, look at the wallet's balance, the ADI can be there anyway.", more);

    let checked = false;
    if (to && amount !== undefined) {
      if (!Number.isInteger(places) || places < 0 || places > 36) return say("unknown", "That token doesn't say how many decimals it has.", more);
      const want = units(amount, places);
      if (want === null) return say("unknown", `The amount has to be a number above zero with ${places} decimals at most, like 12.50.`, more);
      let got = 0n;
      const payers = new Set(native && same(t.to, to) ? [t.from] : []);
      if (native) got = same(t.to, to) ? BigInt(t.value) : 0n;
      else for (const l of receipt.logs) {
        if (!same(l.address, contract) || l.topics[0] !== TRANSFER || l.topics.length !== 3) continue;
        const [from, dest] = l.topics.slice(1).map((x) => "0x" + x.slice(26));
        if (same(dest, to)) { got += BigInt(l.data); payers.add(from); }
        if (same(from, to)) got -= BigInt(l.data);
      }
      more.received = human(got, places);
      if (payers.size) more.from = [...payers].slice(0, 5);
      if (got < want) return say("no", got > 0n ? `Only ${more.received} arrived, not ${amount}.` : `That address didn't end up with any of it${native ? ". I only see ADI sent straight to it" : ""}.`, more);
      checked = true;
    }
    if (finality.stage !== "executed") {
      more.blocksLeft = Math.max(0, Number(t.blockNumber) - chain.lastExecutedBlock);
      return say("wait", "It's in, but Ethereum hasn't proven it yet. Don't ship.", more);
    }
    if (!checked) return say("final_but_unchecked", "It's final. I don't know who should've been paid or how much, so I can't say ship. Give me the address and the amount.", more);
    return say("ship", `Final on Ethereum, ${more.received} arrived. Check it's your customer's wallet and not an old payment, and count this transaction for one order only.`, more);
  } catch {
    return say("unknown", "ADI's node didn't answer. Don't ship because of this, ask again in a minute.");
  }
}
