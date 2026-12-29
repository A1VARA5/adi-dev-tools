// The part to copy: take a signed payment, deliver it, and know when it's really yours.
import { Contract, Interface, Signature, getAddress, hexlify, randomBytes } from "ethers";
import { getTransactionFinality } from "@adi-devtools/sdk";

export const TOKEN_ABI = [
  "function name() view returns (string)",
  "function version() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function authorizationState(address,bytes32) view returns (bool)",
  "function transferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce,uint8 v,bytes32 r,bytes32 s)",
  "function mint(address,uint256)",
  "event Transfer(address indexed from,address indexed to,uint256 value)",
  "event AuthorizationUsed(address indexed authorizer,bytes32 indexed nonce)",
];
export const TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
  ],
};
const events = new Interface(TOKEN_ABI);

/** An error the buyer is allowed to read. */
export class Refused extends Error {}

export async function createShop({ relayer, tokenAddress, shopAddress, orderMinutes = 15 }) {
  const provider = relayer.provider;
  const token = new Contract(getAddress(tokenAddress), TOKEN_ABI, relayer);
  const shop = getAddress(shopAddress);
  const [name, version, decimals, network] = await Promise.all([token.name(), token.version(), token.decimals(), provider.getNetwork()]);
  const domain = { name, version, chainId: Number(network.chainId), verifyingContract: getAddress(tokenAddress) };
  const orders = new Map(); // Use a real database, this forgets everything when it restarts.

  // One wallet sends everything, so one at a time or the nonces collide.
  let line = Promise.resolve();
  const inLine = (job) => { const p = line.then(job); line = p.catch(() => {}); return p; };

  function createOrder(item, price) {
    for (const [id, o] of orders) if (o.status === "waiting" && Date.now() / 1000 > o.validBefore + 3600) orders.delete(id);
    if (orders.size > 10_000) throw new Refused("Too many open orders right now.");
    // The shop picks the nonce, so a payment belongs to exactly one order.
    const id = hexlify(randomBytes(32));
    const order = { id, item, price: BigInt(price), validBefore: Math.floor(Date.now() / 1000) + orderMinutes * 60, status: "waiting" };
    orders.set(id, order);
    return order;
  }

  /** What the buyer has to sign. */
  const toSign = (order, from) => ({
    domain, types: TYPES,
    message: { from, to: shop, value: order.price.toString(), validAfter: 0, validBefore: order.validBefore, nonce: order.id },
  });

  /** Did this transaction pay this order? Trust the events, never "status: success". */
  function paidBy(receipt, order, from) {
    if (!receipt || receipt.status !== 1) return false;
    const logs = receipt.logs.filter((l) => getAddress(l.address) === domain.verifyingContract).map((l) => events.parseLog(l));
    return logs.some((l, i) => {
      const next = logs[i + 1]; // the payment comes right after the authorization it belongs to
      return l?.name === "AuthorizationUsed" && l.args.authorizer === from && l.args.nonce === order.id &&
        next?.name === "Transfer" && next.args.from === from && next.args.to === shop && next.args.value === order.price;
    });
  }

  async function pay(id, from, signature) {
    const order = orders.get(id);
    if (!order) throw new Refused("There's no order like that.");
    if (order.status !== "waiting") throw new Refused("This order is already being paid.");
    let sig;
    try { from = getAddress(from); sig = Signature.from(signature); } catch { throw new Refused("That signature isn't readable."); }
    order.status = "sending";
    try {
      const m = toSign(order, from).message;
      const args = [m.from, m.to, m.value, m.validAfter, m.validBefore, m.nonce, sig.v, sig.r, sig.s];
      const receipt = await inLine(async () => {
        // Dry run first. A payment that would fail costs us nothing.
        try { await token.transferWithAuthorization.staticCall(...args); } catch (e) {
          if (e.code !== "CALL_EXCEPTION") throw e;
          return findPayment(order, from);
        }
        const tx = await token.transferWithAuthorization(...args);
        order.tx = tx.hash;
        return tx.wait().catch((e) => (e.code === "CALL_EXCEPTION" ? findPayment(order, from) : Promise.reject(e)));
      });
      if (!paidBy(receipt, order, from)) throw new Refused("That payment doesn't work. Not enough money, too late, or signed by another wallet.");
      Object.assign(order, { status: "paid", tx: receipt.hash, from });
    } catch (e) {
      // If we sent it and lost the answer, don't let them pay twice. status() finds out later.
      if (e instanceof Refused || !order.tx) { order.status = "waiting"; delete order.tx; } else order.from = from;
      throw e;
    }
    return order;
  }

  // Anybody can deliver a signed payment. If somebody was faster than us, it still counts.
  async function findPayment(order, from) {
    if (!(await token.authorizationState(from, order.id))) return null;
    const now = await provider.getBlockNumber();
    const [log] = await token.queryFilter(token.filters.AuthorizationUsed(from, order.id), Math.max(0, now - 9_000), now);
    return log ? provider.getTransactionReceipt(log.transactionHash) : null;
  }

  async function status(id) {
    const order = orders.get(id);
    if (!order) throw new Refused("There's no order like that.");
    if ((order.status === "sending" && order.tx && order.from) || order.status === "paid") {
      const receipt = await provider.getTransactionReceipt(order.tx);
      if (receipt) {
        if (!paidBy(receipt, order, order.from)) order.status = "failed";
        else order.status = (await getTransactionFinality(provider, order.tx))?.stage === "executed" ? "final" : "paid";
      }
    }
    return order;
  }

  return { domain, decimals: Number(decimals), shop, token, createOrder, toSign, pay, status, inLine };
}
