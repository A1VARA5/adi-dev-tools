# ADI Dev Tools

[![CI](https://github.com/A1VARA5/adi-dev-tools/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/A1VARA5/adi-dev-tools/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![npm](https://img.shields.io/npm/v/@adi-devtools/sdk?label=%40adi-devtools%2Fsdk)](https://npmjs.com/package/@adi-devtools/sdk)
[![npm](https://img.shields.io/npm/v/@adi-devtools/contracts?label=%40adi-devtools%2Fcontracts)](https://npmjs.com/package/@adi-devtools/contracts)
[![npm](https://img.shields.io/npm/v/hardhat-adi-network?label=hardhat-adi-network)](https://npmjs.com/package/hardhat-adi-network)
[![npm](https://img.shields.io/npm/v/create-adi-app?label=create-adi-app)](https://npmjs.com/package/create-adi-app)
[![npm](https://img.shields.io/npm/v/adi-doctor?label=adi-doctor)](https://npmjs.com/package/adi-doctor)
[![npm downloads](https://img.shields.io/npm/dw/@adi-devtools/sdk?label=sdk%20downloads)](https://npmjs.com/package/@adi-devtools/sdk)

[![@MAN1FE5TA on X](https://img.shields.io/badge/X-%40MAN1FE5TA-000000?logo=x&logoColor=white)](https://x.com/MAN1FE5TA)
[![@sh1nz0u on Telegram](https://img.shields.io/badge/Telegram-%40sh1nz0u-26A5E4?logo=telegram&logoColor=white)](https://t.me/sh1nz0u)

Tools for building on [ADI Chain](https://docs.adi.foundation), and for finding out what really happened to your money on it.

SDK, Hardhat plugin, starter app, a project checker, contract templates and ten examples. Not made by the ADI Foundation, and the addresses, links and network facts get checked against the live chain once a day.

**New: [Ship or Wait](https://ship-or-wait.vercel.app)**, an AI agent that tells you if you really got paid on ADI. Use the page, or [give it to your own agent](apps/ship-or-wait).

**New: [Where's my ADI?](https://ship-or-wait.vercel.app/where)** The bridge says failed, or nothing arrived? Paste it and see which wallet your ADI is in.

**New: [Bridge Watch](https://adi-bridge-watch.vercel.app)** Tells you if ADI's bridge is working right now, before you send money over it. It also finds ADI people forgot to claim, and anybody can send it to them.

**New: [what's different on ADI](packages/create-adi-app/templates/ADI-NOTES.md)**, one page to read before you build. ADI runs normal Solidity, but a few things bite, and none of them show up on a local test chain.

**New: `npx adi-doctor`** reads your project and finds the mistakes that hurt on ADI, like a key that's about to land in git, or an address ADI replaced months ago. [What it looks for](packages/adi-doctor).

**[ADI Check](https://a1vara5.github.io/adi-dev-tools/)**, paste a transaction or a wallet and see if it's really final, and whose code runs in it.

Made by MANIFESTA. If you're from ADI, or building on it, and want to talk, message me: [@MAN1FE5TA on X](https://x.com/MAN1FE5TA) or [@sh1nz0u on Telegram](https://t.me/sh1nz0u).

If this saved you some time, you can send me some ADI for coffee. Send it on ADI Chain itself and not over the bridge, because right now the bridge would give it back to you:

```
0x35085C9A5cf3682b59dfa87eA2d953a6DFa69a78
```

> **Made an app with `create-adi-app` 0.1.17 or older?** It came without a `.gitignore`, so your `.env` with your private key can end up in git. Check with `git ls-files .env`. If it prints anything, run `git rm --cached .env` and add `.env` to a `.gitignore`. If you ever pushed it, that key is burned, so move the money to a new wallet.

---

## Packages

| Package | Install | What it does |
|---|---|---|
| [`packages/sdk`](packages/sdk) | `npm i @adi-devtools/sdk` | Network constants, ethers.js/viem providers, MetaMask helpers |
| [`packages/hardhat-plugin`](packages/hardhat-plugin) | `npm i hardhat-adi-network` | Auto-injects ADI testnet + mainnet into Hardhat configs |
| [`packages/contracts`](packages/contracts) | `npm i @adi-devtools/contracts` | Solidity templates (Voting, ERC-20, ERC-721, Faucet, Paymaster) + typed ABIs and addresses for ADI's system contracts |
| [`packages/create-adi-app`](packages/create-adi-app) | `npx create-adi-app my-dapp` | One-command project scaffold (Hardhat or Foundry). The Hardhat one comes with tests |
| [`packages/adi-doctor`](packages/adi-doctor) | `npx adi-doctor` | Finds leaking keys, addresses ADI has replaced, wrong chain IDs, raffles that aren't random and other things that hurt on ADI |

---

## Examples

| Example | Stack | Description |
|---|---|---|
| [`examples/pay-without-adi`](examples/pay-without-adi) | Node + HTML | Take a USDC payment from somebody who has no ADI. They sign, you pay the fee |
| [`examples/postal-vote`](examples/postal-vote) | HTML + JS | A private vote with zero knowledge proofs. Everybody gets a ballot as a link or a QR code, needs no wallet and no ADI, and nobody sees who picked what. [Open it](https://postal-vote.vercel.app) |
| [`examples/ship-when-final`](examples/ship-when-final) | Node | Tells your shop or bot when a payment is final on Ethereum, with signed webhooks. No key needed |
| [`examples/first-agent`](examples/first-agent) | Node | Check your AI agent's file and register it on ERC-8004. Try it for free before you send |
| [`examples/counter-dapp`](examples/counter-dapp) | Hardhat + HTML | Simple on-chain counter - increment, set value, read state |
| [`examples/voting-dapp`](examples/voting-dapp) | Foundry + HTML | Voting dApp - proposals, vote counts, progress bars, single vote per wallet |
| [`examples/gasless-voting-dapp`](examples/gasless-voting-dapp) | Foundry + HTML | Voting dApp + `GaslessPaymaster.sol`, only to look at. **ADI doesn't run paymasters**, so for voters without ADI take the way in `pay-without-adi` |
| [`examples/nft-mint`](examples/nft-mint) | Foundry + HTML | ERC-721 collection - mint tokens, browse the gallery, owner controls for price and supply |
| [`examples/simple-dao`](examples/simple-dao) | Foundry + HTML | On-chain DAO - the owner adds members, they create proposals, vote FOR/AGAINST, finalize results, execute treasury releases |
| [`examples/token-faucet`](examples/token-faucet) | Foundry + HTML | Testnet ADI faucet - claim tokens with a cooldown timer, live claims history, owner panel |

The first three have tests you can run with `npm test`, and the DAO and the NFT get attacked in [`tests/contracts`](tests/contracts). The other six come with a single-file HTML frontend (ethers.js from CDN) that connects to MetaMask - no build step, no bundler.

---

## Contract templates

`@adi-devtools/contracts` ships Solidity templates for the most common ADI Chain use cases. They're normal Solidity, so they run on ADI like anywhere else. I attack them in [`tests/contracts`](tests/contracts) on every push, but that's me and not an auditor, so get a real audit before real money goes in.

If you used 0.1.5 or older, update. In the NFT one you could move an NFT "from" somebody who didn't own it, which broke the balances, and the paymaster paid for everybody until you switched its list on.

| Contract | File | What it does |
|---|---|---|
| `ADIVoting.sol` | `src/ADIVoting.sol` | On-chain poll - one wallet = one vote, proposals array, `closeVoting()`, `winningProposal()` |
| `ADIToken.sol` | `src/ADIToken.sol` | ERC-20 with mint and burn |
| `ADINFT.sol` | `src/ADINFT.sol` | ERC-721 with a base URI, a price and a max supply |
| `ADIFaucet.sol` | `src/ADIFaucet.sol` | Testnet token faucet - rate-limited per wallet |
| `ADIPaymaster.sol` | `src/ADIPaymaster.sol` | ERC-4337 paymaster, pays only for smart accounts you allow. ADI runs no bundler, so you have to bring one |

```bash
npm i @adi-devtools/contracts
```

```solidity
// SPDX-License-Identifier: MIT
import "@adi-devtools/contracts/src/ADIVoting.sol";
import "@adi-devtools/contracts/src/ADIToken.sol";
```

---

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| [Node.js](https://nodejs.org) | 18 LTS or 22 LTS | Node 25 works with a cosmetic Hardhat warning |
| [pnpm](https://pnpm.io) | 8+ | `npm i -g pnpm` - used by the monorepo |
| [Git](https://git-scm.com) | any | Required for Foundry git submodules |
| [MetaMask](https://metamask.io) | latest | Browser extension, for testing frontends |
| [Foundry](https://book.getfoundry.sh) | latest | Only needed for the Foundry template |

**Installing Foundry on Windows**: The bash installer does not work in PowerShell. Download `foundry_nightly_win32_amd64.zip` directly from [GitHub releases](https://github.com/foundry-rs/foundry/releases) and extract `forge.exe`, `cast.exe`, `anvil.exe` to `~/.foundry/bin`. Then add that folder to your PATH:

```powershell
$env:PATH += ";$env:USERPROFILE\.foundry\bin"
# To persist: System > Environment Variables > Path > New
```

---

## Quick start

### Scaffold a new project

```bash
npx create-adi-app my-dapp
cd my-dapp
```

The CLI asks three questions:
- **Template** - Hardhat (recommended for beginners) or Foundry
- **Include Voting example?** - adds `Voting.sol` and `frontend/voting.html` alongside the Counter
- **Network** - testnet only, or testnet + mainnet

### Install and configure

**Hardhat:**
```bash
npm install
cp .env.example .env
# Edit .env - set TESTNET_PRIVATE_KEY
```

**Foundry:**
```bash
cp .env.example .env
forge install foundry-rs/forge-std
# Edit .env - set TESTNET_PRIVATE_KEY
```

Get free testnet ADI from the faucet before deploying:
```
http://faucet.ab.testnet.adifoundation.ai
```

### Compile and deploy

**Hardhat:**
```bash
npm test                          # compiles and tries it on your own computer
npm run deploy                    # deploys Counter.sol to testnet
npm run deploy Voting             # deploys Voting.sol (if included)
```

**Foundry:**
```bash
forge build
forge script script/Counter.s.sol \
  --rpc-url https://rpc.ab.testnet.adifoundation.ai \
  --broadcast --private-key $TESTNET_PRIVATE_KEY
```

> **Tip**: Always use `npm run deploy` (not `hardhat ignition deploy`) - it's the one I've tested on ADI.

### Serve the frontend

```bash
npx serve frontend
# http://localhost:3000           -> opens index.html (Counter)
# http://localhost:3000/voting.html -> opens voting.html (Voting)
```

> If you included the Voting example, `npx serve frontend` opens the Counter by default. Navigate manually to `/voting.html` for the Voting dApp.

---

## Frontends

Each scaffold includes up to two frontends in `frontend/`:

| File | Contract | Where to paste your deployed address |
|---|---|---|
| `frontend/index.html` | Counter | Line 56 (line 55 with Foundry) - `CONTRACT_ADDRESS` |
| `frontend/voting.html` | Voting (optional) | Line 234 - `CONTRACT_ADDRESS` |

After deploying, open the file and replace the zero placeholder with your deployed address:

```javascript
// frontend/index.html - line 56
const CONTRACT_ADDRESS = "0xYourCounterAddressHere";

// frontend/voting.html - line 234
const CONTRACT_ADDRESS = "0xYourVotingAddressHere";
```

Then `npx serve frontend` and open:
- `http://localhost:3000` for the Counter
- `http://localhost:3000/voting.html` for the Voting dApp

- **`index.html`** is always included. It reads the Counter value on load and lets a connected wallet call `increment()` and `setNumber()`.
- **`voting.html`** is included when you opt in to the Voting example. It lists all proposals with live vote counts and progress bars, lets wallets cast one vote each, and lets the contract owner close voting.

Both files use ethers.js from CDN. No build step, no bundler, no framework.

---

## System contract ABIs

`@adi-devtools/contracts` ships a `/system` subpath with typed addresses and ABIs for the system contracts. Some of them have no code on ADI, those are marked deprecated.

> **Warning:** **Before using these ABIs, read this:** Most system contracts are bootloader-internal and cannot be called via `eth_call` from outside the chain. Calling them returns `0x` or reverts silently. The table below marks each one clearly. For the majority of dApp use cases (reading balances, block numbers, gas prices) you do **not** need these - use `provider.getBalance()`, `provider.getBlockNumber()`, and `provider.getFeeData()` instead.
>
> `PAYMASTER_ABI` and `PAYMASTER_FLOW_ABI` are in there too, but ADI doesn't run paymasters, so nothing calls them.

```typescript
import {
  // Addresses
  BASE_TOKEN_ADDRESS,        // ADI gas token
  NONCE_HOLDER_ADDRESS,
  CONTRACT_DEPLOYER_ADDRESS,
  L1_MESSENGER_ADDRESS,
  ENTRYPOINT_V07_ADDRESS,    // ERC-4337 v0.7
  ENTRYPOINT_V08_ADDRESS,    // ERC-4337 v0.8

  // ABIs
  BASE_TOKEN_ABI,
  NONCE_HOLDER_ABI,
  SYSTEM_CONTEXT_ABI,
  L1_MESSENGER_ABI,
  CONTRACT_DEPLOYER_ABI,
  PAYMASTER_ABI,
  PAYMASTER_FLOW_ABI,
} from "@adi-devtools/contracts/system";
import { ethers } from "ethers";

const provider = new ethers.JsonRpcProvider("https://rpc.ab.testnet.adifoundation.ai");
```

### What each export is for

| Contract | Callable externally? | Use case |
|---|---|---|
| `BASE_TOKEN_ADDRESS` / `BASE_TOKEN_ABI` | Yes - `withdraw`, `withdrawWithMessage` | Withdraw ADI from L2 to L1. `balanceOf`, `name` and `symbol` revert on ADI, use `provider.getBalance(address)` |
| `NONCE_HOLDER_ADDRESS` / `NONCE_HOLDER_ABI` | No. There is no code at that address on ADI | Read nonces with `provider.getTransactionCount()` |
| `SYSTEM_CONTEXT_ADDRESS` / `SYSTEM_CONTEXT_ABI` | No (bootloader-internal) | Use in Solidity contracts only. Off-chain: use `provider.getNetwork()`, `provider.getFeeData()`, `provider.getBlockNumber()` |
| `L1_MESSENGER_ADDRESS` / `L1_MESSENGER_ABI` | Yes - `sendToL1` | Send L2-to-L1 messages - ZK-proved in the batch |
| `CONTRACT_DEPLOYER_ADDRESS` / `CONTRACT_DEPLOYER_ABI` | No. There is no code at that address on ADI | For CREATE2 use `ethers.getCreate2Address()` |
| `PAYMASTER_ABI` / `PAYMASTER_FLOW_ABI` | No. ADI doesn't run paymasters | Nothing right now |

### Gasless transactions

There's no paymaster on ADI, and the zkSync transaction with the paymaster field gets refused. What works today is that your user signs a message and your server sends the transaction and pays. [`examples/pay-without-adi`](examples/pay-without-adi) does that with USDC.

### L2 to L1 messaging

```typescript
import { L1_MESSENGER_ADDRESS, L1_MESSENGER_ABI } from "@adi-devtools/contracts/system";

const messenger = new ethers.Contract(L1_MESSENGER_ADDRESS, L1_MESSENGER_ABI, signer);
const tx = await messenger.sendToL1(ethers.toUtf8Bytes("hello from ADI L2"));
await tx.wait();
```

### Compute a CREATE2 address before deploying

```typescript
import { ethers } from "ethers";

// ADI is EVM equivalent, so the normal formula works. No system contract needed.
const address = ethers.getCreate2Address(factory, salt, ethers.keccak256(initCode));
```

> **Note:** `SYSTEM_CONTEXT_ABI` functions (`chainId`, `gasPrice`, `getBlockNumber`, etc.) are bootloader-internal - they are designed for Solidity contracts calling them on-chain, not for external `eth_call`. For off-chain scripts use the provider directly: `provider.getNetwork()`, `provider.getFeeData()`, `provider.getBlockNumber()`.

---

## SDK usage

```typescript
import { ADI_TESTNET, getADIProvider, getADISigner, switchToADITestnet } from "@adi-devtools/sdk";

// Read-only (works in Node or browser)
const provider = getADIProvider("testnet");
const block = await provider.getBlockNumber();
console.log("Chain ID:", ADI_TESTNET.chainId); // 99999

// In the browser: switch the wallet, then get a signer. It throws when the wallet is still
// on another chain, because there your transaction would cost real ETH.
await switchToADITestnet();
const signer = await getADISigner("testnet"); // the check is new in 0.3.0
```

### Is it really final?

A mined transaction on ADI is in a block, that's all. It's final when the proof is verified on Ethereum.

```typescript
import { isFinal, getTransactionFinality } from "@adi-devtools/sdk";

await getTransactionFinality(provider, hash); // { stage: "pending" | "committed" | "executed", ... }
await isFinal(provider, hash);                // use this before you release money
```

### EIP-7702 (one click wallets, batching, session keys)

It works on mainnet and testnet. The nasty part is that a transaction can say success while the delegation was skipped, for example because of an old nonce. So check the wallet, not the status.

```typescript
import { getDelegate, checkAuthorizations } from "@adi-devtools/sdk";

await getDelegate(provider, wallet);      // the contract whose code runs there, or null
await checkAuthorizations(provider, hash);
// [{ authority, delegate, applied: false, reason: "it was signed with nonce 0, the wallet needed 2062" }]
```

That last line is a real transaction on testnet, [this one](https://explorer.ab.testnet.adifoundation.ai/tx/0xbb4b0e1d4b1fdba3d066de9a4bc2d69bf0151dc67f6017fd7a41f79ef20a8ab9). These functions are in SDK 0.2.0.

### AI agents (ERC-8004)

```typescript
import { Contract } from "ethers";
import { ERC8004_REGISTRIES, ERC8004_IDENTITY_ABI, getADIProvider } from "@adi-devtools/sdk";

// Mainnet only, there are no registries on testnet.
const identity = new Contract(ERC8004_REGISTRIES.identity, ERC8004_IDENTITY_ABI, getADIProvider("mainnet"));
await identity.ownerOf(agentId);
await identity.tokenURI(agentId);
```

Reputation and validation work the same way, with `ERC8004_REPUTATION_ABI` and `ERC8004_VALIDATION_ABI`. In SDK 0.2.2 and newer.

---

## Is this repo still right?

```bash
pnpm install && pnpm --filter @adi-devtools/sdk build && pnpm facts
```

It asks both networks about the contracts, RPC methods and ADI links we mention, with no key and no money. It runs on GitHub every day and goes red when something stops being true. On the first run it caught our own starter template sending mainnet deploys to an address that doesn't exist, so yes, it was needed.

---

## Network

ADI Chain mainnet launched March 2026. Both networks are live.

| | Testnet | Mainnet |
|---|---|---|
| Chain ID | `99999` | `36900` |
| RPC | `https://rpc.ab.testnet.adifoundation.ai` | `https://rpc.adifoundation.ai` |
| Explorer | `https://explorer.ab.testnet.adifoundation.ai` | `https://explorer.adifoundation.ai` |
| Faucet | `http://faucet.ab.testnet.adifoundation.ai` | - |
| Bridge | `https://bridge.ab.testnet.adifoundation.ai` | `https://bridge.adifoundation.ai` |

> **Windows developers**: The public RPC endpoints above are all you need. ADI's own node only runs on Linux. If you want that, you can [run your own external node](https://docs.adi.foundation/how-to-start/run-your-own-node), and Alchemy and NowNodes have endpoints too.

---

## Monorepo setup (for contributors)

### 1. Clone and install

```bash
git clone https://github.com/A1VARA5/adi-dev-tools.git
cd adi-dev-tools
pnpm install    # installs all packages and links workspace dependencies
```

### 2. Build

`pnpm build` runs all packages in topological order via pnpm's recursive build (`pnpm -r build`):

```bash
pnpm build
```

Build order: **sdk, hardhat-plugin, contracts, create-adi-app** (SDK first because everything else imports it). `adi-doctor` has no build step.

To build a single package:

```bash
pnpm --filter @adi-devtools/sdk build
pnpm --filter hardhat-adi-network build
pnpm --filter @adi-devtools/contracts build
pnpm --filter create-adi-app build
```

### 3. Test locally

After building, you can test the CLI without publishing:

```bash
node packages/create-adi-app/dist/index.js my-test-project
```

### Project structure

```
adi-dev-tools/
+-- packages/
|   +-- sdk/               (@adi-devtools/sdk)
|   +-- hardhat-plugin/    (hardhat-adi-network)
|   +-- contracts/         (@adi-devtools/contracts)
|   +-- create-adi-app/    (create-adi-app CLI)
|       +-- templates/
|           +-- hardhat/   (copied into new Hardhat projects)
|           +-- foundry/   (copied into new Foundry projects)
|   +-- adi-doctor/        (adi-doctor CLI)
+-- apps/
|   +-- adi-check/         (the ADI Check page)
|   +-- ship-or-wait/      (agent 0 and Where's my ADI?)
|   +-- bridge-watch/      (is the bridge working, and who forgot their ADI)
+-- examples/
|   +-- pay-without-adi/       (USDC payments, the shop pays the fee)
|   +-- ship-when-final/       (watches payments until they are final)
|   +-- first-agent/           (check and register an ERC-8004 agent)
|   +-- counter-dapp/          (Hardhat + Counter + HTML frontend)
|   +-- voting-dapp/           (Foundry + Voting + HTML frontend)
|   +-- gasless-voting-dapp/   (Foundry + paymaster reference contract + HTML frontend)
|   +-- nft-mint/              (Foundry + ERC-721 + HTML frontend)
|   +-- simple-dao/            (Foundry + DAO + HTML frontend)
|   +-- token-faucet/          (Foundry + Faucet + HTML frontend)
+-- tests/
|   +-- contracts/             (attacks on our own contracts, on a local chain)
+-- pnpm-workspace.yaml
+-- package.json
```

### Publishing to npm

Publish in this order so later packages can install the already-published earlier ones:

```bash
# 1. SDK
cd packages/sdk && npm publish --access public

# 2. Hardhat plugin
cd packages/hardhat-plugin && npm publish --access public

# 3. Contracts
cd packages/contracts && npm publish --access public

# 4. CLI
cd packages/create-adi-app && npm publish --access public

# 5. Doctor (needs none of the others)
cd packages/adi-doctor && npm publish --access public
```

---

## Common errors and fixes

### `npm install` fails with `ENOENT: package.json not found`

You ran `npm install` in the wrong directory. Always `cd` into your project first:

```bash
cd my-dapp   # not the parent folder
npm install
```

---

### MetaMask does not appear / `window.ethereum` is undefined

MetaMask does not inject into `file://` URLs. You must serve the frontend over HTTP:

```bash
npx serve frontend
# Open http://localhost:3000 - NOT file:///...
```

---

### Frontend connects but contract calls fail / wrong contract

The frontend ships with a zero placeholder address. After running `npm run deploy`, copy the printed address and paste it into the correct file:

```javascript
// frontend/index.html - line 56 (Counter)
const CONTRACT_ADDRESS = "0xYourCounterAddressHere";

// frontend/voting.html - line 234 (Voting)
const CONTRACT_ADDRESS = "0xYourVotingAddressHere";
```

---

### `hardhat ignition deploy` fails with `odd number of digits` or nonce error

In March 2026 the ADI testnet RPC didn't know the `pending` block tag that Hardhat Ignition needs. It does now, but I haven't retried a full Ignition deploy, so `deploy.mjs` is the safe way. Use the included `deploy.mjs` script instead:

```bash
npm run deploy                     # Counter.sol
npm run deploy Voting              # Voting.sol
npm run deploy:mainnet Voting      # mainnet, costs real ADI
npm run deploy:mainnet Voting plan # only says what it would do
```

The question and the options for Voting are in `DEFAULT_ARGS` in `deploy.mjs`.

---

### Private key error: `invalid arrayify value` or `invalid hex string`

Your private key must be 64 hex characters. Both formats work - the deploy script normalises them automatically:

```bash
# Both of these work in .env:
TESTNET_PRIVATE_KEY=abc123...     # without 0x prefix
TESTNET_PRIVATE_KEY=0xabc123...   # with 0x prefix
```

---

### Node.js version warning from Hardhat

```
WARNING: You are using Node.js 25.x which is not supported by Hardhat.
```

Hardhat officially supports Node 22 LTS. The warning is cosmetic - everything compiles and deploys fine on Node 25. To suppress it, install Node 22 via `nvm` or `fnm`.

---

### `hardhat-adi-network` plugin not loading / network not found

The plugin targets Hardhat 3. If you are on Hardhat 2, it will not work. The `hardhat.config.ts` generated by `create-adi-app` uses the Hardhat 3 `defineConfig` + `plugins` API:

```typescript
import { defineConfig } from "hardhat/config";
import adiNetworkPlugin from "hardhat-adi-network";

export default defineConfig({
  plugins: [adiNetworkPlugin],
  // ...
});
```

Do not use the Hardhat 2 `require("hardhat-adi-network")` pattern.

---

### `forge`: `Failed to decode private key` on Windows

Windows saves `.env` files with CRLF line endings. The `\r` character gets appended to the key, making it invalid. Load the `.env` with explicit trimming:

```powershell
Get-Content .env | ForEach-Object {
  if ($_ -match "^([^#][^=]*)=(.*)$") {
    [System.Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim().TrimEnd("`r"))
  }
}
```

Or pass the key directly to skip `.env` loading entirely:

```powershell
forge script script/Counter.s.sol `
  --rpc-url https://rpc.ab.testnet.adifoundation.ai `
  --broadcast `
  --private-key 0xYourKeyHere
```

---

### `forge build` fails: `forge-std/Script.sol` not found

Foundry dependencies are installed as git submodules. As of `create-adi-app@0.1.16`, a git repo is initialised automatically during scaffold. If you scaffolded with an older version, run:

```bash
git init
git add .
git commit -m "init"
forge install foundry-rs/forge-std
forge build
```

---

### Zero balance / deployment reverts immediately

Get free testnet ADI from the faucet before deploying:

```
http://faucet.ab.testnet.adifoundation.ai
```

The deploy script checks your balance and exits with a clear error if it is zero.

---

### `pnpm build` (monorepo) fails mid-way - package not found

If you see `Cannot find module '@adi-devtools/sdk'` while building `hardhat-plugin` or `create-adi-app`, a previous package in the build chain failed silently. Build packages individually to isolate the problem:

```bash
pnpm --filter @adi-devtools/sdk build        # fix this first if it fails
pnpm --filter hardhat-adi-network build
pnpm --filter @adi-devtools/contracts build
pnpm --filter create-adi-app build
```

---

## About ADI Chain ZK proofs

Every dApp on ADI Chain is automatically a ZK dApp. You write standard Solidity - no ZK circuits, no proof SDK, no extra configuration. The Airbender prover collects transaction batches, generates a STARK proof of the state transition, wraps it into a FFLONK proof, and posts it to Ethereum L1 for verification. Only valid batches are finalised. That proves the transactions were computed right. It doesn't prove your contract is safe.

ADI runs the sequencer and the prover itself. As a dApp developer you do not need to run any node - just deploy your contracts to the RPC endpoints above.

---

## Links

- ADI Chain docs: https://docs.adi.foundation
- Testnet quickstart: https://docs.adi.foundation/how-to-start/quickstart
- Testnet faucet: http://faucet.ab.testnet.adifoundation.ai
- Testnet explorer: https://explorer.ab.testnet.adifoundation.ai
- ADI Foundation GitHub: https://github.com/ADI-Foundation-Labs
- Discord: https://discord.gg/adi-foundation
- This repo: https://github.com/A1VARA5/adi-dev-tools
- npm org: https://npmjs.com/org/adi-devtools
