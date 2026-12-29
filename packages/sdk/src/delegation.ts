import { getAddress, verifyAuthorization } from "ethers";
import type { RpcSender } from "./finality.js";

/**
 * EIP-7702 on ADI. Works on mainnet and testnet.
 * Source: https://docs.adi.foundation/how-to-start/eip-7702-on-adi-chain
 */

const PREFIX = "0xef0100";
const ZERO = "0x0000000000000000000000000000000000000000";

/** The contract a wallet is delegated to, read from its code, or null. */
export function parseDelegation(code: string): string | null {
  const c = code.toLowerCase();
  return c.length === 48 && c.startsWith(PREFIX) ? getAddress("0x" + c.slice(8)) : null;
}

/** Whose code runs when somebody calls this wallet? null means a normal wallet or a normal contract. */
export async function getDelegate(rpc: RpcSender, address: string, block = "latest"): Promise<string | null> {
  return parseDelegation(await rpc.send("eth_getCode", [address, block]));
}

export interface AuthorizationCheck {
  /** The wallet that signed, or null if the signature is broken. */
  authority: string | null;
  /** The contract it wanted to use. The zero address means "remove the delegation". */
  delegate: string;
  /** Did the wallet really end up that way at the end of the block? */
  applied: boolean;
  /** Why it was skipped, when we can tell. */
  reason?: string;
}

/**
 * A set-code transaction can succeed while its delegation is silently skipped.
 * This looks at the wallet's code after the block, not at the status.
 */
export async function checkAuthorizations(rpc: RpcSender, hash: string): Promise<AuthorizationCheck[]> {
  const tx = await rpc.send("eth_getTransactionByHash", [hash]);
  if (!tx) throw new Error("transaction not found");
  if (!tx.blockNumber) throw new Error("transaction is not in a block yet");
  const chainId = BigInt(await rpc.send("eth_chainId", []));
  const before = "0x" + (BigInt(tx.blockNumber) - 1n).toString(16);

  return Promise.all(
    (tx.authorizationList ?? []).map(async (a: any): Promise<AuthorizationCheck> => {
      const delegate = getAddress(a.address);
      let authority: string;
      try {
        authority = verifyAuthorization(
          { address: delegate, nonce: BigInt(a.nonce), chainId: BigInt(a.chainId) },
          { r: pad(a.r), s: pad(a.s), yParity: Number(a.yParity) as 0 | 1 }
        );
      } catch {
        return { authority: null, delegate, applied: false, reason: "the signature is not valid" };
      }
      const code: string = await rpc.send("eth_getCode", [authority, tx.blockNumber]);
      const applied = delegate === ZERO ? code === "0x" : parseDelegation(code) === delegate;
      if (applied) return { authority, delegate, applied };

      if (BigInt(a.chainId) !== 0n && BigInt(a.chainId) !== chainId) {
        return { authority, delegate, applied, reason: `it was signed for chain ${BigInt(a.chainId)}, this is ${chainId}` };
      }
      // The sender's own nonce goes up before the authorization is read.
      const needed =
        getAddress(tx.from) === authority
          ? BigInt(tx.nonce) + 1n
          : BigInt(await rpc.send("eth_getTransactionCount", [authority, before]));
      const signed = BigInt(a.nonce);
      return {
        authority,
        delegate,
        applied,
        reason: signed !== needed ? `it was signed with nonce ${signed}, the wallet needed ${needed}` : undefined,
      };
    })
  );
}

function pad(hex: string): string {
  return "0x" + hex.slice(2).padStart(64, "0");
}
