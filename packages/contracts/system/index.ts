/**
 * @adi-devtools/contracts/system
 *
 * System contract addresses and ABIs for ADI Chain.
 *
 * Not every address here has code on ADI, see the notes in ./addresses.
 * Sourced from: github.com/ADI-Foundation-Labs/ADI-Stack-Contracts
 *
 * @example
 * ```typescript
 * import {
 *   BASE_TOKEN_ADDRESS,
 *   BASE_TOKEN_ABI,
 *   L1_MESSENGER_ADDRESS,
 *   L1_MESSENGER_ABI,
 *   ENTRYPOINT_V07_ADDRESS,
 * } from "@adi-devtools/contracts/system";
 *
 * // Send a message from ADI to Ethereum
 * const messenger = new ethers.Contract(L1_MESSENGER_ADDRESS, L1_MESSENGER_ABI, signer);
 * await messenger.sendToL1(ethers.toUtf8Bytes("hello"));
 * ```
 */

export * from "./addresses";
export * from "./abis";
