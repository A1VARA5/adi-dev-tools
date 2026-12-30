# Hardhat Plugin

`hardhat-adi-network` auto-injects ADI testnet and mainnet network configs into any Hardhat v3 project. No manual RPC URLs or chain IDs needed.

```bash
npm i hardhat-adi-network
```

> **Hardhat v3 only.** This plugin uses the `defineConfig` + `plugins: []` API introduced in Hardhat v3. It will not work with Hardhat v2 `require()` style configs.

---

## Setup

```typescript
// hardhat.config.ts
import { defineConfig } from "hardhat/config";
import adiNetworkPlugin from "hardhat-adi-network";

export default defineConfig({
  plugins: [adiNetworkPlugin],
  solidity: { version: "0.8.24" },
});
```

That is the entire configuration change required.

---

## Available networks

After installing the plugin, two networks are available:

| Network name | Chain ID | RPC |
|---|---|---|
| `adi-testnet` | 99999 | `https://rpc.ab.testnet.adifoundation.ai` |
| `adi-mainnet` | 36900 | `https://rpc.adifoundation.ai` |

---

## Deploying

Pass the network name to whatever you deploy with, for example your own script:

```bash
npx hardhat run scripts/deploy.ts --network adi-testnet
```

---

## Full hardhat.config.ts (with accounts)

```typescript
import { configVariable, defineConfig } from "hardhat/config";
import adiNetworkPlugin from "hardhat-adi-network";

export default defineConfig({
  plugins: [adiNetworkPlugin],

  solidity: { version: "0.8.24" },

  networks: {
    // Override plugin defaults to add your private key
    "adi-testnet": {
      type: "http",
      chainType: "generic",
      url: "https://rpc.ab.testnet.adifoundation.ai",
      accounts: [configVariable("TESTNET_PRIVATE_KEY")],
    },
    "adi-mainnet": {
      type: "http",
      chainType: "generic",
      url: "https://rpc.adifoundation.ai",
      accounts: [configVariable("MAINNET_PRIVATE_KEY")],
    },
  },

  ignition: {
    requiredConfirmations: 1,  // Required for ADI testnet - do not remove
  },
});
```

> `chainType: "generic"` and `requiredConfirmations: 1` are both required for ADI Chain. Missing either will cause deployment failures.

---

## Using Hardhat Ignition vs deploy.mjs

In March 2026 `hardhat ignition deploy` failed on ADI testnet, because the RPC didn't know the `pending` block tag. The RPC answers it now, on both networks (checked 2026-12-29), but I haven't tried a full Ignition deploy since.

If it gives you trouble, use the `deploy.mjs` that comes with the `create-adi-app` Hardhat template:

```bash
npm run deploy                     # deploys Counter.sol
npm run deploy Voting               # deploys Voting.sol
npm run deploy:mainnet              # deploys to mainnet
```

The script uses `ethers.js` directly and has no `pending` block tag dependency.

---

## Verifying the plugin loaded

```bash
npx hardhat console --network adi-testnet
```

If it opens, the network is there. If not, Hardhat says it doesn't know that name.

---

## Troubleshooting

**Plugin not loading / network not found**

Make sure you are on Hardhat v3 and using the `plugins: []` array in `defineConfig`, not `require("hardhat-adi-network")`.

**`ENOENT .env` or private key undefined**

Use `configVariable("TESTNET_PRIVATE_KEY")` (Hardhat v3 config variables) or set `process.env.TESTNET_PRIVATE_KEY` before running the command.

More errors in [[Troubleshooting]].
