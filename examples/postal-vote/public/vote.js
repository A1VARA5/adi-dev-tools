// Everything that talks to the chain. No page in here, so the tests run the same code.
// `ask(method, params)` is a JSON-RPC call that gives the result or throws.
import { Interface, Transaction, Wallet, decodeBase64, encodeBase64, hexlify, randomBytes, toBeHex } from "./lib/ethers.js";
import { ABI } from "./contract.js";

const face = new Interface(ABI);
export const CAST_GAS = 50_000n; // a vote took 38,820 on ADI testnet, 30 Dec 2026
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** JSON-RPC over fetch. Calls made in the same moment travel together, because ADI blocks you for 5 minutes after too many. */
export function connect(url, { timeout = 12_000 } = {}) {
  let queue = [], n = 0;
  async function flush() {
    const batch = queue; queue = [];
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(batch.map(({ id, method, params }) => ({ jsonrpc: "2.0", id, method, params }))), signal: AbortSignal.timeout(timeout) });
      const answers = await r.json();
      if (!Array.isArray(answers)) throw new Error(answers?.error?.message ?? `ADI answered ${r.status}`);
      for (const q of batch) {
        const a = answers.find((x) => x.id === q.id);
        if (a && "result" in a) q.ok(a.result);
        else q.no(Object.assign(new Error(a?.error?.message ?? "no answer"), { code: a?.error?.code, data: a?.error?.data }));
      }
    } catch (e) { for (const q of batch) q.no(e); }
  }
  return (method, params = []) => new Promise((ok, no) => { if (queue.push({ id: ++n, method, params, ok, no }) === 1) setTimeout(flush, 5); });
}

// The key travels in the part of the link after #, which browsers never send to a server.
export const keyToText = (key) => encodeBase64(key).replaceAll("+", "-").replaceAll("/", "_").replace("=", "");
export function textToKey(text) {
  if (!/^[\w-]{43}$/.test(text)) return null;
  const key = hexlify(decodeBase64(text.replaceAll("-", "+").replaceAll("_", "/") + "="));
  try { new Wallet(key); return key; } catch { return null; }
}
export const newKeys = (n) => Array.from({ length: n }, () => hexlify(randomBytes(32)));
export const addressOf = (key) => new Wallet(key).address;

/** What a ballot needs for its fee at today's price, times 3 in case it goes up. In wei. */
export const postage = async (ask) => BigInt(await ask("eth_gasPrice")) * CAST_GAS * 3n;

export const createData = ({ question, options, closes, keys }) => face.encodeFunctionData("create", [question, options, closes, keys.map(addressOf)]);

const plain = (v) => {
  const papers = [...v.papers.slice(2).matchAll(/../g)].map((x) => parseInt(x[0], 16));
  return { host: v.host, closes: Number(v.closes), question: v.question, options: [...v.options], papers, counts: v.options.map((_, i) => papers.filter((p) => p === i + 1).length), back: papers.filter(Boolean).length };
};
const read = async (ask, to, f, args, block = "latest") => face.decodeFunctionResult(f, await ask("eth_call", [{ to, data: face.encodeFunctionData(f, args) }, block]));

/** The ballot and its vote, or null if this address isn't a ballot. `choice` is 0 while it's unused. */
export async function readBallot(ask, contract, who, block) {
  const { id, number, v } = await read(ask, contract, "ballot", [who], block);
  if (id === 0n) return null;
  const vote = plain(v);
  return { id: Number(id), number: Number(number), choice: vote.papers[Number(number) - 1], vote };
}
export const readVote = async (ask, contract, id) => plain((await read(ask, contract, "read", [id]))[0]);

/**
 * How the papers looked in the last block that's proven on Ethereum. ADI answers questions about old
 * blocks, so asking the same thing there tells you which ballots are final. null means nobody knows.
 */
export async function finalPapers(ask, contract, id) {
  let block;
  try { block = toBeHex((await ask("zks_getFinalityStatus")).lastExecutedBlock); } catch { return null; }
  try { return plain((await read(ask, contract, "read", [id], block))[0]).papers; } catch (e) {
    // The vote is younger than that block. A node that's down says nothing about it.
    return e.data?.startsWith?.(face.getError("NoSuchVote").selector) || /could not decode|revert/i.test(e.message) ? [] : null;
  }
}

/**
 * Casts the vote and then asks the contract what it has, because that's the only thing that counts.
 * Gives { phase: "counted" | "unknown" | "refused", why, hash, ballot }.
 */
export async function cast(ask, { contract, chainId, key, choice, onHash = () => {}, every = 2_000, giveUp = 90_000 }) {
  const me = new Wallet(key), data = face.encodeFunctionData("cast", [choice]);
  const [gasPrice, balance, nonce, estimate] = await Promise.all([
    ask("eth_gasPrice"), ask("eth_getBalance", [me.address, "latest"]), ask("eth_getTransactionCount", [me.address, "latest"]),
    ask("eth_estimateGas", [{ from: me.address, to: contract, data }]).catch((e) => ({ error: e })),
  ]);
  if (estimate.error) {
    const why = reason(estimate.error);
    if (why) return { phase: "refused", why };
    throw estimate.error;
  }
  const gasLimit = (BigInt(estimate) * 12n) / 10n;
  const most = BigInt(balance) / gasLimit;
  if (most < BigInt(gasPrice)) return { phase: "refused", why: "Postage" };
  const raw = await me.signTransaction({ type: 2, chainId, nonce: Number(nonce), to: contract, data, gasLimit, maxFeePerGas: most < 2n * BigInt(gasPrice) ? most : 2n * BigInt(gasPrice), maxPriorityFeePerGas: 0n });
  const hash = hashOf(raw);
  onHash(hash);
  // A lost answer isn't a no. Look at the ballot whatever happens here.
  await ask("eth_sendRawTransaction", [raw]).catch(() => {});
  for (const end = Date.now() + giveUp; Date.now() < end; await wait(every)) {
    try {
      const ballot = await readBallot(ask, contract, me.address);
      // Somebody with the same link can be faster, so look at what it voted, not just that it did.
      if (ballot?.choice) return ballot.choice === choice ? { phase: "counted", hash, ballot } : { phase: "refused", why: "AlreadyCast", hash, ballot };
      const receipt = await ask("eth_getTransactionReceipt", [hash]);
      if (receipt?.status === "0x0") return { phase: "refused", why: ballot && ballot.vote.closes * 1000 <= Date.now() ? "Closed" : "Failed", hash };
    } catch { /* ask again */ }
  }
  return { phase: "unknown", hash };
}
const hashOf = (raw) => Transaction.from(raw).hash;

/** Is this vote over? Asks ADI, because the clock on somebody's computer can be wrong. */
export async function isOver(ask, contract, who) {
  try { await ask("eth_estimateGas", [{ from: who, to: contract, data: face.encodeFunctionData("cast", [1]) }]); return false; } catch (e) {
    const why = reason(e);
    if (!why) throw e;
    return why === "Closed";
  }
}

/** The contract's own word for why not, or "" when it's something else, like a node that's down. */
export function reason(e) {
  const data = [e?.data, e?.data?.data, e?.error?.data, e?.cause?.data].find((d) => typeof d === "string" && d.length >= 10);
  try { return face.parseError(data)?.name ?? ""; } catch { return ""; }
}
