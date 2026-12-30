// Is ADI's bridge working right now? Reads what really happened to the last deposits. Read only.
import { adi, ask, live, DIAMOND, NEW_DEPOSIT, ROUTER } from "./where.mjs";

const PIECE = 10_000, PIECES = 10, DAYS = 14; // most blocks a public node gives at once. 100,000 blocks are about 14 days
const LATELY = 3 * 24 * 60; // minutes. ADI gets about one deposit a day
const STUCK = 30, LATE = 180; // minutes. A deposit takes a few, ADI says proving takes about 75
/** Tries again when it fails. Throws the last error. */
export async function patient(work, tries) {
  for (let i = 1; ; i++) try { return await work(); } catch (e) { if (i >= tries) throw e; }
}
// The only free node I found that still has two weeks of deposits. It answers in 0.3 seconds or hangs, so ask again quickly.
const OLD = ["https://rpc.mevblocker.io"];
export const watch = { ...live, old: async (...calls) => (await Promise.all(chunks(calls, 5).map((part) => patient(() => ask(OLD, part, 2_500), 6)))).flat() };

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
const hex = (n) => "0x" + n.toString(16);
const time = (block) => Number(block.timestamp) * 1000;

function stateOf(list, now) {
  if (list.some((d) => d.result === "stuck")) return "stuck";
  const done = list.filter((d) => d.result !== "waiting");
  if (!done.length) return "quiet";
  if (done[0].result === "failed") return "failing";
  if (done.slice(0, 3).some((d) => d.result === "failed")) return "mixed";
  // People who pick their own gas get through while ADI's page still sends too little. So a failure only
  // counts as solved when that much gas worked again, or when nothing failed for a few days.
  const open = done.some((d, i) => d.result === "failed" && now - Date.parse(d.at) < LATELY * 60_000 && !done.slice(0, i).some((x) => x.gas <= d.gas));
  return open ? "mixed" : "working";
}

export async function bridgeNow(net = watch, now = Date.now()) {
  const head = Number((await net.eth(["eth_blockNumber", []]))[0]);
  const [found, [{ lastExecutedBlock }]] = await Promise.all([
    net.old(...Array.from({ length: PIECES }, (_, i) => ["eth_getLogs", [{ address: DIAMOND, topics: [NEW_DEPOSIT], fromBlock: hex(head - PIECE * (i + 1) + 1), toBlock: hex(head - PIECE * i) }]])),
    net.adi(["zks_getFinalityStatus", []]),
  ]);
  const logs = found.flat().sort((a, b) => Number(b.blockNumber) - Number(a.blockNumber) || Number(b.logIndex ?? 0) - Number(a.logIndex ?? 0));
  const [proven] = await net.adi(["eth_getBlockByNumber", [hex(lastExecutedBlock), false]]);

  const list = [];
  for (const part of chunks(logs, 10)) {
    const hashes = part.map((l) => "0x" + l.data.slice(66, 130));
    const [blocks, answers] = await Promise.all([
      net.eth(...part.map((l) => ["eth_getBlockByNumber", [l.blockNumber, false]])),
      net.adi(...hashes.flatMap((h) => [["eth_getTransactionByHash", [h]], ["eth_getTransactionReceipt", [h]]])),
    ]);
    part.forEach((l, i) => {
      const tx = answers[i * 2], receipt = answers[i * 2 + 1], at = time(blocks[i]), one = { tx: hashes[i], ethereum: l.transactionHash, at: new Date(at).toISOString() };
      if (!tx || !receipt) return list.push({ ...one, result: now - at > STUCK * 60_000 ? "stuck" : "waiting", amount: null });
      list.push({ ...one, result: receipt.status === "0x1" ? "worked" : "failed", amount: same(tx.to, ROUTER) ? null : adi(tx.value), gas: Number(tx.gas), used: Number(receipt.gasUsed), otherWallet: !same(tx.refundRecipient ?? tx.from, tx.to) });
    });
  }

  const done = list.filter((d) => d.result === "worked" || d.result === "failed");
  const change = done.findIndex((d) => d.result !== done[0].result);
  const minutes = Math.floor((now - time(proven)) / 60_000);
  return {
    checked: new Date(now).toISOString(), days: DAYS,
    deposits: { state: stateOf(list, now), inARow: change < 0 ? done.length : change, lastWorked: done.find((d) => d.result === "worked")?.at ?? null, list },
    withdrawals: { state: minutes > LATE ? "late" : "working", minutes },
  };
}
