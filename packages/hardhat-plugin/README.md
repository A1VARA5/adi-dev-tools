# hardhat-adi-network

Adds ADI testnet and mainnet to Hardhat 3, so you don't have to look up RPC addresses and chain IDs. Doesn't work with Hardhat 2.

```bash
npm i -D hardhat-adi-network
```

```typescript
// hardhat.config.ts
import { configVariable, defineConfig } from "hardhat/config";
import adi from "hardhat-adi-network";

export default defineConfig({
  plugins: [adi],
  solidity: "0.8.24",
  networks: {
    // The address and chain ID are already filled in, you only add your key.
    "adi-testnet": { accounts: [configVariable("TESTNET_PRIVATE_KEY")] },
  },
});
```

You get two networks, `adi-testnet` (99999) and `adi-mainnet` (36900). Use them with `--network adi-testnet`.

Fees are paid in ADI, not ETH. Free testnet ADI is at http://faucet.ab.testnet.adifoundation.ai.

Never put your key in the config file. `configVariable` reads it from your environment, or from Hardhat's keystore plugin if you use that.

## Who made this

MANIFESTA. Building on ADI, or from ADI, and want to talk? [@MAN1FE5TA on X](https://x.com/MAN1FE5TA) or [@sh1nz0u on Telegram](https://t.me/sh1nz0u).

Not made by the ADI Foundation. Code, examples and issues are [on GitHub](https://github.com/A1VARA5/adi-dev-tools). MIT licence.
