# @adi-devtools/sdk

ADI Chain for JavaScript and TypeScript: network details, contract addresses, wallet helpers, and two checks that save you from trusting the word "success".

```bash
npm i @adi-devtools/sdk
```

```typescript
import { getADIProvider, isFinal, checkAuthorizations, getDelegate } from "@adi-devtools/sdk";

const provider = getADIProvider("testnet"); // or "mainnet"

// Mined isn't final. This is true only when the proof is verified on Ethereum.
await isFinal(provider, txHash);

// An EIP-7702 transaction can succeed while the delegation got skipped. This tells you, and why.
await checkAuthorizations(provider, txHash);

// Whose code runs in this wallet? null if nobody's.
await getDelegate(provider, wallet);
```

In the browser, `switchToADITestnet()` and `switchToADIMainnet()` switch the wallet, and add the network first if it's missing.

Then `getADISigner("testnet")` gives you the signer. Since 0.3.0 it throws when the wallet is on another chain, because a wallet that stayed on Ethereum would pay with real ETH. Without a name it takes both ADI networks and nothing else.

## AI agents (ERC-8004)

```typescript
import { Contract } from "ethers";
import { ERC8004_REGISTRIES, ERC8004_IDENTITY_ABI, getADIProvider } from "@adi-devtools/sdk";

// Mainnet only, there are no registries on testnet.
const identity = new Contract(ERC8004_REGISTRIES.identity, ERC8004_IDENTITY_ABI, getADIProvider("mainnet"));
await identity.ownerOf(agentId);
await identity.tokenURI(agentId);
```

The same for `ERC8004_REPUTATION_ABI` and `ERC8004_VALIDATION_ABI`. Since SDK 0.2.2.

## Addresses

There's also `ADI_MAINNET`, `ADI_TESTNET`, `L2_CONTRACTS`, `AA_ENTRY_POINTS`, `ERC8004_REGISTRIES` and `SAFE` with the addresses. They get checked against the live chain every day.

No code? Paste a transaction or a wallet into [ADI Check](https://a1vara5.github.io/adi-dev-tools/).

## Who made this

MANIFESTA. Building on ADI, or from ADI, and want to talk? [@MAN1FE5TA on X](https://x.com/MAN1FE5TA) or [@sh1nz0u on Telegram](https://t.me/sh1nz0u).

Not made by the ADI Foundation. Code, examples and issues are [on GitHub](https://github.com/A1VARA5/adi-dev-tools). MIT licence.
