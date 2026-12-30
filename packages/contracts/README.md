# @adi-devtools/contracts

Small Solidity templates for ADI Chain, plus typed addresses and ABIs for the system contracts.

```bash
npm i @adi-devtools/contracts
```

```solidity
import "@adi-devtools/contracts/src/ADIVoting.sol";
```

`ADIVoting`, `ADIToken` (ERC-20), `ADINFT` (ERC-721), `ADIFaucet` and `ADIPaymaster`.

These are starting points. **Nobody has audited them**, so don't put real money in one before somebody has.

```typescript
import { L1_MESSENGER_ADDRESS, L1_MESSENGER_ABI } from "@adi-devtools/contracts/system";
```

Some system contracts from ZKsync Era don't exist on ADI. Those are marked deprecated, so your editor warns you.

Update if you have 0.1.5 or older. The import above didn't work with Hardhat 3, in `ADINFT` you could move an NFT "from" somebody who didn't own it, and `ADIPaymaster` paid for everybody until you switched its list on. Now it pays for nobody until you call `allowSender`. Before 0.1.4 four templates didn't even compile.

## Who made this

MANIFESTA. Building on ADI, or from ADI, and want to talk? [@MAN1FE5TA on X](https://x.com/MAN1FE5TA) or [@sh1nz0u on Telegram](https://t.me/sh1nz0u).

Not made by the ADI Foundation. Code, examples and issues are [on GitHub](https://github.com/A1VARA5/adi-dev-tools). MIT licence.
