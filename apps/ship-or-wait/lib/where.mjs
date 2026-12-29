// "Where's my ADI?" Follows money over ADI's bridge, both ways. Read only.
import { ADI_MAINNET, L1_TOKEN_CONTRACTS } from "@adi-devtools/sdk";

export const DIAMOND = "0x0583ef2b6416cb7b287406438b940e4d99680c5b"; // ADI on Ethereum
export const NULLIFIER = "0x5E5a72077dFB354Dfe61200b8f31fa491F9B9Cea"; // knows which withdrawals were claimed
export const MESSENGER = "0x0000000000000000000000000000000000008008", BASE = "0x000000000000000000000000000000000000800a", ROUTER = "0x0000000000000000000000000000000000010003";
export const NEW_DEPOSIT = "0x4531cd5795773d7101c17bdeb9f5ab7f47d7056017506f937083be5d6e77a382";
export const MESSAGE = "0x3a36e47291f4201faf137fab081d92295bce2d53be2c6ca68ba82c7faa9ce241";
export const WITHDRAWAL = "0x2717ead6b9200dd235aad468c9809ea400fe33ac69b5bfaa6d3e90fc922b6398";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const ALIAS = 0x1111000000000000000000000000000000001111n;
const BRIDGE = "https://bridge.adifoundation.ai";
const HELP = "Ask on ADI's official Discord, the link is on adi.foundation. Never give anyone your seed phrase, and ignore whoever DMs you first.";

const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const hex = (n) => "0x" + n.toString(16);
const short = (a) => `${a.slice(0, 6)}...${a.slice(-4)}`;
export const adi = (wei) => { const s = BigInt(wei).toString().padStart(19, "0"); return `${s.slice(0, -18)}.${s.slice(-18)}`.replace(/\.?0+$/, ""); };
const nice = (wei) => { const [a, b = ""] = adi(wei).split("."); const cut = b.slice(0, 4).replace(/0+$/, ""); return BigInt(wei) > 0n && a === "0" && !cut ? "less than 0.0001 ADI" : `${a}${cut ? `.${cut}` : ""} ADI`; };

const ETHEREUM = ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"];
async function post(url, body, wait) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(wait) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
/** Sends all calls in one request. Every call has to work, or it throws. */
export async function ask(urls, calls, wait = 8_000) {
  let last;
  for (const url of urls) try {
    const answers = [].concat(await post(url, calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params })), wait));
    const out = [];
    for (const a of answers) { if (a.error || a.id == null) throw new Error(a.error?.message ?? "bad answer"); out[a.id] = a.result; }
    if (answers.length !== calls.length) throw new Error("half an answer");
    return out;
  } catch (e) { last = e; }
  throw last;
}
export const live = { adi: (...calls) => ask([ADI_MAINNET.rpcUrl], calls), eth: (...calls) => ask(ETHEREUM, calls) };

/** Reads the amount and the receiver out of a withdrawal message. Null if it isn't plain ADI. */
export function readMessage(log) {
  const m = log.data.slice(2 + 128); // skip offset and length
  if (!same("0x" + log.topics[1].slice(26), BASE) || !m.startsWith("6c0960f9")) return null;
  return { to: "0x" + m.slice(8, 48), amount: BigInt("0x" + m.slice(48, 112)) };
}

/**
 * answer: arrived, other_wallet, on_the_way, not_sent, proving, claim_it, back_on_ethereum,
 *         wallet, not_bridge, needs_help, unknown
 */
export async function whereIsMyAdi(query, net = live, now = Date.now()) {
  const q = (query ?? "").trim();
  const say = (answer, title, why, next = [], more = {}) => ({ answer, title, why, next, ...more });
  try {
    if (/^0x[0-9a-f]{40}$/i.test(q)) return await wallet(q.toLowerCase(), net, say);
    if (!/^0x[0-9a-f]{64}$/i.test(q)) return say("unknown", "That's not a hash or a wallet.", "Paste a transaction hash (0x and 64 characters) or a wallet address (0x and 40).");
    const [[onAdi, receipt], [onEth, ethReceipt]] = await Promise.all([net.adi(["eth_getTransactionByHash", [q]], ["eth_getTransactionReceipt", [q]]), net.eth(["eth_getTransactionByHash", [q]], ["eth_getTransactionReceipt", [q]])]);
    if (onAdi) return onAdi.type === "0x7f" ? await deposit(onAdi, receipt, net, say) : await withdrawal(onAdi, receipt, net, say);
    if (!onEth) return say("unknown", "I can't find it.", "Neither Ethereum nor ADI knows this transaction. If you just sent it, give it a minute. If not, check you copied all of it.");
    if (!ethReceipt) return say("on_the_way", "Still waiting on Ethereum.", "Ethereum hasn't put it in a block yet, so nothing has moved.", ["Wait, or speed it up in your wallet."]);
    if (ethReceipt.status !== "0x1") return say("not_sent", "It never left.", "The Ethereum transaction failed, so your money is still in the wallet you sent it from. You only lost the fee.", ["Check your balance on Ethereum before you try again."]);
    const sent = ethReceipt.logs.filter((l) => same(l.address, DIAMOND) && l.topics[0] === NEW_DEPOSIT).map((l) => "0x" + l.data.slice(66, 130));
    if (!sent.length) {
      const moved = ethReceipt.logs.find((l) => same(l.address, L1_TOKEN_CONTRACTS.mainnet) && l.topics[0] === TRANSFER);
      return moved
        ? say("not_bridge", "It's still on Ethereum.", `This moved ${nice(moved.data)} to ${"0x" + moved.topics[2].slice(26)} on Ethereum. It didn't go through the bridge, so nothing arrives on ADI Chain.`, [`If that's your wallet, move it over at ${BRIDGE}.`, "If you don't know that address, don't send more."])
        : say("not_bridge", "This isn't an ADI deposit.", "It worked on Ethereum, but it didn't use ADI's bridge.");
    }
    const [tx, r] = await net.adi(["eth_getTransactionByHash", [sent[0]]], ["eth_getTransactionReceipt", [sent[0]]]);
    if (tx && r) return await deposit(tx, r, net, say);
    const [block] = await net.eth(["eth_getBlockByNumber", [ethReceipt.blockNumber, false]]);
    const minutes = block ? Math.floor((now / 1000 - Number(block.timestamp)) / 60) : 0;
    return minutes < 30
      ? say("on_the_way", "On its way.", "It left Ethereum and ADI hasn't picked it up yet. That's normal, give it a few minutes.", ["Don't send it again."])
      : say("needs_help", "It's taking too long.", `It left Ethereum ${minutes} minutes ago and ADI still hasn't picked it up.`, ["Don't send it again.", HELP]);
  } catch {
    return say("unknown", "I couldn't check.", "ADI or Ethereum didn't answer me. That says nothing about your money, ask again in a minute.");
  }
}

async function deposit(tx, receipt, net, say) {
  if (!receipt) return say("on_the_way", "Almost there.", "ADI has it but it isn't in a block yet.", ["Don't send it again."]);
  const more = { explorer: `${ADI_MAINNET.explorerUrl}/tx/${tx.hash}` };
  const worked = receipt.status === "0x1";
  if (same(tx.to, ROUTER)) {
    if (!worked) return say("needs_help", "The token didn't make it.", "Your token is still locked in the bridge on Ethereum. It's not gone, but it has to be claimed back there.", ["Don't send more.", HELP], more);
    const minted = receipt.logs.find((l) => l.topics[0] === TRANSFER && l.topics.length === 3 && /^0x0+$/.test(l.topics[1]));
    const to = minted && "0x" + minted.topics[2].slice(26);
    return say("arrived", "It arrived.", to ? `Your token is on ADI Chain in ${to}.` : "The token deposit worked on ADI Chain.", minted ? [`Can't see it? Import this token in your wallet: ${minted.address}`] : [], { ...more, wallet: to });
  }
  const fee = BigInt(receipt.gasUsed) * BigInt(tx.gasPrice), minted = BigInt(tx.toMint ?? tx.value), owner = tx.refundRecipient ?? tx.from;
  const add = "Can't see it? Your wallet has to be on ADI Chain: chain ID 36900, RPC https://rpc.adifoundation.ai";
  if (worked) return say("arrived", "It arrived.", `${nice(tx.value)} is on ADI Chain in ${tx.to}.`, [add], { ...more, wallet: tx.to, amount: adi(tx.value) });

  // The last step failed. The bridge still creates the ADI, and all of it goes to the refund wallet.
  const amount = minted - fee;
  // A smart contract wallet gets a different address on ADI, and nobody has a key for that one.
  const original = "0x" + ((BigInt(owner) - ALIAS + (1n << 160n)) % (1n << 160n)).toString(16).padStart(40, "0");
  const [[balance], [code]] = await Promise.all([net.adi(["eth_getBalance", [owner, "latest"]]), net.eth(["eth_getCode", [original, "latest"]])]);
  if (code !== "0x" && !code.startsWith("0xef0100")) return say("needs_help", "It's at an address you can't open.", `You sent it from a smart contract wallet. The ${nice(amount)} ended up on ADI Chain at ${owner}, which isn't your normal address.`, ["Don't send more.", HELP], { ...more, wallet: owner, amount: adi(amount) });
  more.wallet = owner; more.amount = adi(amount); more.balanceNow = adi(balance);
  const now = `That wallet has ${nice(balance)} there right now.`;
  if (same(owner, tx.to)) return say("arrived", "It arrived, even if it says failed.", `The ${nice(amount)} is on ADI Chain in your wallet ${owner}. Only the bridge's last step failed. ${now}`, ["Don't bridge it again.", add], more);
  return say("other_wallet", "It's in the wallet you sent it from.", `You wanted it in ${tx.to}, but the bridge's last step failed. So the ${nice(amount)} is on ADI Chain in ${owner}. ${now}`, ["Don't bridge it again.", `Open ${short(owner)} on ADI Chain and send it on from there.`, add], more);
}

async function claimed(items, net) {
  // [batchNumber, id] for each, undefined when there's no proof
  const open = items.map((p, i) => [p, i]).filter(([p]) => p), out = items.map(() => null);
  if (!open.length) return out;
  const r = await net.eth(...open.map(([p]) => ["eth_call", [{ to: NULLIFIER, data: "0x8f31f052" + word(ADI_MAINNET.chainId) + word(p.batchNumber) + word(p.id) }, "latest"]]));
  open.forEach(([, i], k) => { out[i] = BigInt(r[k]) === 1n; });
  return out;
}
const messageIndex = (receipt) => (receipt.l2ToL1Logs ?? []).findIndex((l) => same(l.sender, MESSENGER));

const CLAIM = (to) => [`Open ${BRIDGE} with ${short(to)} and claim it. You need a little ETH there for the fee.`, "Type the bridge's address yourself or use this link. Fake bridge pages are the classic scam here."];

async function withdrawal(tx, receipt, net, say) {
  if (!receipt) return say("on_the_way", "Still waiting on ADI.", "It isn't in a block yet.");
  const more = { explorer: `${ADI_MAINNET.explorerUrl}/tx/${tx.hash}` };
  if (receipt.status !== "0x1") return say("not_sent", "It never left.", "The transaction failed on ADI Chain, so your money is still in the wallet you sent it from.", [], more);
  const log = receipt.logs.find((l) => same(l.address, MESSENGER) && l.topics[0] === MESSAGE);
  if (!log) return say("not_bridge", "This one stayed on ADI.", "It's a normal ADI transaction, it didn't use the bridge.", ["Want to know if it's final? Ask Ship or Wait."], more);
  const m = readMessage(log), what = m ? nice(m.amount) : "Your token";
  if (m) { more.wallet = m.to; more.amount = adi(m.amount); }
  const [finality, status] = await net.adi(["zks_getTransactionFinality", [tx.hash]], ["zks_getFinalityStatus", []]);
  if (finality?.stage !== "executed") return say("proving", "It's leaving ADI. Wait.", `${what} is waiting until Ethereum has proven it. ADI says that's about 75 minutes. ${Math.max(0, Number(receipt.blockNumber) - status.lastExecutedBlock)} blocks left.`, ["Come back later. Then you have to claim it on Ethereum, it doesn't arrive by itself."], more);
  const [proof] = await net.adi(["zks_getL2ToL1LogProof", [tx.hash, messageIndex(receipt)]]);
  if (!proof) return say("needs_help", "I can't see if it was claimed.", `${what} left ADI and it's final, but ADI's node doesn't give me the proof I need to check the rest.`, [m ? `Look at ${short(m.to)} on Ethereum first, it may be there already.` : "Look at your wallet on Ethereum first.", HELP], more);
  const [done] = await claimed([proof], net);
  if (done) return say("back_on_ethereum", "It's on Ethereum.", m ? `${what} was claimed and paid out to ${m.to}.` : "Your token was claimed and paid out.", [], more);
  return say("claim_it", "It's waiting for you. Claim it.", m ? `${what} is ready on Ethereum for ${m.to}, but nobody has claimed it yet.` : "It's ready on Ethereum, but nobody has claimed it yet.", m ? CLAIM(m.to) : [`Claim it at ${BRIDGE}.`], more);
}

const MOST = 20;
const PIECE = 10_000; // the most blocks ADI's node gives at once
const remembered = new WeakMap(); // per network: first block of a piece -> its withdrawals
/** Every ADI withdrawal ever made. Finished pieces are read once, so a retry only asks for what's missing. */
export async function allWithdrawals(net, size = 10) {
  if (!remembered.has(net)) remembered.set(net, new Map());
  const known = remembered.get(net), head = Number((await net.adi(["eth_blockNumber", []]))[0]), missing = [], pieces = new Map(known);
  for (let b = 0; b <= head; b += PIECE) if (!known.has(b)) missing.push(b);
  const work = [];
  for (let i = 0; i < missing.length; i += size) work.push(missing.slice(i, i + size));
  const reader = async () => {
    for (let part = work.shift(); part; part = work.shift()) {
      const got = await net.adi(...part.map((b) => ["eth_getLogs", [{ address: BASE, topics: [WITHDRAWAL], fromBlock: hex(b), toBlock: hex(Math.min(b + PIECE - 1, head)) }]]));
      // The newest 1,000 blocks could still change, so a piece only counts as finished after that.
      part.forEach((b, i) => { pieces.set(b, got[i]); if (b + PIECE - 1 <= head - 1_000) known.set(b, got[i]); });
    }
  };
  const done = await Promise.allSettled([reader(), reader(), reader()]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return [...pieces.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, l]) => l);
}

async function wallet(address, net, say) {
  const topic = "0x" + address.slice(2).padStart(64, "0");
  const [[here], all, [there, eth]] = await Promise.all([net.adi(["eth_getBalance", [address, "latest"]]), allWithdrawals(net).catch(() => allWithdrawals(net)).catch(() => null), net.eth(["eth_call", [{ to: L1_TOKEN_CONTRACTS.mainnet, data: "0x70a08231" + topic.slice(2) }, "latest"]], ["eth_getBalance", [address, "latest"]])]);
  const logs = (all ?? []).filter((l) => same(l.topics[2], topic)); // what this wallet should get on Ethereum
  const hashes = [...new Set(logs.map((l) => l.transactionHash))].reverse(), looked = hashes.slice(0, MOST);
  const waiting = [], proving = [], unsure = [];
  if (looked.length) {
    const answers = await net.adi(...looked.flatMap((h) => [["eth_getTransactionReceipt", [h]], ["zks_getTransactionFinality", [h]]]));
    const list = looked.map((hash, i) => ({ hash, amount: BigInt(logs.find((l) => l.transactionHash === hash).data), receipt: answers[i * 2], stage: answers[i * 2 + 1]?.stage }));
    const ready = list.filter((w) => (w.stage === "executed" ? true : (proving.push(w), false)));
    const proofs = ready.length ? await net.adi(...ready.map((w) => ["zks_getL2ToL1LogProof", [w.hash, messageIndex(w.receipt)]])) : [];
    (await claimed(proofs, net)).forEach((done, i) => { if (done === null) unsure.push(ready[i]); else if (!done) waiting.push(ready[i]); });
  }
  const sum = (l) => l.reduce((n, w) => n + w.amount, 0n), next = [];
  const row = (l) => l.map((w) => ({ tx: w.hash, amount: adi(w.amount) }));
  const more = { wallet: address, onAdi: adi(here), onEthereum: adi(there), ...(all && { unclaimed: row(waiting), proving: row(proving), unsure: row(unsure) }) };
  const why = [`${nice(here)} on ADI Chain, ${nice(there)} on Ethereum.`];
  if (!all) { why.push("I couldn't look for ADI you never claimed, ADI's node was too slow."); next.push("Ask again in a minute."); }
  if (waiting.length) { why.push(`And ${nice(sum(waiting))} from the bridge that's ready on Ethereum but never got claimed.`); next.push(...CLAIM(address)); }
  if (proving.length) why.push(`${nice(sum(proving))} is on its way to Ethereum.`);
  if (unsure.length) why.push(`I couldn't check if ${nice(sum(unsure))} from ${unsure.length === 1 ? "an old withdrawal" : "old withdrawals"} was claimed.`);
  if (hashes.length > MOST) why.push(`I only looked at the last ${MOST} of ${hashes.length} withdrawals.`);
  if (BigInt(there) > 0n && BigInt(eth) === 0n) next.push("That wallet has no ETH, so it can't pay the fee to move the ADI on Ethereum.");
  if (BigInt(here) > 0n) next.push("Can't see the ADI Chain part? Add the network: chain ID 36900, RPC https://rpc.adifoundation.ai");
  next.push("Missing a deposit? Paste its Ethereum transaction instead.");
  return say(waiting.length ? "claim_it" : "wallet", waiting.length ? "You've got ADI to claim." : BigInt(here) + BigInt(there) > 0n ? "Here's what I found." : "Nothing in this wallet.", why.join(" "), next, more);
}
