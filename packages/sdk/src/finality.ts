/**
 * Is it really final?
 *
 * A mined transaction on ADI is included, not final. It is final once the proof of its batch
 * is verified on Ethereum, which is the "executed" stage. On mainnet that can take an hour or more.
 * Source: https://docs.adi.foundation/references/json-rpc-api/finality
 */

/** Anything that can send a JSON-RPC call. An ethers JsonRpcProvider already fits. */
export interface RpcSender {
  send(method: string, params: unknown[]): Promise<any>;
}

export type FinalityStage = "pending" | "committed" | "executed";

export interface Finality {
  stage: FinalityStage;
  /** Can be null for a while even when the stage is known. Check the stage, never this. */
  blockNumber: number | null;
  batchNumber: number | null;
}

export interface FinalityStatus {
  lastSealedBlock: number;
  lastCommittedBlock: number;
  lastCommittedBatch: number;
  lastExecutedBlock: number;
  lastExecutedBatch: number;
}

/** Finality of one transaction, or null if the node has never seen it. */
export async function getTransactionFinality(rpc: RpcSender, hash: string): Promise<Finality | null> {
  return rpc.send("zks_getTransactionFinality", [hash]);
}

/** How far the whole chain has got. */
export async function getFinalityStatus(rpc: RpcSender): Promise<FinalityStatus> {
  return rpc.send("zks_getFinalityStatus", []);
}

/**
 * True only when the proof is verified on Ethereum. Use this before releasing money,
 * claiming a withdrawal, or doing anything else you can't take back.
 */
export async function isFinal(rpc: RpcSender, hash: string): Promise<boolean> {
  return (await getTransactionFinality(rpc, hash))?.stage === "executed";
}
