# ADI Chain Internals

What makes ADI Chain different from a standard EVM chain, and what that means for dApp developers.

---

## Architecture overview

ADI Chain is a ZK rollup L2 secured by Ethereum, built on the **Airbender** proving system.

```mermaid
graph LR
    User["dApp / Wallet"] -->|JSON-RPC| Seq["Sequencer\nBatches transactions"]
    Seq -->|State transition| Prover["Airbender Prover\nGenerates STARK proof"]
    Prover -->|STARK wrapped as FFLONK| L1["Ethereum L1\nVerifies + finalises"]
    L1 -->|Finality| User
```

Developers write standard Solidity and interact via standard ethers.js / wagmi / viem.  
**No ZK circuits, no proof SDK, no extra configuration.** ZK security is automatic.

---

## EVM compatibility

ADI Chain supports all standard EVM opcodes and precompiles. OpenZeppelin contracts work without modification. Standard deployers (`CREATE`, `CREATE2`) work.

What does NOT work:

| Feature | Status | Notes |
|---|---|---|
| Type-113 transactions (ZKSync native AA) | Rejected by chain | Use EIP-1559 (type 2) |
| `customData` field on transactions | Ignored / rejected | Use plain transactions |
| `zksync-ethers` in browser | Broken | CDN bundle is Node.js-only |
| `eth_getBlockByTag("pending")` | Not supported | Do not use Hardhat Ignition directly |
| `zks_getBaseTokenL1Address` | Not implemented | Other `zks_*` methods do work, the finality ones are worth knowing, see below |
| Blobs (EIP-4844) | Not supported | |
| Set-code transactions (EIP-7702) | **Work, both networks** | See [[EIP 7702]] |

---

## Account Abstraction status

ADI Chain OS (Airbender) has an `AA_ENABLED` bootloader flag for native account abstraction. It is currently **disabled on the live deployment**.

What this means:

- Paymaster contracts (`ADIPaymaster.sol`) **can be deployed and funded** on ADI Chain
- The bootloader **does not invoke them** - transactions proceed as plain EIP-1559
- ERC-4337 EntryPoint contracts are deployed at the standard addresses but are not enforced by the chain
- There is no native paymaster flow today

When `AA_ENABLED=true` ships from ADI Foundation, the `GaslessPaymaster.sol` reference in `examples/gasless-voting-dapp` and the `ADIPaymaster.sol` template in `@adi-devtools/contracts` will work as intended.

### ERC-4337 entry point addresses

These are deployed on ADI Chain today (for reference):

| Contract | Address |
|---|---|
| ERC-4337 EntryPoint v0.7 | See `ENTRYPOINT_V07_ADDRESS` in `@adi-devtools/contracts/system` |
| ERC-4337 EntryPoint v0.8 | See `ENTRYPOINT_V08_ADDRESS` in `@adi-devtools/contracts/system` |

---

## System contracts

ADI Chain inherits a ZKSync-style system contract layout. Most are bootloader-internal - they cannot be invoked via `eth_call` from outside the chain.

| Contract | Address export | Callable externally? |
|---|---|---|
| Base Token (ADI) | `BASE_TOKEN_ADDRESS` | Yes - `withdraw`, `withdrawWithMessage` only; `balanceOf` reverts |
| Nonce Holder | `NONCE_HOLDER_ADDRESS` | No. There is no code at that address on ADI |
| System Context | `SYSTEM_CONTEXT_ADDRESS` | No - returns `0x` via `eth_call` |
| L1 Messenger | `L1_MESSENGER_ADDRESS` | Yes - `sendToL1` for L2-to-L1 messages |
| Contract Deployer | `CONTRACT_DEPLOYER_ADDRESS` | No. There is no code at that address on ADI |

All addresses and ABIs are exported from `@adi-devtools/contracts/system`. See [[Contracts Reference]] for usage details.

---

## Gas model

ADI Chain uses the native ADI token for gas. The gas model is standard EIP-1559:

- `baseFeePerGas` fluctuates with network load
- `maxFeePerGas` and `maxPriorityFeePerGas` are supported
- Gas estimation via `provider.estimateGas()` works correctly

ADI Foundation operates the sequencer and prover. You can also [run your own external node](https://docs.adi.foundation/how-to-start/run-your-own-node), or use Alchemy or NowNodes.

---

## L1 finalisation

Transactions reach L1 finality when the batch containing them is proved and verified on Ethereum. The proving time depends on prover throughput operated by ADI Foundation. For showing "done" in a UI, `tx.wait()` is fine. For anything you can't take back, like releasing money or crediting a deposit, wait until it's executed:

```typescript
import { getADIProvider, isFinal } from "@adi-devtools/sdk";
await isFinal(getADIProvider("mainnet"), txHash); // true only once the proof is verified on Ethereum
```

Mainnet batches were sealed about once an hour when ADI measured it, so expect to wait. Don't use the `finalized` block tag for this, [ADI's own docs](https://docs.adi.foundation/references/json-rpc-api/finality) say it doesn't match the executed block.

---

## Windows development

The ADI local node (`docker/`) is Linux-only. Windows developers use the public RPC endpoints directly:

- Testnet: `https://rpc.ab.testnet.adifoundation.ai`
- Mainnet: `https://rpc.adifoundation.ai`

No local node required. All six examples work on Windows with MetaMask and the public RPC.
