// Watches an address on ADI and tells you when money that arrived there is final. It doesn't know your
// orders, so check the amount and who paid before you ship.
//
//   node watch.mjs 0xYourAddress
//   node watch.mjs 0xYourAddress --webhook https://your-shop.example/paid
//
// Read only. It needs no key and no ADI.
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Interface, formatUnits, getAddress, id, toBeHex, zeroPadValue } from "ethers";
import { ADI_MAINNET, ADI_TESTNET, L2_CONTRACTS, getFinalityStatus } from "@adi-devtools/sdk";

const TRANSFER = new Interface(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const STEP = 5_000; // ADI's nodes refuse more than 10,000 blocks at once

/** The transfers that arrived in these blocks, oldest first. */
async function arrivals(rpc, token, to, first, last) {
  const logs = await rpc.send("eth_getLogs", [{ address: token, fromBlock: toBeHex(first), toBlock: toBeHex(last), topics: [id("Transfer(address,address,uint256)"), null, zeroPadValue(to, 32)] }]);
  return logs.map((l) => {
    const { from, value } = TRANSFER.parseLog(l).args;
    return { id: `${l.transactionHash}:${Number(l.logIndex)}`, from, to, amount: value.toString(), token, tx: l.transactionHash, block: Number(l.blockNumber) };
  }).filter((p) => p.amount !== "0"); // anybody can send you 0, that's not a payment
}

/**
 * One round. It never keeps a list of "waiting" payments, it reads the blocks again once
 * Ethereum has proven them. So if a block changes before that, you never hear about the wrong one.
 *
 * `state.final` only moves after `onFinal` worked. If your shop is down you get it again later,
 * which means you can get the same one twice. Use `id` to ignore the second.
 */
export async function round(rpc, { token, to, state, save = () => {}, onSeen = () => {}, onFinal }) {
  const status = await getFinalityStatus(rpc);
  state.final ??= status.lastExecutedBlock;
  state.seen ??= status.lastSealedBlock;
  while (state.seen < status.lastSealedBlock) {
    const last = Math.min(state.seen + STEP, status.lastSealedBlock);
    for (const p of await arrivals(rpc, token, to, state.seen + 1, last)) await onSeen(p);
    state.seen = last;
  }
  while (state.final < status.lastExecutedBlock) {
    const last = Math.min(state.final + STEP, status.lastExecutedBlock);
    for (const p of await arrivals(rpc, token, to, state.final + 1, last)) await onFinal(p);
    state.final = last;
    await save(state);
  }
}

const mac = (secret, time, body) => createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");

export async function deliver(url, secret, payment) {
  const body = JSON.stringify({ event: "payment.final", ...payment });
  const time = Math.floor(Date.now() / 1000).toString();
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-time": time, "x-signature": mac(secret, time, body) }, body, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`your webhook answered ${r.status}`);
}

/** For your shop: is this webhook really from us, and fresh? `body` is the raw text, before JSON.parse. */
export function isGenuine(secret, headers, body, now = Date.now() / 1000) {
  const time = headers["x-time"] ?? "", got = Buffer.from(headers["x-signature"] ?? ""), want = Buffer.from(mac(secret, time, body));
  return Math.abs(now - Number(time)) < 300 && got.length === want.length && timingSafeEqual(got, want);
}

/** A plain JSON-RPC sender. Same shape as an ethers provider, but it says when the node is busy. */
export const connect = (url) => ({
  async send(method, params) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`ADI's node answered ${r.status}`);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j.result;
  },
});

async function main() {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { webhook: { type: "string" }, testnet: { type: "boolean" }, token: { type: "string" }, decimals: { type: "string", default: "6" }, from: { type: "string" }, every: { type: "string", default: "15" } } });
  if (!positionals[0]) throw new Error("Tell me which address: node watch.mjs 0xYourAddress");
  if (o.testnet && !o.token) throw new Error("There's no USDC on testnet, so add --token 0xYourTestToken");
  const net = o.testnet ? ADI_TESTNET : ADI_MAINNET;
  const to = getAddress(positionals[0]), token = getAddress(o.token ?? L2_CONTRACTS.usdc);
  const secret = process.env.WEBHOOK_SECRET;
  if (o.webhook && (secret ?? "").length < 32) throw new Error("Set WEBHOOK_SECRET to a long random text (32 characters or more), so your shop can tell it's really you");
  const file = `state-${net.chainId}-${token}-${to}.json`;
  let state = {};
  try { state = JSON.parse(readFileSync(file, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (o.from) state = { final: Number(o.from) - 1, seen: state.seen };
  // Write next to it, then swap, so a crash can't leave half a file.
  const save = (s) => { writeFileSync(`${file}.new`, JSON.stringify({ final: s.final })); renameSync(`${file}.new`, file); };
  const line = (word, p) => console.log(`${new Date().toTimeString().slice(0, 8)}  ${word}  ${formatUnits(p.amount, Number(o.decimals))} from ${p.from}  ${net.explorerUrl}/tx/${p.tx}`);

  console.log(`Watching ${to} on ${net.name}. Leave it running, Ctrl+C stops it.`);
  for (;;) {
    try {
      await round(connect(net.rpcUrl), { token, to, state, save, onSeen: (p) => line("in, don't ship", p), onFinal: async (p) => { if (o.webhook) await deliver(o.webhook, secret, p); line("final        ", p); } });
    } catch (e) { console.error(`${new Date().toTimeString().slice(0, 8)}  ${e.message}. Trying again.`); }
    await new Promise((r) => setTimeout(r, Number(o.every) * 1000));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exit(1); });
