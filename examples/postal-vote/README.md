# Postal Vote

A private vote on ADI. You ask something and send everybody their own ballot, as a link or a printed QR code. They need no wallet and no coins, because you already paid the postage, and nobody sees who picked what. That includes you.

[Open it](https://postal-vote.vercel.app), it runs on ADI testnet.

There's no server that holds votes and nobody runs a relayer. It's one contract on top of [Semaphore](https://semaphore.pse.dev) and a page.

## Try it

You need Node 22.

```bash
npm install
npm run demo     # http://localhost:4880
```

The demo runs its own chain and has a play wallet, so you need no MetaMask and no ADI. Make a vote for 2 people, open each link in its own window, join with both and then vote.

## How it works

1. You make the vote. Your browser makes a key for every ballot and puts a little ADI on each one.
2. Everybody opens their link and joins. Their browser makes a secret that never leaves it, and only a fingerprint of the secret goes on the list.
3. When everybody is in, or the time is up, voting opens.
4. The voter's browser makes a zero knowledge proof that says "I'm on this list and I haven't voted yet", without saying who. ADI checks it and counts the vote.

The fee was the hard part. If your own ballot paid for your vote, the payment would show who you are. So every link also holds the keys of a few shared postboxes, your browser picks a random one to send the vote, and the contract fills it up again. Everybody has the same keys, and the page checks that before it uses one.

## What comes from ADI and what doesn't

ADI runs the contract, takes its fees in ADI and checks the privacy proof in a normal contract call. ADI also proves its own blocks to Ethereum, and the page shows when your vote is final there. The privacy itself comes from Semaphore, because ADI's own proofs don't hide anything. I use Semaphore's contracts exactly as they come.

## What it costs

I measured this on ADI testnet on 30 Dec 2026 with estimates, at a gas price of 142.5 gwei.

| Step | Gas | ADI |
|---|---|---|
| Joining, as number 32 | 306,186 | 0.044 |
| Voting | 370,665 | 0.053 |
| Making a vote for 30 people | 2,501,120 | 0.36, plus about 5.7 of postage |
| Putting the four contracts on ADI, once | 11,087,591 | 1.58 |

After the vote you get back the part for votes that nobody cast. What's on the ballots and in the postboxes stays there, and that's more than half if nobody shows up. It's testnet, so I left that out.

## The bits worth stealing

Everything that talks to the chain is in [`public/vote.js`](public/vote.js).

- After sending something it asks the contract what happened, so a lost answer doesn't turn into "failed" and nobody pays twice.
- The voting step never asks ADI's node about your ballot, because then the node could put the two together. There's a test for that.
- To see what's final, it reads the vote a second time in the last block that's proven on Ethereum, so you need no events and no transaction hashes.
- Estimates ask about the `pending` block. ADI only makes a block when somebody sends something, so the last block's clock was a minute behind when I looked.
- Calls made in the same moment go out in one request, because ADI blocks your connection for a while after too many.

## What it can't do

- In a small group you can still guess. If all 10 people pick pizza, everybody knows what you picked.
- Whoever makes the vote could keep some ballots and join with them. The page shows how many joined, so people can count.
- Everybody can see who joined, only not who voted.
- The page hides the result until everybody has voted or the time is up, so people can't watch the count and guess. On ADI itself each choice is public right away, only without a name, so somebody technical who knows when you voted can still guess.
- The node you talk to sees your internet address when you join and when you vote.
- Your secret lives in the browser where you joined. If you lose that browser and didn't copy your private link, you can't vote.
- Everybody has the postbox keys, so somebody with a ballot could empty or break the postboxes. That can't change a vote or stop it for good, because any wallet can send a sealed vote and the page offers that. But then everybody sees which wallet sent it.
- You have to trust whoever hosts the page, because a changed page could give away your secret.
- Nobody has audited my contract. Don't decide anything with it that matters.

## Put it online

```bash
npm start        # http://localhost:4880, and /deploy.html for a contract of your own
```

My contract is at `0x27077C7b2Ba0Cf042DF8bd9d9e33682144606e98` on ADI testnet, and you can use that one. If you want your own, your wallet asks four times and it costs about 1.6 [testnet ADI](https://faucet.ab.testnet.adifoundation.ai). Write the last address into [`public/config.js`](public/config.js) and put the `public` folder on any static host. If you change a contract, run `npm run build` first.

## Tests

```bash
npm test
```

They run the page's own code on a local chain with real proofs. Some of them try to cheat with changed proofs, a second vote, an emptied or broken postbox or a host who gives you your own private postboxes. The second half opens the real page, so you need Chrome for that.

## Licences

This example is MIT like the rest of the repo, and so is Semaphore. [`public/lib/snarkjs.js`](public/lib) makes the proofs and is GPL-3.0, so it stays in its own file with its licence next to it. Read that licence before you put it in a closed product. The font is Schibsted Grotesk, and [its licence](public/font/OFL.txt) is next to it too.
