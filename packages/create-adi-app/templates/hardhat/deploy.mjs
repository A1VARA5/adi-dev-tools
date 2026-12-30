/**
 * Direct ethers.js deployment script for ADI Chain.
 *
 * Plain ethers, no Hardhat Ignition. This is the way that's tested on ADI.
 *
 * Usage:
 *   npm run deploy                     # Counter.sol on testnet
 *   npm run deploy Voting              # Voting.sol on testnet
 *   npm run deploy:mainnet Voting      # Voting.sol on mainnet, costs real ADI
 *   npm run deploy Voting plan         # only says what it would do. Write plan, not --plan,
 *                                      # npm throws --plan away and then it deploys for real
 */

import { readFileSync } from "fs";

try { process.loadEnvFile(); } catch (e) { if (e.code !== "ENOENT") throw e; }

const WAIT = 120_000; // how long to look for the transaction
const asked = process.argv.slice(2);
const PLAN = asked.includes("plan") || asked.includes("--plan");
const words = asked.filter((a) => a !== "plan" && !a.startsWith("--"));
const NETWORK = words.find((w) => w === "mainnet" || w === "testnet") ?? (process.env.NETWORK || "testnet");
const CONTRACT_NAME = words.find((w) => w !== "mainnet" && w !== "testnet") ?? (process.env.CONTRACT || "Counter");
const CHAIN_ID = { testnet: 99999, mainnet: 36900 }[NETWORK];
if (!CHAIN_ID) {
  console.error(`\n  Error: I don't know the network "${NETWORK}". It's testnet or mainnet.\n`);
  process.exit(1);
}
if (PLAN) {
  console.log(JSON.stringify({ contract: CONTRACT_NAME, network: NETWORK, chainId: CHAIN_ID }));
  process.exit(0);
}

const { ethers } = await import("ethers");

const RPC_URLS = {
  testnet: "https://rpc.ab.testnet.adifoundation.ai",
  mainnet: "https://rpc.adifoundation.ai",
};

const EXPLORER_URLS = {
  testnet: "https://explorer.ab.testnet.adifoundation.ai",
  mainnet: "https://explorer.adifoundation.ai",
};

const PRIVATE_KEY_ENV = NETWORK === "mainnet" ? "MAINNET_PRIVATE_KEY" : "TESTNET_PRIVATE_KEY";
const rawKey = process.env[PRIVATE_KEY_ENV]?.trim();

if (!/^(0x)?[0-9a-fA-F]{64}$/.test(rawKey ?? "")) {
  console.error(`\n  Error: put a real private key into ${PRIVATE_KEY_ENV} in .env. Use a new wallet, not the one with your money.\n`);
  process.exit(1);
}

const privateKey = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;

// Load compiled artifact
const artifactPath = `./artifacts/contracts/${CONTRACT_NAME}.sol/${CONTRACT_NAME}.json`;
let artifact;
try {
  artifact = JSON.parse(readFileSync(artifactPath, "utf8"));
} catch {
  console.error(`\n  Error: Artifact not found at ${artifactPath}`);
  console.error("  Run 'npm run compile' first.\n");
  process.exit(1);
}

const provider = new ethers.JsonRpcProvider(RPC_URLS[NETWORK], CHAIN_ID);
const wallet = new ethers.Wallet(privateKey, provider);

console.log(`\n  Deploying ${CONTRACT_NAME} to ADI ${NETWORK}...`);
console.log(`  Deployer: ${wallet.address}`);

const balance = await provider.getBalance(wallet.address);
console.log(`  Balance:  ${ethers.formatEther(balance)} ADI\n`);

if (balance === 0n) {
  console.error("  Error: this wallet has no ADI on " + NETWORK + ".");
  if (NETWORK === "testnet") console.error("  Get some for free: http://faucet.ab.testnet.adifoundation.ai");
  console.error("");
  process.exit(1);
}

// Default constructor arguments per contract.
// Change them here, or set DEPLOY_ARGS to a JSON list, like ["My Poll",["Yes","No"]]
const DEFAULT_ARGS = {
  Voting: ["My ADI Poll", ["Option A", "Option B", "Option C"]],
};

const constructorArgs = process.env.DEPLOY_ARGS
  ? JSON.parse(process.env.DEPLOY_ARGS)
  : (DEFAULT_ARGS[CONTRACT_NAME] ?? []);

if (constructorArgs.length > 0) {
  console.log(`  Constructor args: ${JSON.stringify(constructorArgs)}\n`);
}

const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
const request = await wallet.populateTransaction({ ...(await factory.getDeployTransaction(...constructorArgs)), type: 2, maxPriorityFeePerGas: 0n });
request.gasLimit = (BigInt(request.gasLimit) * 120n) / 100n; // some room, or it can run out on the way
const signed = await wallet.signTransaction(request);
const { hash, nonce } = ethers.Transaction.from(signed);
const address = ethers.getCreateAddress({ from: wallet.address, nonce });
// The hash is known before anything gets sent, so you can always look it up.
console.log(`  Tx hash: ${hash}`);

let problem = "";
try {
  await provider.send("eth_sendRawTransaction", [signed]);
} catch (e) {
  problem = e.shortMessage ?? e.message; // the node can still have it, so look before you say it failed
}
let receipt = null;
for (const end = Date.now() + WAIT; !receipt && Date.now() < end; ) {
  await new Promise((r) => setTimeout(r, 1_000));
  try {
    receipt = await provider.send("eth_getTransactionReceipt", [hash]);
  } catch (e) {
    problem = e.shortMessage ?? e.message;
  }
}
if (receipt?.status !== "0x1") {
  if (receipt) console.error("\n  It's in a block, but it failed. Nothing got deployed.");
  else console.error("\n  I don't know if it worked. Don't deploy again yet, look it up first:");
  console.error(`  ${EXPLORER_URLS[NETWORK]}/tx/${hash}`);
  if (!receipt && problem) console.error(`  The last thing the node said: ${problem}`);
  console.error("");
  process.exit(1);
}

console.log(`\n  ✔ ${CONTRACT_NAME} deployed to: ${address}`);
console.log(`  Explorer: ${EXPLORER_URLS[NETWORK]}/address/${address}\n`);
process.exit(0);
