/**
 * ADI Chain network constants — sourced directly from
 * https://docs.adi.foundation/adi-networks/adi-mainnet
 * https://docs.adi.foundation/adi-networks/adi-testnet
 */

export interface ADINetwork {
  /** Human-readable name shown in wallets */
  name: string;
  /** Numeric chain ID */
  chainId: number;
  /** Chain ID encoded as 0x-prefixed hex (for wallet_addEthereumChain) */
  chainIdHex: string;
  /** JSON-RPC endpoint */
  rpcUrl: string;
  /** Block explorer base URL */
  explorerUrl: string;
  /** Faucet URL (testnet only) */
  faucetUrl?: string;
  /** Bridge URL */
  bridgeUrl?: string;
  /** Native currency metadata */
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
}

/**
 * ADI Network Mainnet
 * Chain ID: 36900 | RPC: https://rpc.adifoundation.ai
 */
export const ADI_MAINNET: ADINetwork = {
  name: "ADI Network",
  chainId: 36900,
  chainIdHex: "0x9024",
  rpcUrl: "https://rpc.adifoundation.ai",
  explorerUrl: "https://explorer.adifoundation.ai",
  bridgeUrl: "https://bridge.adifoundation.ai",
  nativeCurrency: {
    name: "ADI",
    symbol: "ADI",
    decimals: 18,
  },
} as const;

/**
 * ADI Network AB Testnet
 * Chain ID: 99999 | RPC: https://rpc.ab.testnet.adifoundation.ai
 */
export const ADI_TESTNET: ADINetwork = {
  name: "ADI Network AB Testnet",
  chainId: 99999,
  chainIdHex: "0x1869F",
  rpcUrl: "https://rpc.ab.testnet.adifoundation.ai",
  explorerUrl: "https://explorer.ab.testnet.adifoundation.ai",
  faucetUrl: "http://faucet.ab.testnet.adifoundation.ai",
  bridgeUrl: "https://bridge.ab.testnet.adifoundation.ai",
  nativeCurrency: {
    name: "ADI",
    symbol: "ADI",
    decimals: 18,
  },
} as const;

/**
 * ERC-4337 EntryPoints, same address on mainnet and testnet.
 * ADI runs no bundler and no paymaster, so bring your own or use a provider that supports the chain.
 * Source: https://docs.adi.foundation/how-to-start/gas-abstraction-and-account-abstraction
 *
 * For most "gasless" or "one click" ideas EIP-7702 is the simpler road and it works on both
 * networks. See ./delegation.ts.
 */
export const AA_ENTRY_POINTS = {
  /** Legacy. There, but don't build on it. */
  v06: "0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789",
  v07: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  v08: "0x4337084d9e255ff0702461cf8895ce9e3b5ff108",
} as const;

/** Useful contracts on ADI itself. The first four are on both networks. */
export const L2_CONTRACTS = {
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
  wadi: "0xBa7A1DA3d3C9F9bE5A1A56d25014932C9166D09C",
  entryPointV07: AA_ENTRY_POINTS.v07,
  /** Mainnet only, 6 decimals */
  ddsc: "0x1211f0cfe66739433c1330e21f4951B80E813479",
  /** Mainnet only, symbol USDC.e, 6 decimals */
  usdc: "0x9cb8142aEBBcdc60AF7c97Af897A67A8f3CA71C2",
} as const;

/** ERC-8004 agent registries. Mainnet only, there are none on testnet. */
export const ERC8004_REGISTRIES = {
  identity: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  reputation: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63",
  validation: "0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58",
} as const;

/** Safe multisig. Keep the /api on the end, the bare host answers 403. */
export const SAFE = {
  app: "https://safe.adifoundation.ai/",
  mainnetTxService: "https://transaction-adi.safe.protofire.io/api",
  testnetTxService: "https://transaction-adi-testnet.safe.protofire.io/api",
} as const;

/**
 * Known L1 token contract addresses.
 */
export const L1_TOKEN_CONTRACTS = {
  /** ADI token on Ethereum Mainnet (L1) */
  mainnet: "0x8b1484d57abbe239bb280661377363b03c89caea",
  /** ADI token on Ethereum Sepolia (L1 for testnet) */
  sepolia: "0x2a98b46fe31ba8be05ef1ce3d36e1f80db04190d",
} as const;
