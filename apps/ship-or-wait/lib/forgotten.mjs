// ADI that left ADI Chain and never got claimed on Ethereum, with the call that pays it out. Read only.
import { readFileSync } from "node:fs";
import { ADI_MAINNET } from "@adi-devtools/sdk";
import { adi, live, readMessage, BASE, MESSAGE, MESSENGER, NULLIFIER, WITHDRAWAL } from "./where.mjs";

// Every withdrawal up to this block was checked on that day. These were the ones still open.
const START = JSON.parse(readFileSync(new URL("./forgotten-start.json", import.meta.url), "utf8"));
const STRANGER = "0x000000000000000000000000000000000000dEaD"; // has nothing to do with any of it, so the test is honest
const PIECE = 10_000, BATCH = 20;

const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const hex = (n) => "0x" + n.toString(16);
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const CLAIMED = "0x8f31f052"; // isWithdrawalFinalized(uint256,uint256,uint256)
const FINALIZE = "0x74beea82"; // finalizeDeposit((uint256,uint256,uint256,address,uint16,bytes,bytes32[]))

function claimCall({ proof, nth, message }) {
  const body = message.padEnd(Math.ceil(message.length / 64) * 64, "0");
  return FINALIZE + word(32) + word(ADI_MAINNET.chainId) + word(proof.batchNumber) + word(proof.id) + word(BASE) + word(nth)
    + word(7 * 32) + word(8 * 32 + body.length / 2) + word(message.length / 2) + body
    + word(proof.proof.length) + proof.proof.map((p) => p.slice(2)).join("");
}

const cache = new WeakMap(); // per network: transaction -> its withdrawals. They only go in once there's a proof, and that never changes
async function withdrawalsIn(hashes, net) {
  if (!cache.has(net)) cache.set(net, new Map());
  const known = cache.get(net);
  for (const part of chunks(hashes.filter((h) => !known.has(h)), BATCH)) {
    const receipts = await net.adi(...part.map((h) => ["eth_getTransactionReceipt", [h]]));
    const found = part.flatMap((tx, i) => {
      const places = (receipts[i]?.l2ToL1Logs ?? []).flatMap((l, at) => (same(l.sender, MESSENGER) ? [{ at, nth: l.txIndexInL1Batch ?? l.transactionIndex }] : []));
      const messages = (receipts[i]?.logs ?? []).filter((l) => same(l.address, MESSENGER) && l.topics[0] === MESSAGE);
      return messages.map((l, k) => ({ tx, block: receipts[i].blockNumber, ...places[k], ...readMessage(l), message: l.data.slice(130, 130 + 2 * Number(BigInt("0x" + l.data.slice(66, 130)))) })).filter((w) => w.to);
    });
    const proofs = found.length ? await net.adi(...found.map((w) => ["zks_getL2ToL1LogProof", [w.tx, w.at]])) : [];
    const blocks = found.length ? await net.adi(...found.map((w) => ["eth_getBlockByNumber", [w.block, false]])) : [];
    found.forEach((w, i) => { w.proof = proofs[i]; w.left = new Date(Number(blocks[i].timestamp) * 1000).toISOString().slice(0, 10); });
    for (const tx of part) { const all = found.filter((w) => w.tx === tx); if (all.length && all.every((w) => w.proof)) known.set(tx, all); }
  }
  return hashes.flatMap((h) => known.get(h) ?? []);
}

/** Tries a claim without sending it. Null when Ethereum refuses it, throws when Ethereum didn't answer. */
async function gasFor(w, net) {
  try { return BigInt((await net.eth(["eth_estimateGas", [{ from: STRANGER, to: NULLIFIER, data: w.data }]]))[0]); }
  catch (e) { if (/revert/i.test(e.message)) return null; throw e; }
}

export async function forgotten(net = live, start = START) {
  const head = Number((await net.adi(["eth_blockNumber", []]))[0]), pieces = [];
  for (let b = start.block + 1; b <= head; b += PIECE) pieces.push(["eth_getLogs", [{ address: BASE, topics: [WITHDRAWAL], fromBlock: hex(b), toBlock: hex(Math.min(b + PIECE - 1, head)) }]]);
  const logs = [];
  for (const part of chunks(pieces, 10)) logs.push(...(await net.adi(...part)).flat());
  const all = await withdrawalsIn([...new Set([...start.open, ...logs.map((l) => l.transactionHash)])], net);

  const done = [];
  for (const part of chunks(all, BATCH)) done.push(...await net.eth(...part.map((w) => ["eth_call", [{ to: NULLIFIER, data: CLAIMED + word(ADI_MAINNET.chainId) + word(w.proof.batchNumber) + word(w.proof.id) }, "latest"]])));
  const claimed = (i) => BigInt(done[i]) === 1n;
  const open = all.filter((_, i) => !claimed(i)).map((w) => ({ ...w, data: claimCall(w) }));

  // Only offer what Ethereum would really pay out right now.
  const good = [];
  for (const part of chunks(open, 5)) (await Promise.all(part.map((w) => gasFor(w, net)))).forEach((gas, i) => { if (gas !== null) good.push({ ...part[i], gas }); });
  good.sort((a, b) => (a.amount === b.amount ? 0 : a.amount < b.amount ? 1 : -1));
  const [price] = await net.eth(["eth_gasPrice", []]);
  return {
    items: good.map((w) => ({ tx: w.tx, to: w.to, amount: adi(w.amount), left: w.left, gas: Number(w.gas), data: w.data })),
    total: adi(good.reduce((n, w) => n + w.amount, 0n)),
    gasPrice: BigInt(price).toString(),
    refused: open.length - good.length,
    since: start.day, waitingThen: start.open.length,
    claimedSince: start.open.filter((tx) => { const mine = all.flatMap((w, i) => (w.tx === tx ? [i] : [])); return mine.length > 0 && mine.every(claimed); }).length,
  };
}
