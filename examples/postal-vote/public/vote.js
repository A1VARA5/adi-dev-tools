// Everything that talks to the chain. No page in here, so the tests run the same code.
// `ask(method, params)` is a JSON-RPC call that gives the result or throws.
import { AbiCoder, Interface, Transaction, Wallet, concat, decodeBase64, encodeBase64, hexlify, keccak256, randomBytes, toBeHex } from "./lib/ethers.js";
import { Group, Identity, generateProof, poseidon2 } from "./lib/semaphore.js";
import { ABI } from "./contract.js";

const face = new Interface(ABI);
// Measured on ADI testnet on 30 Dec 2026: joining 306,186 as number 32, voting 370,665. Joining gets dearer each time
// the list doubles. Estimates ask about the "pending" block, because the last block's clock can be minutes behind.
export const joinGas = (ballots) => 140_000n + 34_000n * BigInt(Math.ceil(Math.log2(ballots)));
export const CAST_GAS = 375_000n;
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

// ---- links. Secrets travel in the part after #, which browsers never send to a server ----
const toText = (hex) => encodeBase64(hex).replaceAll("+", "-").replaceAll("/", "_").replace("=", "");
function toHex(text) {
  const hex = hexlify(decodeBase64(text.replaceAll("-", "+").replaceAll("_", "/") + "="));
  return toText(hex) === text ? hex : null; // the last letter has spare bits, so two texts could mean the same key
}
/** Two or three secrets in one text, 43 letters each. */
export const pack = (...secrets) => secrets.map(toText).join("");
export function unpack(text, n) {
  if (!new RegExp(`^[\\w-]{${43 * n}}$`).test(text)) return null;
  const all = Array.from({ length: n }, (_, i) => toHex(text.slice(43 * i, 43 * (i + 1))));
  try { all.forEach((k) => new Wallet(k)); return all; } catch { return null; }
}
export const newSecret = () => hexlify(randomBytes(32));
export const newKeys = (n) => Array.from({ length: n }, newSecret);
export const addressOf = (key) => new Wallet(key).address;

/** Everybody with a link can work out the same postbox keys, so using one says nothing about who you are. */
export const boxKeys = (seed, n) => Array.from({ length: n }, (_, i) => keccak256(concat([seed, toBeHex(i, 32)])));
export const howManyBoxes = (ballots) => Math.min(16, Math.max(2, Math.ceil(ballots / 5)));

/** The prices at today's fee, in wei: what goes on a ballot, what a postbox gets for a vote, and all of it. */
export async function prices(ask, ballots) {
  const gas = BigInt(await ask("eth_gasPrice")), stamp = (gas * joinGas(ballots) * 19n) / 10n, postage = (gas * CAST_GAS * 14n) / 10n, n = BigInt(ballots);
  return { stamp, postage, total: n * (stamp + postage) + 2n * postage * BigInt(howManyBoxes(ballots)) };
}
export const createData = ({ question, options, joinBy, closes, keys, seed, stamp, postage }) =>
  face.encodeFunctionData("create", [{ question, options, joinBy, closes, voters: keys.map(addressOf), boxes: boxKeys(seed, howManyBoxes(keys.length)).map(addressOf), stamp, postage }]);

// ---- reading ----
const plain = (v) => ({
  host: v.host, joinBy: Number(v.joinBy), closes: Number(v.closes), question: v.question, options: [...v.options], boxes: [...v.boxes], pool: v.pool, members: [...v.members],
  joined: [...v.joined.slice(2).matchAll(/../g)].map((x) => x[0] !== "00"), counts: v.counts.map(Number), cast: v.counts.reduce((a, c) => a + Number(c), 0),
});
const read = async (ask, to, f, args, block = "latest") => face.decodeFunctionResult(f, await ask("eth_call", [{ to, data: face.encodeFunctionData(f, args) }, block]));
export const readVote = async (ask, contract, id, block) => plain((await read(ask, contract, "read", [id], block))[0]);

/** The ballot and its vote, or null if this address isn't a ballot. */
export async function readBallot(ask, contract, who) {
  const { id, number, v } = await read(ask, contract, "ballot", [who]);
  if (id === 0n) return null;
  const vote = plain(v);
  return { id: Number(id), number: Number(number), joined: vote.joined[Number(number) - 1], vote };
}

const NOTHING = { merkleTreeDepth: 1, merkleTreeRoot: 0, nullifier: 0, message: 0, scope: 0, points: Array(8).fill(0) };
/** "joining", "open" or "closed". ADI decides, because the clock on somebody's computer can be wrong. */
export async function stage(ask, contract, id) {
  try { await ask("eth_estimateGas", [{ to: contract, data: face.encodeFunctionData("cast", [id, NOTHING]) }, "pending"]); } catch (e) {
    const why = reason(e);
    if (why === "Closed") return "closed";
    if (why === "NotOpenYet") return "joining";
    if (why === "WrongVote") return "open";
    throw e;
  }
  throw new Error("an empty proof got through");
}

/**
 * The vote in the last block that's proven on Ethereum. ADI answers questions about old blocks, so asking the same
 * thing there tells you what's final. null means nobody knows, 0 cast means the vote itself isn't there yet.
 */
export async function finalVote(ask, contract, id, nullifier) {
  try {
    const block = toBeHex((await ask("zks_getFinalityStatus")).lastExecutedBlock);
    try {
      const [vote, choice] = await Promise.all([readVote(ask, contract, id, block), nullifier ? choiceOf(ask, contract, id, nullifier, block) : 0]);
      return { ...vote, choice };
    } catch (e) {
      if (reason(e) === "NoSuchVote" || e.code === "BAD_DATA") return { cast: 0, counts: [], joined: [], choice: 0 }; // younger than that block
      throw e;
    }
  } catch { return null; }
}

// ---- sending ----
/** Signs with what's on the account, or gives null when that isn't enough for today's fee. */
async function sign(wallet, { chainId, to, data, gas, gasPrice, balance, nonce }) {
  const gasLimit = (BigInt(gas) * 12n) / 10n, most = BigInt(balance) / gasLimit, price = BigInt(gasPrice);
  if (most < price) return null;
  return wallet.signTransaction({ type: 2, chainId, nonce: Number(nonce), to, data, gasLimit, maxFeePerGas: most < 2n * price ? most : 2n * price, maxPriorityFeePerGas: 0n });
}
const commitmentOf = (secret) => new Identity(secret).commitment;
/** Is this secret on the list of people who joined? */
export const holds = (vote, secret) => vote.members.includes(commitmentOf(secret));

/**
 * Step one: puts the secret's public half on the list, paid by the ballot. Then it asks the contract who is on the
 * list, because that's the only thing that counts. { phase: "joined" | "refused" | "unknown", why, hash, ballot }
 */
export async function join(ask, { contract, chainId, key, secret, every = 2_000, giveUp = 90_000 }) {
  const me = new Wallet(key), mine = commitmentOf(secret), data = face.encodeFunctionData("join", [mine]);
  const [gasPrice, balance, nonce, gas] = await Promise.all([
    ask("eth_gasPrice"), ask("eth_getBalance", [me.address, "latest"]), ask("eth_getTransactionCount", [me.address, "latest"]),
    ask("eth_estimateGas", [{ from: me.address, to: contract, data }, "pending"]).catch((e) => ({ error: e })),
  ]);
  if (gas.error) {
    const why = reason(gas.error);
    if (!why) throw gas.error;
    if (why === "AlreadyJoined") { const ballot = await readBallot(ask, contract, me.address); if (ballot.vote.members.includes(mine)) return { phase: "joined", ballot }; }
    return { phase: "refused", why };
  }
  const raw = await sign(me, { chainId, to: contract, data, gas, gasPrice, balance, nonce });
  if (!raw) return { phase: "refused", why: "Postage" };
  const hash = Transaction.from(raw).hash;
  await ask("eth_sendRawTransaction", [raw]).catch(() => {}); // a lost answer isn't a no
  for (const end = Date.now() + giveUp; Date.now() < end; await wait(every)) {
    try {
      const ballot = await readBallot(ask, contract, me.address);
      if (ballot?.vote.members.includes(mine)) return { phase: "joined", hash, ballot };
      if (ballot?.joined) return { phase: "refused", why: "AlreadyJoined", hash };
      if ((await ask("eth_getTransactionReceipt", [hash]))?.status === "0x0") return { phase: "refused", why: "Failed", hash };
    } catch { /* ask again */ }
  }
  return { phase: "unknown", hash };
}

const fromPage = async () => {
  const get = async (name) => { const r = await fetch(new URL(`./lib/${name}`, import.meta.url)); if (!r.ok) throw new Error(`${name}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
  const [wasm, zkey] = await Promise.all([get("semaphore-8.wasm"), get("semaphore-8.zkey")]);
  return { wasm, zkey };
};
/** The proof that you're one of the people on the list. It holds your choice, but nothing about which person you are. */
export async function prove(vote, { id, secret, choice, files = fromPage }) {
  const me = new Identity(secret);
  if (!vote.members.includes(me.commitment)) return null;
  const p = await generateProof(me, new Group(vote.members), BigInt(choice), BigInt(id), 8, await files());
  // The library gives points as text, the contract wants them in this order.
  return { merkleTreeDepth: p.merkleTreeDepth, merkleTreeRoot: p.merkleTreeRoot, nullifier: p.nullifier, message: p.message, scope: p.scope, points: p.points };
}
/** The number the contract remembers so nobody votes twice. Only somebody with the secret can work it out. */
export const nullifierOf = (secret, id) => poseidon2([BigInt(keccak256(toBeHex(id, 32))) >> 8n, new Identity(secret).secretScalar]).toString();
/** What this secret voted: 0 when nothing yet. */
export const choiceOf = async (ask, contract, id, nullifier, block) => Number((await read(ask, contract, "castWith", [id, nullifier], block))[0]);

/** The sealed vote. Anybody can send this, and it says nothing about whose it is. */
export const castData = (id, proof) => face.encodeFunctionData("cast", [id, proof]);

/**
 * Step two: posts the proof through a random postbox. Never ask anything about your ballot in here, or ADI's node
 * could put the two together. If a postbox is busy or empty it takes another, and that can't count twice, because
 * the contract takes every proof's nullifier only once. { phase: "counted" | "refused" | "unknown", why, choice }
 */
export async function cast(ask, { contract, chainId, id, seed, boxes, proof, onHash = () => {}, every = 2_000, giveUp = 120_000 }) {
  const data = castData(id, proof), choice = Number(proof.message);
  const keys = boxKeys(seed, boxes.length).map((k) => new Wallet(k));
  // If the host gave you other postboxes than the rest, using one would show who you are.
  if (keys.some((w, i) => w.address !== boxes[i])) return { phase: "refused", why: "OtherBoxes" };
  let sent = null, hash = null, dry = 0, failed = 0, trouble = null;
  for (const end = Date.now() + giveUp; Date.now() < end; await wait(every)) {
    try {
      const got = await choiceOf(ask, contract, id, proof.nullifier);
      if (got) return got === choice ? { phase: "counted", hash, choice: got } : { phase: "refused", why: "AlreadyCast", choice: got };
      if (sent) {
        const [receipt, now] = await Promise.all([ask("eth_getTransactionReceipt", [hash]), ask("eth_getTransactionCount", [sent.address, "latest"])]);
        if (!receipt && Number(now) <= sent.nonce && Date.now() < sent.until) continue; // still on its way
        if (receipt?.status === "0x0" && ++failed >= 3) return { phase: "refused", why: "Failed", hash };
      }
      const [gasPrice, gas, ...accounts] = await Promise.all([
        ask("eth_gasPrice"), ask("eth_estimateGas", [{ to: contract, data }, "pending"]),
        ...keys.map(async (w) => ({ w, balance: await ask("eth_getBalance", [w.address, "latest"]), nonce: Number(await ask("eth_getTransactionCount", [w.address, "latest"])) })),
      ]);
      const full = accounts.filter((a) => BigInt(a.balance) >= (BigInt(gas) * 12n / 10n) * BigInt(gasPrice));
      if (!full.length) { if (++dry >= 3 && !sent) return { phase: "refused", why: "Postage" }; continue; }
      const a = full[Math.floor(Math.random() * full.length)];
      const raw = await sign(a.w, { chainId, to: contract, data, gas, gasPrice, balance: a.balance, nonce: a.nonce });
      hash = Transaction.from(raw).hash;
      sent = { address: a.w.address, nonce: a.nonce, until: Date.now() + every * 10 };
      onHash(hash);
      await ask("eth_sendRawTransaction", [raw]).catch(() => {});
    } catch (e) {
      const why = reason(e);
      if (why && why !== "AlreadyCast") return { phase: "refused", why };
      if (!why) trouble = e;
    }
  }
  if (!sent && trouble) throw trouble; // nothing left this page, so it's safe to say so
  return { phase: "unknown", hash };
}

export const reclaimData = (id) => face.encodeFunctionData("reclaim", [id]);

// ---- putting the contracts on a chain ----
/** The four contracts in order. `at` holds the addresses of the ones before. Three of them are Semaphore's own. */
export const CONTRACTS = ["PoseidonT3", "SemaphoreVerifier", "Semaphore", "PostalVote"];
export function deployData(name, bytecode, at) {
  const arg = { Semaphore: at.SemaphoreVerifier, PostalVote: at.Semaphore }[name];
  return bytecode[name].replace(/__\$[0-9a-f]{34}\$__/g, () => at.PoseidonT3.slice(2).toLowerCase()) + (arg ? AbiCoder.defaultAbiCoder().encode(["address"], [arg]).slice(2) : "");
}

/** The contract's own word for why not, or "" when it's something else, like a node that's down. */
export function reason(e) {
  const data = [e?.data, e?.data?.data, e?.error?.data, e?.cause?.data].find((d) => typeof d === "string" && d.length >= 10);
  try { return face.parseError(data)?.name ?? ""; } catch { return ""; }
}
