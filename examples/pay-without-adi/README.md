# Pay without ADI

Your customer has dollars and no ADI. Normally they're stuck, because the fee is paid in ADI. Here they sign a payment, your server sends it and pays the fee.

It works because USDC on ADI has `transferWithAuthorization` (EIP-3009). No bundler, no paymaster, no account abstraction.

## Run it

You need Node 22 and a new wallet with a little [free testnet ADI](http://faucet.ab.testnet.adifoundation.ai).

```bash
npm install
cp .env.example .env     # put in RELAYER_KEY and SHOP_ADDRESS
npm run deploy           # prints TOKEN_ADDRESS, put that in .env too
npm start                # http://localhost:3000
```

Press "Give me a test wallet" and buy the sticker. You don't need MetaMask for that.

There's no USDC on testnet, so `npm run deploy` makes a play dollar anyone can mint.

## The bits worth stealing

Everything is in [`shop.mjs`](shop.mjs).

- The shop picks the payment's nonce and uses it as the order id, so one payment can only belong to one order.
- It tries the payment for free before sending it, so a bad one costs you nothing.
- "Status: success" is not proof. It checks the token's events: right buyer, right amount, right shop, right order.
- Anybody can deliver a signed payment. If somebody does it before you, the order still counts as paid.
- It says "paid" first and "final" only when Ethereum has it. Ship on final.

## Real money

Set `NETWORK=mainnet` and `TOKEN_ADDRESS=0x9cb8142aEBBcdc60AF7c97Af897A67A8f3CA71C2` (USDC.e). Before you do:

- You pay the fees, so somebody will try to waste them. The limit in `server.mjs` is per IP and lives in memory. Put your own login or limit in front.
- Orders live in memory too. Use a database.
- Keep only a little ADI in the relayer wallet and top it up.
- Nobody has audited this.

## Tests

```bash
npm test
```

They run a local chain and the real server: a buyer with zero ADI, changed amounts, late payments, somebody else delivering first, ten buyers at once.
