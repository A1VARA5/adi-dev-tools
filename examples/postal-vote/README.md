# Postal Vote

Ask people something and send everybody their own ballot, as a link or a printed QR code. They tap an answer and it's counted on ADI, without a wallet and without any coins, because you already paid the fee for them. Like a letter with the stamp already on it.

There's no server that holds votes and nobody runs a relayer. It's one contract and a page.

## Try it

You need Node 22.

```bash
npm install
npm run demo     # http://localhost:4880
```

The demo runs its own chain and has a play wallet, so you need no MetaMask and no ADI. Make a vote, open one of the links in another window and vote.

## How it works

1. Your browser makes a new key for every person. That key is the ballot.
2. `create()` saves the addresses of the ballots and puts a little ADI on each one, about three times the fee of one vote.
3. The key goes in the link behind the `#`, and browsers don't send that part to a website.
4. The voter's page signs one transaction with it. The contract takes one vote from each ballot.

On ADI testnet a vote needed 38,820 gas on 30 Dec 2026, which was about 0.006 ADI. Making a vote for 30 people cost about 0.28 ADI plus 0.64 ADI of postage.

## The bits worth stealing

Everything that talks to the chain is in [`public/vote.js`](public/vote.js).

- It doesn't trust the answer to a sent transaction. After sending, it asks the contract if the ballot was used, so a lost answer doesn't turn into "failed" and nobody votes or pays twice.
- The same ballots can only be paid once. If your wallet crashes halfway, sending the same vote again is safe.
- The links get saved before the money leaves your wallet.
- To see what's final, it reads the vote a second time in the last block that's proven on Ethereum. Every ballot that's in there is final. You need no events for that and no transaction hashes.
- Calls made in the same moment go out in one request, because ADI blocks your connection for a while after too many.

## What it can't do

- It isn't secret. Anybody can see what ballot 7 voted, and whoever made the ballots knows who got number 7.
- Whoever makes the vote could keep a few ballots and use them. The page says so, and it shows how many there are, so people can count.
- A link is the vote. If somebody else opens it first, they can vote with it.
- ADI that's left on the ballots stays there. It's testnet, so I left that out.
- Many people voting at once on one wifi share a connection, and I don't know how many calls ADI allows. Try it before you use it in a full room.
- Nobody has audited this. Don't decide anything with it that involves money.

## Put it online

```bash
npm start        # then open http://localhost:4880/deploy.html
```

Deploy the contract with your wallet, it costs about 0.2 [testnet ADI](https://faucet.ab.testnet.adifoundation.ai). Write the address into [`public/config.js`](public/config.js) and put the `public` folder on any static host. If you change the contract, run `npm run build` first.

## Tests

```bash
npm test
```

They run the page's own code on a local chain: two people with the same link, late votes, lost answers, a node that's down, too little postage, and 200 ballots at once. The second half opens the real page, so you need Chrome for that.
