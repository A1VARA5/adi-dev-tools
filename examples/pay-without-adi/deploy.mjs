// Puts Test Dollar on ADI testnet. Mainnet has real USDC, so you don't need this there.
import { ContractFactory, Wallet } from "ethers";
import { getADIProvider } from "@adi-devtools/sdk";
import { compile } from "./compile.mjs";

if (!process.env.RELAYER_KEY) throw new Error("Put a testnet key in .env as RELAYER_KEY first");
const provider = getADIProvider("testnet");
const wallet = new Wallet(process.env.RELAYER_KEY, provider);
if ((await provider.getBalance(wallet.address)) === 0n) {
  console.log(`${wallet.address} has no ADI. Get some at http://faucet.ab.testnet.adifoundation.ai and run this again.`);
  process.exit(1);
}
const { abi, bytecode } = compile("TestDollar");
const token = await new ContractFactory(abi, bytecode, wallet).deploy();
await token.waitForDeployment();
console.log(`TOKEN_ADDRESS=${await token.getAddress()}`);
process.exit(0);
