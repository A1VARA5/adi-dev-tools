# Bridge Rescue

When you move ADI back to Ethereum it doesn't arrive by itself, you have to come back and claim it. On 29 December 2026 there were 22 withdrawals nobody had claimed, 9.12 ADI together. Most of them had been waiting since July.

I sent all 22 to their owners the same day: [7 ADI to one wallet](https://etherscan.io/tx/0xfd11a90e815a1a0ba32e25a2f920f3cc5698d2f3fd217f7e72643b10adc4eafe), then [2.12 ADI to the other 21](https://etherscan.io/tx/0x01908098f54e123fac9f001a26e43b9dfa84e8fad214fc3ac92391a2b9841940). The page keeps looking for new ones.

Anyone can claim them for the owner, so this page does that: https://bridge-rescue.vercel.app

The ADI always goes to the wallet that was picked when it left ADI Chain. Whoever presses the button pays the Ethereum fee and gets nothing.

## What your wallet signs

One transaction, always with 0 ETH in it.

- One withdrawal: `finalizeDeposit` on [ADI's L1 Nullifier](https://etherscan.io/address/0x5E5a72077dFB354Dfe61200b8f31fa491F9B9Cea).
- Several: the same calls through [Multicall3](https://etherscan.io/address/0xcA11bde05977b3631167028862bE2a173976CA11). If one can't go through, none of them do.

Everything that touches the wallet is in [`public/claim.js`](public/claim.js). It refuses to build anything that isn't a claim.

## How it finds them

The list comes from [ship-or-wait](../ship-or-wait) at `/forgotten`. It reads the withdrawals on ADI, asks Ethereum which ones were claimed, and tries the rest without sending anything. A claim Ethereum would refuse isn't on the list.

## What it can't do

- It only sees plain ADI, not other tokens.
- ADI's node doesn't give a proof for 6 old withdrawals, so I can't tell if those were claimed.
- It trusts public nodes for the list. Your wallet and the bridge contract still check every claim themselves.
- Nobody has audited it.

## Run it

```bash
npm install
npm test
npx serve public
```

I tested it on a private copy of Ethereum before it went live: 22 withdrawals, every wallet got exactly its amount and the one pressing the button got 0 ADI.

Dog: [Spaniel](https://clevelandart.org/art/1942.1570), Cleveland Museum of Art, CC0. Made by MANIFESTA, not by the ADI Foundation.
