# What's different on ADI

ADI runs normal Solidity, so most of what you know from Ethereum just works. These are the things that got me, or would have, and none of them show up on a local test chain. I checked them on the live networks on 30 December 2026 and ADI changes things often, so if something here looks wrong, trust the chain and [tell me](https://github.com/A1VARA5/adi-dev-tools/issues).

## In your contract

`block.prevrandao` is always 1. If you pick a raffle winner with it, everybody can work out who wins before you do. Let people commit to a secret first and show it later, or use a random number service, but check it runs on ADI.

A block only appears when somebody sends something. So "wait 100 blocks" can be a minute or a whole afternoon, use `block.timestamp` when you mean time.

One wallet with one vote is fine for a poll and bad for money. Wallets are free, so one person can bring a hundred of them. I made that mistake in my own DAO example, and in a test one person with a few wallets could take everything out of it.

ADI doesn't pay your users' gas. The zkSync paymaster fields get refused, so the easy way is that people sign a message and your own server sends it and pays. [Here's one that works](https://github.com/A1VARA5/adi-dev-tools/tree/main/examples/pay-without-adi).

## When you send something

A timeout means you don't know, it doesn't mean it failed. Look up the hash on the explorer before you try again, because a second try can be a second payment.

Always check which chain the wallet is on. The wallet can say no to switching and stay on Ethereum, and then your button spends real ETH. The pages in this project check it for you, so keep that line when you change them.

Let your library estimate the gas every time and add about 20% on top. The deploy script in the Hardhat starter does that, the pages leave it to the library. A number that works on Ethereum can be too low here, because the gas also pays for the data.

## When you wait for money

Success on the explorer isn't final yet, it's final when the proof is on Ethereum. That can take an hour, and in 2026 it stood still for days, twice. So show people what stage it's in and don't promise them a time.

Also check who paid, how much and with which token. Anybody can send you 0 USDC and it still looks like a payment in the list.

You can only read 10,000 blocks of events at once. Go in steps, and save where you stopped.

If the node doesn't answer, your app doesn't know, so say that. "You have 0" is a scary thing to read when it's only a slow connection.

## The bridge

If you build your own deposit, give it 1,000,000 gas and send at least 10% more than the fee. With the old 300,000 every deposit I looked at since 3 December failed. The ADI still arrives on ADI Chain, but in the refund wallet, and that isn't always the person you wanted to pay.

Going back to Ethereum isn't automatic. Somebody has to come back and claim it there and pay that fee.

[Bridge Watch](https://adi-bridge-watch.vercel.app) shows if the bridge works right now.

## Before you go to mainnet

Run `npx adi-doctor` in this folder. It finds keys you pasted by accident, addresses ADI has replaced and a few things from this list. It's no audit, and nobody has audited this starter either, so don't put real money in it before somebody has.
