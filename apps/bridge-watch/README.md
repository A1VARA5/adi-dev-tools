# Bridge Watch

Is ADI's bridge working right now? https://adi-bridge-watch.vercel.app

I moved some ADI over and the bridge said failed. The ADI was in my wallet the whole time, so I went looking for what happened. Since 3 December 2026 a deposit takes about 381,600 gas and ADI's bridge page gives it 300,000. I went through every ADI deposit from September to 29 December. The 96 before that day were fine. The 31 that got 300,000 after it all say failed. 24 times the ADI still got to the right wallet, and 7 times it was meant for somebody else and went to the sender instead. [I told ADI](https://github.com/ADI-Foundation-Labs/ADI-Network-Documentation/issues/29).

Later I found a second thing. 7 of those 31 also brought a tiny bit too little ADI, the worst one was short by 0.000007. Ethereum used to refuse a deposit like that and since 3 December it lets it through, so then it fails on ADI. So if you build your own bridge page, give it 1,000,000 gas and also at least 10 percent more than the fee, one of the two isn't enough.

## How it knows

It doesn't ping a website. It takes the deposits people really made on Ethereum in the last 14 days and looks what happened to each one on ADI Chain. For the way back it looks when ADI last proved something to Ethereum.

- Failing: the newest deposit failed.
- Not always: the newest worked, but one of the two before it failed. Or something failed in the last 3 days and nobody got through with that little gas since. People who pick their own gas always get through, so that alone doesn't mean ADI's page is fixed.
- Working: the last three worked, or all there are, and nothing is open from the last 3 days.
- Can't tell: nobody used it in 14 days. That's not the same as working.

The answer is also at `https://ship-or-wait.vercel.app/bridge` if you want it in your own app.

[`watch.mjs`](watch.mjs) runs every hour on GitHub. It opens an issue in this repo when the bridge breaks and closes it when it works again, so watch the repo if you want to know too.

## Forgotten ADI

When you move ADI back to Ethereum it doesn't arrive by itself, you have to come back and claim it. On 29 December 2026 there were 22 withdrawals nobody had claimed, 9.12 ADI together. Most of them had been waiting since July.

I sent all 22 to their owners the same day: [7 ADI to one wallet](https://etherscan.io/tx/0xfd11a90e815a1a0ba32e25a2f920f3cc5698d2f3fd217f7e72643b10adc4eafe), then [2.12 ADI to the other 21](https://etherscan.io/tx/0x01908098f54e123fac9f001a26e43b9dfa84e8fad214fc3ac92391a2b9841940). The page keeps looking for new ones.

Anyone can claim them for the owner, so the page does that too.

The ADI always goes to the wallet that was picked when it left ADI Chain. Whoever presses the button pays the Ethereum fee and gets nothing.

## What your wallet signs

One transaction, always with 0 ETH in it.

- One withdrawal: `finalizeDeposit` on [ADI's L1 Nullifier](https://etherscan.io/address/0x5E5a72077dFB354Dfe61200b8f31fa491F9B9Cea).
- Several: the same calls through [Multicall3](https://etherscan.io/address/0xcA11bde05977b3631167028862bE2a173976CA11). If one can't go through, none of them do.

Everything that touches the wallet is in [`public/claim.js`](public/claim.js). It refuses to build anything that isn't a claim.

## How it finds them

The list comes from [ship-or-wait](../ship-or-wait) at `/forgotten`. It reads the withdrawals on ADI, asks Ethereum which ones were claimed, and tries the rest without sending anything. A claim Ethereum would refuse isn't on the list.

## What it can't do

- The forgotten list only has plain ADI, not other tokens.
- ADI's node doesn't give a proof for the 6 oldest withdrawals, so they're never on the list. I checked those by hand on 29 December and all 6 were paid.
- ADI gets about one deposit a day, so if the bridge breaks I only see it after somebody used it.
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
